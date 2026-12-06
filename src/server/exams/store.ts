import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getDataDir,
  notifyDataFileChanged,
  registerDataCacheReset,
} from '../storage/dataDir.ts';

export type ExamMode = 'LIVE' | 'PRACTICE' | 'OFFLINE';

export interface ExamQuestionRecord {
  id: string;
  questionText: string;
  options: string[];
  correctIndex: number;
  marks: number;
  explanation?: string;
}

export interface CourseExamRecord {
  id: string;
  courseId: string;
  subjectId?: string;
  title: string;
  description?: string;
  instructions?: string;
  mode: ExamMode;
  durationMinutes: number;
  startAt: string | null;
  endAt: string | null;
  resultPublishAt?: string | null;
  negativeMarkPerWrong: number;
  offlineTotalQuestions?: number;
  offlineTotalMarks?: number;
  offlinePublished?: boolean;
  offlineAnswerKey?: string;
  smsSentSubmissionIds?: string[];
  lastResultSmsAt?: string | null;
  questions: ExamQuestionRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ExamSubmissionRecord {
  id: string;
  examId: string;
  courseId: string;
  userId: string;
  userName: string;
  studentId?: string;
  isOffline?: boolean;
  answers: Record<string, number>;
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  accuracyPct: number;
  timeTakenSeconds: number;
  submittedAt: string;
}

interface ExamsDatabaseState {
  exams: CourseExamRecord[];
  submissions: ExamSubmissionRecord[];
}

export interface MeritEntry {
  rank: number;
  userId: string;
  userName: string;
  studentId?: string;
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  accuracyPct: number;
  timeTakenSeconds: number;
  submittedAt: string;
}

interface CachedMeritBoard {
  stateVersion: number;
  meritPublished: boolean;
  meritUnlocksAt: string | null;
  meritList: MeritEntry[];
  rankByUserId: Map<string, number>;
}

interface CachedExamQuestionPayload {
  stateVersion: number;
  totalMarks: number;
  strippedQuestions: Array<{
    id: string;
    questionText: string;
    options: string[];
    marks: number;
  }>;
  revealedQuestions: Array<{
    id: string;
    questionText: string;
    options: string[];
    marks: number;
    correctIndex: number;
    explanation?: string;
  }>;
}

const DATA_DIR = getDataDir();
const EXAMS_DB_FILE = path.join(DATA_DIR, 'exams-db.json');

let memoryState: ExamsDatabaseState | null = null;
let stateVersion = 0;

// O(1) in-memory indexes so thousands of concurrent students never cause O(N^2) scans
let examsByCourseIndex = new Map<string, CourseExamRecord[]>();
let examByCourseAndIdIndex = new Map<string, CourseExamRecord>();
let submissionsByCourseIndex = new Map<string, ExamSubmissionRecord[]>();
let submissionsByExamIndex = new Map<string, ExamSubmissionRecord[]>();
let submissionsByExamUserIndex = new Map<string, ExamSubmissionRecord[]>();
const meritCache = new Map<string, CachedMeritBoard>();
const examPayloadCache = new Map<string, CachedExamQuestionPayload>();

// Non-blocking coalesced disk flush + serialized mutation queue
let mutationQueue: Promise<unknown> = Promise.resolve();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushInFlight: Promise<void> | null = null;
let dirtyFlag = false;

registerDataCacheReset(() => {
  memoryState = null;
  examsByCourseIndex = new Map();
  examByCourseAndIdIndex = new Map();
  submissionsByCourseIndex = new Map();
  submissionsByExamIndex = new Map();
  submissionsByExamUserIndex = new Map();
  meritCache.clear();
  examPayloadCache.clear();
  dirtyFlag = false;
});

function rebuildIndexes(state: ExamsDatabaseState): void {
  const nextExamsByCourse = new Map<string, CourseExamRecord[]>();
  const nextExamByKey = new Map<string, CourseExamRecord>();
  for (const exam of state.exams) {
    nextExamByKey.set(`${exam.courseId}::${exam.id}`, exam);
    const arr = nextExamsByCourse.get(exam.courseId) || [];
    arr.push(exam);
    nextExamsByCourse.set(exam.courseId, arr);
  }
  for (const [cid, list] of nextExamsByCourse.entries()) {
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    nextExamsByCourse.set(cid, list);
  }

  const nextSubsByCourse = new Map<string, ExamSubmissionRecord[]>();
  const nextSubsByExam = new Map<string, ExamSubmissionRecord[]>();
  const nextSubsByExamUser = new Map<string, ExamSubmissionRecord[]>();

  for (const sub of state.submissions) {
    const cArr = nextSubsByCourse.get(sub.courseId) || [];
    cArr.push(sub);
    nextSubsByCourse.set(sub.courseId, cArr);

    const eArr = nextSubsByExam.get(sub.examId) || [];
    eArr.push(sub);
    nextSubsByExam.set(sub.examId, eArr);

    const euKey = `${sub.examId}::${sub.userId}`;
    const euArr = nextSubsByExamUser.get(euKey) || [];
    euArr.push(sub);
    nextSubsByExamUser.set(euKey, euArr);
  }

  examsByCourseIndex = nextExamsByCourse;
  examByCourseAndIdIndex = nextExamByKey;
  submissionsByCourseIndex = nextSubsByCourse;
  submissionsByExamIndex = nextSubsByExam;
  submissionsByExamUserIndex = nextSubsByExamUser;
}

function indexNewSubmission(sub: ExamSubmissionRecord): void {
  const cArr = submissionsByCourseIndex.get(sub.courseId) || [];
  cArr.push(sub);
  submissionsByCourseIndex.set(sub.courseId, cArr);

  const eArr = submissionsByExamIndex.get(sub.examId) || [];
  eArr.push(sub);
  submissionsByExamIndex.set(sub.examId, eArr);

  const euKey = `${sub.examId}::${sub.userId}`;
  const euArr = submissionsByExamUserIndex.get(euKey) || [];
  euArr.push(sub);
  submissionsByExamUserIndex.set(euKey, euArr);

  meritCache.delete(sub.examId);
}

function loadStateFromDisk(): ExamsDatabaseState {
  if (memoryState) return memoryState;
  try {
    if (fs.existsSync(EXAMS_DB_FILE)) {
      const raw = fs.readFileSync(EXAMS_DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ExamsDatabaseState>;
      memoryState = {
        exams: Array.isArray(parsed.exams) ? parsed.exams : [],
        submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
      };
      rebuildIndexes(memoryState);
      return memoryState;
    }
  } catch {
    // fallback to clean state
  }
  memoryState = { exams: [], submissions: [] };
  rebuildIndexes(memoryState);
  return memoryState;
}

async function performAsyncFlush(): Promise<void> {
  if (!dirtyFlag || !memoryState) return;
  dirtyFlag = false;
  const snapshotJson = JSON.stringify(memoryState);
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${EXAMS_DB_FILE}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmpFile, snapshotJson, 'utf8');
    await fs.promises.rename(tmpFile, EXAMS_DB_FILE);
    notifyDataFileChanged('exams-db.json');
  } catch (err) {
    dirtyFlag = true;
    console.warn('[ExamsStore] Async flush error:', err);
  }
}

function scheduleFlushToDisk(): void {
  dirtyFlag = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!flushInFlight) {
      flushInFlight = performAsyncFlush()
        .catch(() => undefined)
        .finally(() => {
          flushInFlight = null;
          if (dirtyFlag) scheduleFlushToDisk();
        });
    }
  }, 300);
}

export function flushExamsToDiskSync(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!dirtyFlag || !memoryState) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${EXAMS_DB_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(memoryState), 'utf8');
    fs.renameSync(tmpFile, EXAMS_DB_FILE);
    dirtyFlag = false;
    notifyDataFileChanged('exams-db.json');
  } catch (err) {
    console.warn('[ExamsStore] Sync shutdown flush failed:', err);
  }
}

export function withExamsLock<T>(
  fn: (state: ExamsDatabaseState) => Promise<T> | T,
  options?: { rebuildAll?: boolean }
): Promise<T> {
  const next = mutationQueue.then(async () => {
    const current = loadStateFromDisk();
    const result = await fn(current);
    stateVersion += 1;
    if (options?.rebuildAll !== false) {
      rebuildIndexes(current);
      meritCache.clear();
      examPayloadCache.clear();
    }
    scheduleFlushToDisk();
    return result;
  });
  mutationQueue = next.catch(() => undefined);
  return next;
}

/**
 * Fast non-blocking submission append (avoids full array cloning & blocking fs writes under heavy live exam load).
 */
export function appendSubmissionFast(
  examId: string,
  userId: string,
  isLiveMode: boolean,
  buildSubmission: () => ExamSubmissionRecord
): Promise<{ conflict: true } | { conflict: false; submission: ExamSubmissionRecord }> {
  const next = mutationQueue.then(() => {
    const state = loadStateFromDisk();
    const euKey = `${examId}::${userId}`;
    if (isLiveMode && (submissionsByExamUserIndex.get(euKey)?.length || 0) > 0) {
      return { conflict: true as const };
    }
    const submission = buildSubmission();
    state.submissions.push(submission);
    stateVersion += 1;
    indexNewSubmission(submission);
    scheduleFlushToDisk();
    return { conflict: false as const, submission };
  });
  mutationQueue = next.catch(() => undefined);
  return next;
}

export function readAllExams(): CourseExamRecord[] {
  const state = loadStateFromDisk();
  return [...state.exams].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function readCourseExams(courseId: string): CourseExamRecord[] {
  loadStateFromDisk();
  return examsByCourseIndex.get(courseId) || [];
}

export function readCourseSubmissions(courseId: string): ExamSubmissionRecord[] {
  loadStateFromDisk();
  return submissionsByCourseIndex.get(courseId) || [];
}

export function readExamSubmissions(examId: string): ExamSubmissionRecord[] {
  loadStateFromDisk();
  return submissionsByExamIndex.get(examId) || [];
}

export function readUserExamSubmissions(examId: string, userId: string): ExamSubmissionRecord[] {
  loadStateFromDisk();
  return submissionsByExamUserIndex.get(`${examId}::${userId}`) || [];
}

export function readExamById(courseId: string, examId: string): CourseExamRecord | null {
  loadStateFromDisk();
  return examByCourseAndIdIndex.get(`${courseId}::${examId}`) || null;
}

/**
 * Returns pre-serialized question arrays and totalMarks from memory cache so
 * thousands of simultaneous students loading a 200+ MCQ exam trigger zero per-request mapping.
 */
export function getCachedExamQuestionProjection(exam: CourseExamRecord): CachedExamQuestionPayload {
  const cached = examPayloadCache.get(exam.id);
  if (cached && cached.stateVersion === stateVersion) {
    return cached;
  }

  let totalMarks = 0;
  const strippedQuestions: CachedExamQuestionPayload['strippedQuestions'] = new Array(
    exam.questions.length
  );
  const revealedQuestions: CachedExamQuestionPayload['revealedQuestions'] = new Array(
    exam.questions.length
  );

  for (let i = 0; i < exam.questions.length; i++) {
    const q = exam.questions[i];
    const marks = q.marks || 1;
    totalMarks += marks;
    strippedQuestions[i] = {
      id: q.id,
      questionText: q.questionText,
      options: q.options,
      marks,
    };
    revealedQuestions[i] = {
      id: q.id,
      questionText: q.questionText,
      options: q.options,
      marks,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
    };
  }

  const fallbackOfflineMarks =
    exam.mode === 'OFFLINE' && exam.questions.length === 0
      ? Math.max(1, Number(exam.offlineTotalMarks) || Number(exam.offlineTotalQuestions) || 100)
      : totalMarks;

  const entry: CachedExamQuestionPayload = {
    stateVersion,
    totalMarks: exam.questions.length > 0 ? totalMarks : fallbackOfflineMarks,
    strippedQuestions,
    revealedQuestions,
  };
  examPayloadCache.set(exam.id, entry);
  return entry;
}

export function getLiveWindowStatus(
  exam: CourseExamRecord,
  nowMs = Date.now()
): 'UPCOMING' | 'OPEN' | 'ENDED' | 'PRACTICE_OPEN' | 'OFFLINE_PUBLISHED' {
  if (exam.mode === 'PRACTICE') return 'PRACTICE_OPEN';
  if (exam.mode === 'OFFLINE') return 'OFFLINE_PUBLISHED';
  const startMs = exam.startAt ? new Date(exam.startAt).getTime() : 0;
  const endMs = exam.endAt ? new Date(exam.endAt).getTime() : Number.MAX_SAFE_INTEGER;
  if (startMs && nowMs < startMs) return 'UPCOMING';
  if (endMs && nowMs >= endMs) return 'ENDED';
  return 'OPEN';
}

export function getResultPublishIso(exam: CourseExamRecord): string | null {
  if (exam.mode === 'OFFLINE') {
    return exam.resultPublishAt || exam.updatedAt || exam.createdAt || null;
  }
  if (exam.mode !== 'LIVE') return null;
  if (exam.resultPublishAt) {
    const t = new Date(exam.resultPublishAt).getTime();
    if (!isNaN(t) && t > 0) return exam.resultPublishAt;
  }
  return exam.endAt || null;
}

export function isLiveResultPublished(exam: CourseExamRecord, nowMs = Date.now()): boolean {
  if (exam.mode === 'PRACTICE') return true;
  if (exam.mode === 'OFFLINE') {
    if (exam.offlinePublished === false) return false;
    if (exam.resultPublishAt) {
      const t = new Date(exam.resultPublishAt).getTime();
      if (!isNaN(t) && t > 0) return nowMs >= t;
    }
    return true;
  }
  const iso = getResultPublishIso(exam);
  const publishMs = iso ? new Date(iso).getTime() : 0;
  return Boolean(publishMs && !isNaN(publishMs) && nowMs >= publishMs);
}

function sortSubmissionsForMerit(
  rawExamSubs: ExamSubmissionRecord[],
  mode: ExamMode = 'LIVE'
): ExamSubmissionRecord[] {
  return [...rawExamSubs].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    if (mode === 'OFFLINE') {
      if (a.wrongCount !== b.wrongCount) return a.wrongCount - b.wrongCount;
      return (a.userName || '').localeCompare(b.userName || '');
    }
    if (a.timeTakenSeconds !== b.timeTakenSeconds) {
      return a.timeTakenSeconds - b.timeTakenSeconds;
    }
    return new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime();
  });
}

export function computeAdminExamMeritList(exam: CourseExamRecord): MeritEntry[] {
  const examSubs = sortSubmissionsForMerit(readExamSubmissions(exam.id), exam.mode);
  return examSubs.map((s, idx) => ({
    rank: idx + 1,
    userId: s.userId,
    userName: s.userName,
    studentId: s.studentId,
    score: s.score,
    totalMarks: s.totalMarks,
    correctCount: s.correctCount,
    wrongCount: s.wrongCount,
    unansweredCount: s.unansweredCount,
    accuracyPct: s.accuracyPct,
    timeTakenSeconds: exam.mode === 'OFFLINE' ? 0 : s.timeTakenSeconds,
    submittedAt: s.submittedAt,
  }));
}

export function computeLiveExamMeritList(
  exam: CourseExamRecord,
  _allSubmissions?: ExamSubmissionRecord[],
  nowMs = Date.now()
): {
  meritPublished: boolean;
  meritUnlocksAt: string | null;
  meritList: MeritEntry[];
  getRank: (userId: string) => number | null;
} {
  if (exam.mode !== 'LIVE' && exam.mode !== 'OFFLINE') {
    return {
      meritPublished: false,
      meritUnlocksAt: null,
      meritList: [],
      getRank: () => null,
    };
  }

  const unlockIso = getResultPublishIso(exam);
  const meritPublished = isLiveResultPublished(exam, nowMs);

  if (!meritPublished) {
    return {
      meritPublished: false,
      meritUnlocksAt: unlockIso,
      meritList: [],
      getRank: () => null,
    };
  }

  const cached = meritCache.get(exam.id);
  if (
    cached &&
    cached.stateVersion === stateVersion &&
    cached.meritPublished &&
    cached.meritUnlocksAt === unlockIso
  ) {
    return {
      meritPublished: true,
      meritUnlocksAt: cached.meritUnlocksAt,
      meritList: cached.meritList,
      getRank: (uid: string) => cached.rankByUserId.get(uid) ?? null,
    };
  }

  const examSubs = sortSubmissionsForMerit(readExamSubmissions(exam.id), exam.mode);

  const rankByUserId = new Map<string, number>();
  const meritList: MeritEntry[] = examSubs.map((s, idx) => {
    const rank = idx + 1;
    if (!rankByUserId.has(s.userId)) {
      rankByUserId.set(s.userId, rank);
    }
    return {
      rank,
      userId: s.userId,
      userName: s.userName,
      studentId: s.studentId,
      score: s.score,
      totalMarks: s.totalMarks,
      correctCount: s.correctCount,
      wrongCount: s.wrongCount,
      unansweredCount: s.unansweredCount,
      accuracyPct: s.accuracyPct,
      timeTakenSeconds: s.timeTakenSeconds,
      submittedAt: s.submittedAt,
    };
  });

  meritCache.set(exam.id, {
    stateVersion,
    meritPublished: true,
    meritUnlocksAt: unlockIso,
    meritList,
    rankByUserId,
  });

  return {
    meritPublished: true,
    meritUnlocksAt: unlockIso,
    meritList,
    getRank: (uid: string) => rankByUserId.get(uid) ?? null,
  };
}

export function createExamId(): string {
  return `exm_${crypto.randomBytes(6).toString('hex')}`;
}

export function createSubmissionId(): string {
  return `sub_${crypto.randomBytes(8).toString('hex')}`;
}

export async function deleteStudentExamSubmissions(userId: string): Promise<number> {
  const cleanId = (userId || '').trim();
  if (!cleanId) return 0;
  return withExamsLock((state) => {
    const before = state.submissions.length;
    state.submissions = state.submissions.filter((s) => s.userId !== cleanId);
    return before - state.submissions.length;
  });
}

export async function upsertOfflineSubmissions(
  courseId: string,
  examId: string,
  entries: ExamSubmissionRecord[],
  replaceAll = true
): Promise<ExamSubmissionRecord[]> {
  return withExamsLock((state) => {
    const incomingIds = new Set(entries.map((e) => e.userId));
    state.submissions = state.submissions.filter((s) => {
      if (s.examId !== examId || s.courseId !== courseId) return true;
      return replaceAll ? false : !incomingIds.has(s.userId);
    });
    for (const item of entries) {
      state.submissions.push(item);
    }
    const exam = state.exams.find((e) => e.id === examId && e.courseId === courseId);
    if (exam) {
      exam.offlinePublished = true;
      exam.updatedAt = new Date().toISOString();
    }
    return entries;
  });
}

export function formatExamDateTimeBn(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Dhaka',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function formatAnswerKeySmsSegment(
  questions: ExamQuestionRecord[],
  offlineAnswerKey?: string
): string {
  const lettersList: string[] = [];
  if (Array.isArray(questions) && questions.length > 0) {
    const mapIdx = ['A', 'B', 'C', 'D', 'E', 'F'];
    for (const q of questions) {
      const idx = Number(q.correctIndex);
      lettersList.push(mapIdx[idx] || 'A');
    }
  } else if (offlineAnswerKey) {
    const clean = String(offlineAnswerKey)
      .toUpperCase()
      .replace(/[^A-F]/g, '');
    for (const ch of clean) {
      lettersList.push(ch);
    }
  }

  if (lettersList.length === 0) return '';

  const letters = lettersList.join('');
  const parts: string[] = [];
  for (let i = 0; i < letters.length; i += 5) {
    const slice = letters.slice(i, i + 5);
    const start = i + 1;
    const end = i + slice.length;
    const label =
      start === 1 && end <= 5
        ? Array.from({ length: slice.length }, (_, k) => String(start + k)).join('')
        : start === end
        ? String(start)
        : `${start}-${end}`;
    parts.push(`(${label} - ${slice})`);
  }
  return parts.join(' ');
}

export async function updateExamOfflineAnswerKey(
  courseId: string,
  examId: string,
  offlineAnswerKey: string
): Promise<CourseExamRecord | null> {
  const cleanKey = String(offlineAnswerKey || '')
    .toUpperCase()
    .replace(/[^A-F]/g, '');
  return withExamsLock((state) => {
    const exam = state.exams.find((e) => e.id === examId && e.courseId === courseId);
    if (!exam) return null;
    exam.offlineAnswerKey = cleanKey || undefined;
    exam.updatedAt = new Date().toISOString();
    return exam;
  });
}

export async function markExamSubmissionSmsSent(
  examId: string,
  submissionIds: string[]
): Promise<void> {
  if (submissionIds.length === 0) return;
  await withExamsLock((state) => {
    const exam = state.exams.find((e) => e.id === examId);
    if (!exam) return;
    const merged = new Set<string>([
      ...(Array.isArray(exam.smsSentSubmissionIds) ? exam.smsSentSubmissionIds : []),
      ...submissionIds,
    ]);
    exam.smsSentSubmissionIds = Array.from(merged);
    exam.lastResultSmsAt = new Date().toISOString();
  });
}

export async function wipeAllExamSubmissions(): Promise<number> {
  return withExamsLock((state) => {
    const before = state.submissions.length;
    state.submissions = [];
    return before;
  });
}
