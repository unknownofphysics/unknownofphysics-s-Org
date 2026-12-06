import express, { type Request, type Response } from 'express';
import { verifyCourseAccess } from '../access/accessGuard.ts';
import { requireFullAdminAuth } from '../admin/authRoutes.ts';
import { findStudentById, findStudentByRoll } from '../students/authStore.ts';
import { dispatchCustomSms } from '../otp/senderConfig.ts';
import {
  type CourseExamRecord,
  type ExamQuestionRecord,
  type ExamSubmissionRecord,
  appendSubmissionFast,
  computeAdminExamMeritList,
  computeLiveExamMeritList,
  createExamId,
  createSubmissionId,
  formatAnswerKeySmsSegment,
  formatExamDateTimeBn,
  getCachedExamQuestionProjection,
  getLiveWindowStatus,
  getResultPublishIso,
  isLiveResultPublished,
  markExamSubmissionSmsSent,
  readAllExams,
  readCourseExams,
  readCourseSubmissions,
  readExamById,
  readExamSubmissions,
  readUserExamSubmissions,
  updateExamOfflineAnswerKey,
  upsertOfflineSubmissions,
  withExamsLock,
} from './store.ts';
import {
  getCourseFromCatalog,
  getUserEnrollments,
  listAllEnrollments,
} from '../payments/store.ts';
import { broadcastNotification } from '../notifications/store.ts';

function sanitizeQuestions(rawQuestions: unknown[]): ExamQuestionRecord[] {
  const clean: ExamQuestionRecord[] = [];
  for (let i = 0; i < rawQuestions.length; i++) {
    const q = rawQuestions[i] as any;
    if (!q || typeof q !== 'object') continue;
    const questionText = String(q.questionText || '').trim();
    const rawOptions = Array.isArray(q.options)
      ? q.options.map((o: any) => String(o || '').trim()).filter(Boolean)
      : [];
    if (!questionText || rawOptions.length < 2) continue;

    const correctIdxRaw = Number(q.correctIndex);
    const correctIndex =
      Number.isInteger(correctIdxRaw) && correctIdxRaw >= 0 && correctIdxRaw < rawOptions.length
        ? correctIdxRaw
        : 0;
    const marksRaw = Number(q.marks);
    const marks = Number.isFinite(marksRaw) && marksRaw > 0 ? Math.min(marksRaw, 100) : 1;

    clean.push({
      id: String(q.id || `q_${i + 1}_${Date.now()}`),
      questionText,
      options: rawOptions.slice(0, 6),
      correctIndex,
      marks,
      explanation: q.explanation ? String(q.explanation).trim() : undefined,
    });
  }
  return clean;
}

export function syncActiveLiveExamNotifications(nowMs = Date.now()): void {
  const exams = readAllExams();
  for (const exam of exams) {
    if (exam.mode !== 'LIVE') continue;
    if (getLiveWindowStatus(exam, nowMs) !== 'OPEN') continue;
    const endLabel = formatExamDateTimeBn(exam.endAt);
    broadcastNotification({
      type: 'LIVE_EXAM',
      title: `লাইভ পরীক্ষা শুরু হয়েছে: ${exam.title}`,
      message: `মোট ${exam.questions.length} টি প্রশ্ন · সময় ${exam.durationMinutes} মিনিট। পরীক্ষা শেষ হবে: ${endLabel || 'নির্ধারিত সময়ে'}। এখনই অংশগ্রহণ করুন!`,
      courseId: exam.courseId,
      link: `/dashboard/courses/${encodeURIComponent(exam.courseId)}?tab=exams&examId=${encodeURIComponent(exam.id)}`,
      dedupeKey: `liveexam-started:${exam.id}`,
      permanentDedupe: true,
    });
  }
}

function normalizeSmsTargetPhone(raw: string | undefined | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^\d]/g, '');
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return digits.slice(2); // 01XXXXXXXXX
  }
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export async function dispatchResultSmsForExam(
  examId: string,
  onlySubmissionIds?: string[],
  forceResend = false
): Promise<{
  sentSmsCount: number;
  liveGatewayCount: number;
  studentCount: number;
  skippedNoPhone: number;
}> {
  const exam = readAllExams().find((e) => e.id === examId);
  if (!exam || exam.mode === 'PRACTICE' || !isLiveResultPublished(exam)) {
    return { sentSmsCount: 0, liveGatewayCount: 0, studentCount: 0, skippedNoPhone: 0 };
  }

  const allSubs = readExamSubmissions(exam.id);
  if (allSubs.length === 0) {
    return { sentSmsCount: 0, liveGatewayCount: 0, studentCount: 0, skippedNoPhone: 0 };
  }

  const alreadySent = new Set(exam.smsSentSubmissionIds || []);
  const onlySet = onlySubmissionIds ? new Set(onlySubmissionIds) : null;
  const targetSubs = allSubs.filter((sub) => {
    if (onlySet && !onlySet.has(sub.id)) return false;
    if (!forceResend && alreadySent.has(sub.id)) return false;
    return true;
  });

  if (targetSubs.length === 0) {
    return { sentSmsCount: 0, liveGatewayCount: 0, studentCount: 0, skippedNoPhone: 0 };
  }

  const meritList = computeAdminExamMeritList(exam);
  const courseTitle = getCourseFromCatalog(exam.courseId)?.title || 'Unknown Of Physics';
  const ansSegment = formatAnswerKeySmsSegment(exam.questions, exam.offlineAnswerKey);

  let sentSmsCount = 0;
  let liveGatewayCount = 0;
  let skippedNoPhone = 0;
  const processedSubIds: string[] = [];

  for (const sub of targetSubs) {
    const student =
      findStudentById(sub.userId) ||
      (sub.studentId ? findStudentByRoll(sub.studentId) : null);

    const phones = new Set<string>();
    const p1 = normalizeSmsTargetPhone(student?.phone);
    const p2 = normalizeSmsTargetPhone(student?.parentPhone);
    if (p1) phones.add(p1);
    if (p2) phones.add(p2);

    processedSubIds.push(sub.id);
    if (phones.size === 0) {
      skippedNoPhone += 1;
      continue;
    }

    const meritRow = meritList.find(
      (m) =>
        m.userId === sub.userId ||
        (sub.studentId &&
          m.studentId &&
          m.studentId.trim().toUpperCase() === sub.studentId.trim().toUpperCase())
    );
    const studentName = student?.full_name || sub.userName || 'Student';
    const rollText = sub.studentId ? ` (${sub.studentId})` : '';
    const rankText = meritRow ? ` | Merit #${meritRow.rank}/${meritList.length}` : '';
    const ansText = ansSegment ? ` | Ans: ${ansSegment}` : '';
    const message = `Result: ${courseTitle} - ${exam.title} | ${studentName}${rollText}: ${sub.score}/${sub.totalMarks} | Correct:${sub.correctCount} Wrong:${sub.wrongCount}${rankText}${ansText}`;

    for (const toPhone of phones) {
      try {
        const res = await dispatchCustomSms({
          toPhone,
          message,
          portalLabel: 'Unknown Of Physics Result',
        });
        sentSmsCount += 1;
        if (res.deliveredVia === 'SMS_GATEWAY') {
          liveGatewayCount += 1;
        }
      } catch {
        // continue delivering to remaining numbers
      }
    }
  }

  await markExamSubmissionSmsSent(exam.id, processedSubIds);
  return {
    sentSmsCount,
    liveGatewayCount,
    studentCount: targetSubs.length,
    skippedNoPhone,
  };
}

export async function syncPublishedExamResultSmsSweep(nowMs = Date.now()): Promise<number> {
  const exams = readAllExams();
  let totalSent = 0;
  for (const exam of exams) {
    if (exam.mode !== 'LIVE' && exam.mode !== 'OFFLINE') continue;
    if (!isLiveResultPublished(exam, nowMs)) continue;
    const subs = readExamSubmissions(exam.id);
    if (subs.length === 0) continue;
    const sentSet = new Set(exam.smsSentSubmissionIds || []);
    const hasUnsent = subs.some((s) => !sentSet.has(s.id));
    if (!hasUnsent) continue;
    try {
      const outcome = await dispatchResultSmsForExam(exam.id);
      totalSent += outcome.sentSmsCount;
    } catch {
      // non-fatal
    }
  }
  return totalSent;
}

export function createExamsRouter() {
  const router = express.Router({ mergeParams: true });

  // Admin: list ALL exams across all courses for centralized merit list PDF export
  router.get('/admin/all-exams', requireFullAdminAuth, (_req: Request, res: Response) => {
    const exams = readAllExams();
    const nowMs = Date.now();
    const annotated = exams.map((exam) => {
      const subs = readExamSubmissions(exam.id);
      const projection = getCachedExamQuestionProjection(exam);
      const qCount =
        exam.questions.length > 0
          ? exam.questions.length
          : Number(exam.offlineTotalQuestions) || 0;
      return {
        id: exam.id,
        courseId: exam.courseId,
        subjectId: exam.subjectId,
        title: exam.title,
        mode: exam.mode,
        durationMinutes: exam.durationMinutes,
        startAt: exam.startAt,
        endAt: exam.endAt,
        resultPublishAt: getResultPublishIso(exam),
        meritPublished: isLiveResultPublished(exam, nowMs),
        offlinePublished: Boolean(exam.offlinePublished || subs.length > 0),
        offlineTotalQuestions: exam.offlineTotalQuestions,
        offlineTotalMarks: exam.offlineTotalMarks,
        negativeMarkPerWrong: exam.negativeMarkPerWrong || 0,
        windowStatus: getLiveWindowStatus(exam, nowMs),
        totalMarks: projection.totalMarks,
        questionCount: qCount,
        submissionCount: subs.length,
        offlineAnswerKey: exam.offlineAnswerKey || '',
        lastResultSmsAt: exam.lastResultSmsAt || null,
        createdAt: exam.createdAt,
      };
    });
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ exams: annotated });
  });

  // Admin: inspect all individual exam results (correct/wrong/skipped/marks/rank) for a specific student
  router.get('/admin/student-results/:userId', requireFullAdminAuth, (req: Request, res: Response) => {
    const cleanUserId = String(req.params.userId || '').trim();
    if (!cleanUserId) {
      return res.status(400).json({ error: 'Student userId is required' });
    }
    const student = findStudentById(cleanUserId);
    const normalizedRoll = student?.studentId ? String(student.studentId).trim().toUpperCase() : '';
    const exams = readAllExams();

    const results: Array<{
      submissionId: string;
      examId: string;
      examTitle: string;
      courseId: string;
      mode: 'LIVE' | 'PRACTICE' | 'OFFLINE';
      score: number;
      totalMarks: number;
      correctCount: number;
      wrongCount: number;
      unansweredCount: number;
      accuracyPct: number;
      timeTakenSeconds: number;
      rank: number | null;
      totalParticipants: number;
      submittedAt: string;
    }> = [];

    for (const exam of exams) {
      const subs = readExamSubmissions(exam.id);
      if (subs.length === 0) continue;
      const matchingSubs = subs.filter(
        (s) =>
          s.userId === cleanUserId ||
          (normalizedRoll && String(s.studentId || '').trim().toUpperCase() === normalizedRoll)
      );
      if (matchingSubs.length === 0) continue;

      const meritList = computeAdminExamMeritList(exam);
      const projection = getCachedExamQuestionProjection(exam);

      for (const sub of matchingSubs) {
        const meritRow = meritList.find(
          (m) =>
            m.userId === sub.userId ||
            (sub.studentId &&
              m.studentId &&
              m.studentId.trim().toUpperCase() === sub.studentId.trim().toUpperCase())
        );
        results.push({
          submissionId: sub.id,
          examId: exam.id,
          examTitle: exam.title,
          courseId: exam.courseId,
          mode: exam.mode,
          score: sub.score,
          totalMarks: sub.totalMarks || projection.totalMarks,
          correctCount: sub.correctCount,
          wrongCount: sub.wrongCount,
          unansweredCount: sub.unansweredCount,
          accuracyPct: sub.accuracyPct,
          timeTakenSeconds: exam.mode === 'OFFLINE' ? 0 : sub.timeTakenSeconds,
          rank: meritRow?.rank ?? null,
          totalParticipants: meritList.length,
          submittedAt: sub.submittedAt,
        });
      }
    }

    results.sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );

    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({
      studentId: student?.studentId || null,
      results,
    });
  });

  // Student: currently active LIVE exams across enrolled courses (for My Courses top Live Exam banner ONLY when OPEN)
  router.get('/student/live-now', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    if (!userId) {
      return res.json({ liveExams: [] });
    }

    const activeEnrollments = getUserEnrollments(userId);
    const enrolledCourseIds = Array.from(new Set(activeEnrollments.map((e) => e.courseId)));
    if (enrolledCourseIds.length === 0) {
      return res.json({ liveExams: [] });
    }

    const nowMs = Date.now();
    const allExams = readAllExams();
    const accessChecked = new Map<string, boolean>();
    const liveExams: Array<{
      examId: string;
      courseId: string;
      title: string;
      durationMinutes: number;
      questionCount: number;
      totalMarks: number;
      startAt: string | null;
      endAt: string | null;
      resultPublishAt: string | null;
      instructions?: string;
    }> = [];

    for (const exam of allExams) {
      if (exam.mode !== 'LIVE') continue;
      if (!enrolledCourseIds.includes(exam.courseId)) continue;
      if (getLiveWindowStatus(exam, nowMs) !== 'OPEN') continue;

      let hasAccess = accessChecked.get(exam.courseId);
      if (hasAccess === undefined) {
        const access = await verifyCourseAccess(userId, exam.courseId);
        hasAccess = access.allowed;
        accessChecked.set(exam.courseId, hasAccess);
      }
      if (!hasAccess) continue;

      // Hide once the student has already submitted this live exam
      const userSubs = readUserExamSubmissions(exam.id, userId);
      if (userSubs.length > 0) continue;

      const projection = getCachedExamQuestionProjection(exam);
      liveExams.push({
        examId: exam.id,
        courseId: exam.courseId,
        title: exam.title,
        durationMinutes: exam.durationMinutes,
        questionCount: exam.questions.length,
        totalMarks: projection.totalMarks,
        startAt: exam.startAt,
        endAt: exam.endAt,
        resultPublishAt: getResultPublishIso(exam),
        instructions: exam.instructions,
      });
    }

    liveExams.sort((a, b) => {
      const ta = a.endAt ? new Date(a.endAt).getTime() : Number.MAX_SAFE_INTEGER;
      const tb = b.endAt ? new Date(b.endAt).getTime() : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    });

    return res.json({ liveExams, serverTime: new Date(nowMs).toISOString() });
  });

  // Student: aggregated exam results across all enrolled courses (for Dashboard 'Download My Result')
  router.get('/student/my-results', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    if (!userId) {
      return res.json({ results: [] });
    }

    const activeEnrollments = getUserEnrollments(userId);
    const enrolledCourseIds = Array.from(new Set(activeEnrollments.map((e) => e.courseId)));
    const allExams = readAllExams();
    const nowMs = Date.now();
    const results: Array<{
      examId: string;
      courseId: string;
      title: string;
      mode: 'LIVE' | 'PRACTICE' | 'OFFLINE';
      durationMinutes: number;
      totalMarks: number;
      questionCount: number;
      resultPublishAt: string | null;
      resultPublished: boolean;
      myRank: number | null;
      participantCount: number;
      mySubmissionMeta: { submittedAt: string; timeTakenSeconds: number };
      mySubmission: ExamSubmissionRecord | null;
      questions: Array<{
        id: string;
        questionText: string;
        options: string[];
        marks: number;
        correctIndex?: number;
        explanation?: string;
      }>;
    }> = [];

    // Check exams in enrolled courses where student has submitted or received offline result
    const accessChecked = new Map<string, boolean>();
    for (const exam of allExams) {
      if (!enrolledCourseIds.includes(exam.courseId)) continue;
      let hasAccess = accessChecked.get(exam.courseId);
      if (hasAccess === undefined) {
        const access = await verifyCourseAccess(userId, exam.courseId);
        hasAccess = access.allowed;
        accessChecked.set(exam.courseId, hasAccess);
      }
      if (!hasAccess) continue;

      const userSubsRaw = readUserExamSubmissions(exam.id, userId);
      if (userSubsRaw.length === 0) continue;

      const sortedSubs =
        userSubsRaw.length > 1
          ? [...userSubsRaw].sort(
              (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
            )
          : userSubsRaw;
      const latestSub = sortedSubs[0];
      const projection = getCachedExamQuestionProjection(exam);
      const published = exam.mode === 'PRACTICE' || isLiveResultPublished(exam, nowMs);
      const participantCount = readExamSubmissions(exam.id).length;

      let myRank: number | null = null;
      if ((exam.mode === 'LIVE' || exam.mode === 'OFFLINE') && published) {
        const merit = computeLiveExamMeritList(exam, undefined, nowMs);
        myRank = merit.getRank(userId);
      }

      const qCount =
        exam.questions.length > 0
          ? exam.questions.length
          : Number(exam.offlineTotalQuestions) ||
            (latestSub.correctCount + latestSub.wrongCount + latestSub.unansweredCount);

      results.push({
        examId: exam.id,
        courseId: exam.courseId,
        title: exam.title,
        mode: exam.mode,
        durationMinutes: exam.durationMinutes,
        totalMarks: projection.totalMarks || latestSub.totalMarks,
        questionCount: qCount,
        resultPublishAt: getResultPublishIso(exam),
        resultPublished: published,
        myRank,
        participantCount,
        mySubmissionMeta: {
          submittedAt: latestSub.submittedAt,
          timeTakenSeconds: exam.mode === 'OFFLINE' ? 0 : latestSub.timeTakenSeconds,
        },
        mySubmission: published ? latestSub : null,
        questions: published ? projection.revealedQuestions : [],
      });
    }

    results.sort(
      (a, b) =>
        new Date(b.mySubmissionMeta.submittedAt).getTime() -
        new Date(a.mySubmissionMeta.submittedAt).getTime()
    );

    return res.json({ results, serverTime: new Date(nowMs).toISOString() });
  });

  // Admin: fetch all exams for a course (with full keys + O(1) submission counts)
  router.get('/:courseId/admin-exams', requireFullAdminAuth, (req: Request, res: Response) => {
    const { courseId } = req.params;
    const exams = readCourseExams(courseId);

    const annotated = exams.map((exam) => {
      const subCount = readExamSubmissions(exam.id).length;
      const projection = getCachedExamQuestionProjection(exam);
      return {
        ...exam,
        resultPublishAt: getResultPublishIso(exam),
        meritPublished: isLiveResultPublished(exam),
        totalMarks: projection.totalMarks,
        submissionCount: subCount,
        windowStatus: getLiveWindowStatus(exam),
      };
    });

    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ exams: annotated });
  });

  // Admin: fetch full sorted merit list for PDF download
  router.get(
    '/:courseId/admin-exams/:examId/merit',
    requireFullAdminAuth,
    (req: Request, res: Response) => {
      const { courseId, examId } = req.params;
      const exam = readExamById(courseId, examId);
      if (!exam) {
        return res.status(404).json({ error: 'পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
      }
      const projection = getCachedExamQuestionProjection(exam);
      const meritList = computeAdminExamMeritList(exam);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        exam: {
          id: exam.id,
          title: exam.title,
          mode: exam.mode,
          durationMinutes: exam.durationMinutes,
          totalMarks: projection.totalMarks,
          questionCount:
            exam.questions.length > 0
              ? exam.questions.length
              : Number(exam.offlineTotalQuestions) || 0,
          startAt: exam.startAt,
          endAt: exam.endAt,
          resultPublishAt: getResultPublishIso(exam),
        },
        meritList,
      });
    }
  );

  // Admin: list enrolled students for a course (used for Offline Exam result entry)
  router.get(
    '/:courseId/admin-enrolled-students',
    requireFullAdminAuth,
    (req: Request, res: Response) => {
      const { courseId } = req.params;
      const allEnrs = listAllEnrollments().filter(
        (e) => e.courseId === courseId && e.status === 'ACTIVE'
      );
      const seenUserIds = new Set<string>();
      const students: Array<{
        userId: string;
        fullName: string;
        studentId?: string;
        email?: string;
        phone?: string;
      }> = [];

      for (const enr of allEnrs) {
        if (!enr.userId || seenUserIds.has(enr.userId)) continue;
        seenUserIds.add(enr.userId);
        const st = findStudentById(enr.userId);
        students.push({
          userId: enr.userId,
          fullName: st?.full_name || enr.userId,
          studentId: st?.studentId,
          email: st?.email && !st.email.endsWith('@uop-mobile.com') ? st.email : undefined,
          phone: st?.phone,
        });
      }

      students.sort((a, b) => (a.studentId || a.fullName).localeCompare(b.studentId || b.fullName));
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({ students });
    }
  );

  // Admin: publish/upsert Offline Exam student results (NO timeTakenSeconds required or displayed)
  router.post(
    '/:courseId/admin-exams/:examId/offline-results',
    requireFullAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const { courseId, examId } = req.params;
        const exam = readExamById(courseId, examId);
        if (!exam) {
          return res.status(404).json({ error: 'পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
        }
        if (exam.mode !== 'OFFLINE') {
          return res.status(400).json({ error: 'শুধুমাত্র Offline পরীক্ষার ফলাফল এখান থেকে পাবলিশ করা যাবে।' });
        }

        const rawEntries = Array.isArray(req.body?.entries) ? req.body.entries : [];
        if (rawEntries.length === 0) {
          return res.status(400).json({ error: 'অন্তত ১ জন শিক্ষার্থীর ফলাফল যোগ করুন।' });
        }

        const projection = getCachedExamQuestionProjection(exam);
        const defaultTotalQ =
          exam.questions.length > 0
            ? exam.questions.length
            : Math.max(1, Number(exam.offlineTotalQuestions) || 50);
        const defaultTotalMarks =
          exam.questions.length > 0
            ? projection.totalMarks
            : Math.max(1, Number(exam.offlineTotalMarks) || defaultTotalQ);
        const marksPerQ = defaultTotalMarks / Math.max(1, defaultTotalQ);

        const nowIso = new Date().toISOString();
        const sanitizedRecords: ExamSubmissionRecord[] = [];

        for (let i = 0; i < rawEntries.length; i++) {
          const item = rawEntries[i];
          if (!item || typeof item !== 'object') continue;
          const uid = String(item.userId || '').trim();
          const rawRoll = item.studentId ? String(item.studentId).trim() : '';
          const st =
            (uid ? findStudentById(uid) : null) ||
            (rawRoll ? findStudentByRoll(rawRoll) : null);
          const userName = String(st?.full_name || item.userName || '').trim();
          if (!uid && !st && !userName && !rawRoll) continue;

          const effectiveUserId =
            st?.id ||
            (uid && !uid.startsWith('offline_') ? uid : '') ||
            (rawRoll
              ? `offline_roll_${rawRoll.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
              : '') ||
            uid ||
            `offline_${userName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${i}`;
          const studentId = st?.studentId || (rawRoll || undefined);

          const correctCount = Math.max(0, Math.round(Number(item.correctCount) || 0));
          const wrongCount = Math.max(0, Math.round(Number(item.wrongCount) || 0));
          const rawSkipped =
            item.unansweredCount !== undefined && item.unansweredCount !== ''
              ? Math.max(0, Math.round(Number(item.unansweredCount) || 0))
              : Math.max(0, defaultTotalQ - correctCount - wrongCount);

          const totalQForAccuracy = Math.max(
            defaultTotalQ,
            correctCount + wrongCount + rawSkipped
          );
          const totalMarks =
            Number(item.totalMarks) > 0 ? Number(item.totalMarks) : defaultTotalMarks;

          const computedScore =
            correctCount * marksPerQ - wrongCount * (exam.negativeMarkPerWrong || 0);
          const score =
            item.score !== undefined &&
            item.score !== '' &&
            Number.isFinite(Number(item.score))
              ? Math.round(Number(item.score) * 100) / 100
              : Math.round(computedScore * 100) / 100;

          const accuracyPct =
            totalQForAccuracy > 0
              ? Math.round((correctCount / totalQForAccuracy) * 100)
              : 0;

          sanitizedRecords.push({
            id: createSubmissionId(),
            examId: exam.id,
            courseId,
            userId: effectiveUserId,
            userName: userName || 'Student',
            studentId,
            isOffline: true,
            answers: {},
            score,
            totalMarks,
            correctCount,
            wrongCount,
            unansweredCount: rawSkipped,
            accuracyPct,
            timeTakenSeconds: 0,
            submittedAt: nowIso,
          });
        }

        if (sanitizedRecords.length === 0) {
          return res.status(400).json({ error: 'সঠিক ফরম্যাটে অন্তত ১ জন শিক্ষার্থীর নম্বর দিন।' });
        }

        if (typeof req.body?.offlineAnswerKey === 'string') {
          await updateExamOfflineAnswerKey(courseId, exam.id, req.body.offlineAnswerKey);
        }

        await upsertOfflineSubmissions(courseId, exam.id, sanitizedRecords);
        const updatedExam = readExamById(courseId, exam.id) || exam;
        const meritList = computeAdminExamMeritList(updatedExam);

        broadcastNotification({
          type: 'ANNOUNCEMENT',
          title: `অফলাইন পরীক্ষার রেজাল্ট প্রকাশিত: ${updatedExam.title}`,
          message: `মোট ${meritList.length} জন শিক্ষার্থীর ফলাফল ও মেরিট লিস্ট প্রকাশিত হয়েছে। আপনার ফলাফল ও PDF ডাউনলোড করুন।`,
          courseId,
          link: `/dashboard/courses/${encodeURIComponent(courseId)}?tab=exams&examId=${encodeURIComponent(updatedExam.id)}`,
          dedupeKey: `offline-result:${updatedExam.id}`,
        });

        const smsStats = await dispatchResultSmsForExam(
          updatedExam.id,
          sanitizedRecords.map((r) => r.id),
          true
        ).catch(() => ({
          sentSmsCount: 0,
          liveGatewayCount: 0,
          studentCount: sanitizedRecords.length,
          skippedNoPhone: 0,
        }));

        return res.json({
          savedCount: sanitizedRecords.length,
          publishedCount: sanitizedRecords.length,
          meritList,
          smsStats,
        });
      } catch (err) {
        console.error('[Offline Results Error]', err);
        return res.status(500).json({ error: 'অফলাইন ফলাফল সংরক্ষণ করা যায়নি।' });
      }
    }
  );

  // Admin: manually dispatch/resend Result SMS (with formatted answer key) to student & parent phones
  router.post(
    '/:courseId/admin-exams/:examId/send-result-sms',
    requireFullAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const { courseId, examId } = req.params;
        const exam = readExamById(courseId, examId);
        if (!exam) {
          return res.status(404).json({ error: 'পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
        }
        if (exam.mode === 'PRACTICE') {
          return res
            .status(400)
            .json({ error: 'Practice পরীক্ষার জন্য অটো রেজাল্ট SMS প্রযোজ্য নয়।' });
        }
        if (!isLiveResultPublished(exam)) {
          return res
            .status(400)
            .json({ error: 'রেজাল্ট এখনো প্রকাশিত হয়নি — প্রকাশের পর SMS পাঠানো যাবে।' });
        }
        if (typeof req.body?.offlineAnswerKey === 'string') {
          await updateExamOfflineAnswerKey(courseId, exam.id, req.body.offlineAnswerKey);
        }
        const forceResend = Boolean(req.body?.forceResend ?? true);
        const stats = await dispatchResultSmsForExam(exam.id, undefined, forceResend);
        const refreshed = readExamById(courseId, examId) || exam;
        return res.json({
          ok: true,
          answerKeyPreview: formatAnswerKeySmsSegment(
            refreshed.questions,
            refreshed.offlineAnswerKey
          ),
          ...stats,
        });
      } catch (err) {
        console.error('[Send Result SMS Error]', err);
        return res.status(500).json({ error: 'রেজাল্ট SMS পাঠাতে সমস্যা হয়েছে।' });
      }
    }
  );

  // Admin: create or update exam
  router.post('/:courseId/exams', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const { courseId } = req.params;
      const body = req.body || {};

      const title = String(body.title || '').trim();
      const mode: 'LIVE' | 'PRACTICE' | 'OFFLINE' =
        body.mode === 'LIVE' ? 'LIVE' : body.mode === 'OFFLINE' ? 'OFFLINE' : 'PRACTICE';
      const durationMinutes = Math.max(1, Math.min(360, Number(body.durationMinutes) || 20));
      const negativeRaw = Number(body.negativeMarkPerWrong || 0);
      const negativeMarkPerWrong =
        Number.isFinite(negativeRaw) && negativeRaw >= 0 ? Math.min(negativeRaw, 5) : 0;

      if (!title) {
        return res.status(400).json({ error: 'অনুগ্রহ করে পরীক্ষার শিরোনাম (Title) লিখুন।' });
      }

      const questions = sanitizeQuestions(Array.isArray(body.questions) ? body.questions : []);
      const offlineTotalQuestions =
        mode === 'OFFLINE'
          ? Math.max(
              questions.length,
              Math.round(Number(body.offlineTotalQuestions) || 0)
            )
          : undefined;
      const offlineTotalMarks =
        mode === 'OFFLINE'
          ? Math.max(
              questions.reduce((sum, q) => sum + (q.marks || 1), 0),
              Number(body.offlineTotalMarks) || 0
            )
          : undefined;

      if (mode !== 'OFFLINE' && questions.length === 0) {
        return res.status(400).json({
          error: 'অন্তত ১টি সম্পূর্ণ MCQ প্রশ্ন এবং ২টি অপশন যোগ করুন।',
        });
      }

      if (mode === 'OFFLINE' && questions.length === 0 && (!offlineTotalQuestions || !offlineTotalMarks)) {
        return res.status(400).json({
          error: 'অফলাইন পরীক্ষার মোট প্রশ্ন সংখ্যা ও পূর্ণমান (Total Marks) নির্ধারণ করুন অথবা MCQ প্রশ্ন যোগ করুন।',
        });
      }

      const cleanInstructions = body.instructions ? String(body.instructions).trim() : undefined;

      let startAt: string | null = null;
      let endAt: string | null = null;
      let resultPublishAt: string | null = null;

      if (mode === 'LIVE') {
        const rawStart = body.startAt ? new Date(String(body.startAt)) : null;
        const rawEnd = body.endAt ? new Date(String(body.endAt)) : null;
        if (!rawStart || isNaN(rawStart.getTime()) || !rawEnd || isNaN(rawEnd.getTime())) {
          return res.status(400).json({
            error: 'লাইভ পরীক্ষার জন্য শুরু (Start Time) এবং শেষ হওয়ার সময় (End Time) নির্ধারণ করুন।',
          });
        }
        if (rawEnd.getTime() <= rawStart.getTime()) {
          return res.status(400).json({
            error: 'শেষ হওয়ার সময় অবশ্যই শুরু হওয়ার সময়ের পর হতে হবে।',
          });
        }
        startAt = rawStart.toISOString();
        endAt = rawEnd.toISOString();

        if (body.resultPublishAt) {
          const rawPub = new Date(String(body.resultPublishAt));
          if (isNaN(rawPub.getTime())) {
            return res.status(400).json({
              error: 'ফলাফল প্রকাশের সময় (Result Publish Time) সঠিক ফরম্যাটে দিন।',
            });
          }
          if (rawPub.getTime() < rawEnd.getTime()) {
            return res.status(400).json({
              error:
                'ফলাফল প্রকাশের সময় অবশ্যই পরীক্ষা শেষ হওয়ার সময়ের সমান বা তার পর হতে হবে।',
            });
          }
          resultPublishAt = rawPub.toISOString();
        } else {
          resultPublishAt = endAt;
        }
      }

      const cleanOfflineAnswerKey =
        mode === 'OFFLINE' && typeof body.offlineAnswerKey === 'string'
          ? body.offlineAnswerKey.toUpperCase().replace(/[^A-F]/g, '') || undefined
          : undefined;

      const nowIso = new Date().toISOString();
      const savedExam = await withExamsLock((state) => {
        const existingIdx = body.id
          ? state.exams.findIndex((e) => e.id === body.id && e.courseId === courseId)
          : -1;

        if (existingIdx >= 0) {
          const updated: CourseExamRecord = {
            ...state.exams[existingIdx],
            subjectId: body.subjectId ? String(body.subjectId) : undefined,
            title,
            description: body.description ? String(body.description).trim() : undefined,
            instructions: cleanInstructions,
            mode,
            durationMinutes,
            startAt,
            endAt,
            resultPublishAt,
            negativeMarkPerWrong,
            offlineTotalQuestions,
            offlineTotalMarks,
            offlineAnswerKey:
              mode === 'OFFLINE'
                ? cleanOfflineAnswerKey ?? state.exams[existingIdx].offlineAnswerKey
                : state.exams[existingIdx].offlineAnswerKey,
            questions,
            updatedAt: nowIso,
          };
          state.exams[existingIdx] = updated;
          return updated;
        }

        const created: CourseExamRecord = {
          id: createExamId(),
          courseId,
          subjectId: body.subjectId ? String(body.subjectId) : undefined,
          title,
          description: body.description ? String(body.description).trim() : undefined,
          instructions: cleanInstructions,
          mode,
          durationMinutes,
          startAt,
          endAt,
          resultPublishAt,
          negativeMarkPerWrong,
          offlineTotalQuestions,
          offlineTotalMarks,
          offlinePublished: mode === 'OFFLINE' ? true : undefined,
          offlineAnswerKey: cleanOfflineAnswerKey,
          questions,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        state.exams.push(created);
        return created;
      });

      if (savedExam.mode === 'LIVE') {
        const isOpenNow = getLiveWindowStatus(savedExam) === 'OPEN';
        const startLabel = formatExamDateTimeBn(savedExam.startAt);
        const endLabel = formatExamDateTimeBn(savedExam.endAt);
        const examDeepLink = `/dashboard/courses/${encodeURIComponent(
          courseId
        )}?tab=exams&examId=${encodeURIComponent(savedExam.id)}`;

        broadcastNotification({
          type: 'LIVE_EXAM',
          title: isOpenNow
            ? `লাইভ পরীক্ষা শুরু হয়েছে: ${savedExam.title}`
            : `নতুন লাইভ পরীক্ষা: ${savedExam.title}`,
          message: isOpenNow
            ? `মোট ${savedExam.questions.length} টি প্রশ্ন · সময় ${savedExam.durationMinutes} মিনিট। পরীক্ষা শেষ হবে: ${endLabel}। এখনই অংশগ্রহণ করুন!`
            : `শুরু: ${startLabel} · শেষ হবে: ${endLabel}। মোট ${savedExam.questions.length} টি প্রশ্ন (${savedExam.durationMinutes} মিনিট)।`,
          courseId,
          link: examDeepLink,
          dedupeKey: isOpenNow
            ? `liveexam-started:${savedExam.id}`
            : `liveexam-scheduled:${savedExam.id}`,
          permanentDedupe: true,
        });
      }

      return res.json({ saved: true, exam: savedExam });
    } catch (err) {
      console.error('[Admin Save Exam Error]', err);
      return res.status(500).json({ error: 'পরীক্ষা সংরক্ষণ করতে সমস্যা হয়েছে।' });
    }
  });

  // Admin: delete exam
  router.delete(
    '/:courseId/exams/:examId',
    requireFullAdminAuth,
    async (req: Request, res: Response) => {
      const { courseId, examId } = req.params;
      await withExamsLock((state) => {
        state.exams = state.exams.filter((e) => !(e.courseId === courseId && e.id === examId));
        state.submissions = state.submissions.filter(
          (s) => !(s.courseId === courseId && s.examId === examId)
        );
      });
      return res.json({ deleted: true });
    }
  );

  // Student: list course exams (redacts LIVE scores, solutions & explanations until resultPublishAt)
  router.get('/:courseId/exams', async (req: Request, res: Response) => {
    const { courseId } = req.params;
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';

    res.setHeader('Cache-Control', 'no-store, private');
    const access = await verifyCourseAccess(userId, courseId);
    if (!access.allowed) {
      return res.status(access.httpStatus).json({
        error: access.message,
        reason: access.reason,
      });
    }

    const exams = readCourseExams(courseId);
    const nowMs = Date.now();

    const safeExams = exams.map((exam) => {
      const windowStatus = getLiveWindowStatus(exam, nowMs);
      const userSubsRaw = readUserExamSubmissions(exam.id, userId);
      const userSubs =
        userSubsRaw.length > 1
          ? [...userSubsRaw].sort(
              (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
            )
          : userSubsRaw;

      const latestSub = userSubs[0] || null;
      const projection = getCachedExamQuestionProjection(exam);

      const livePublished =
        exam.mode === 'LIVE' || exam.mode === 'OFFLINE'
          ? isLiveResultPublished(exam, nowMs)
          : false;
      const canRevealSolutions =
        exam.mode === 'PRACTICE' ? Boolean(latestSub) : livePublished;
      const canRevealScore =
        exam.mode === 'PRACTICE' ? Boolean(latestSub) : livePublished;

      const questions = canRevealSolutions
        ? projection.revealedQuestions
        : projection.strippedQuestions;
      const totalMarks = projection.totalMarks;
      const questionCount =
        exam.questions.length > 0
          ? exam.questions.length
          : Number(exam.offlineTotalQuestions) || 0;
      const resultUnlocksAt = getResultPublishIso(exam);

      return {
        id: exam.id,
        courseId: exam.courseId,
        subjectId: exam.subjectId,
        title: exam.title,
        description: exam.description,
        instructions: exam.instructions,
        mode: exam.mode,
        durationMinutes: exam.durationMinutes,
        startAt: exam.startAt,
        endAt: exam.endAt,
        resultPublishAt: resultUnlocksAt,
        resultUnlocksAt,
        negativeMarkPerWrong: exam.negativeMarkPerWrong,
        totalMarks,
        questionCount,
        windowStatus,
        canAttempt:
          exam.mode === 'PRACTICE' ||
          (exam.mode === 'LIVE' && windowStatus === 'OPEN' && !latestSub),
        hasSubmitted: Boolean(latestSub),
        mySubmissionMeta: latestSub
          ? {
              submittedAt: latestSub.submittedAt,
              timeTakenSeconds: exam.mode === 'OFFLINE' ? 0 : latestSub.timeTakenSeconds,
            }
          : null,
        mySubmission: canRevealScore ? latestSub : null,
        attemptCount: userSubs.length,
        meritPublished: (exam.mode === 'LIVE' || exam.mode === 'OFFLINE') && livePublished,
        resultPublished:
          exam.mode === 'LIVE' || exam.mode === 'OFFLINE'
            ? livePublished
            : Boolean(latestSub),
        participantCount: readExamSubmissions(exam.id).length,
        questions,
      };
    });

    return res.json({ exams: safeExams, serverTime: new Date(nowMs).toISOString() });
  });

  // Student: high-throughput non-blocking exam submission (locks out LIVE exam & gates scores until resultPublishAt)
  router.post('/:courseId/exams/:examId/submit', async (req: Request, res: Response) => {
    try {
      const { courseId, examId } = req.params;
      const { userId, userName, studentId, answers, timeTakenSeconds } = req.body || {};

      res.setHeader('Cache-Control', 'no-store, private');
      const cleanUserId = String(userId || '').trim();
      const access = await verifyCourseAccess(cleanUserId, courseId);
      if (!access.allowed) {
        return res.status(access.httpStatus).json({
          error: access.message,
          reason: access.reason,
        });
      }

      const exam = readExamById(courseId, examId);
      if (!exam) {
        return res.status(404).json({ error: 'পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
      }

      const nowMs = Date.now();
      if (exam.mode === 'LIVE') {
        const startMs = exam.startAt ? new Date(exam.startAt).getTime() : 0;
        const endMs = exam.endAt ? new Date(exam.endAt).getTime() : 0;
        if (startMs && nowMs < startMs) {
          return res.status(400).json({ error: 'এই লাইভ পরীক্ষা এখনো শুরু হয়নি।' });
        }
        // 90s grace window under peak exam submission traffic
        if (endMs && nowMs > endMs + 90000) {
          return res.status(400).json({
            error: 'লাইভ পরীক্ষার সময়সীমা শেষ হয়ে গেছে। আর সাবমিট করা যাবে না।',
          });
        }
      }

      const safeAnswers: Record<string, number> =
        answers && typeof answers === 'object' ? answers : {};

      // Grade outside lock so CPU time never stalls the serialized queue
      let score = 0;
      let totalMarks = 0;
      let correctCount = 0;
      let wrongCount = 0;
      let unansweredCount = 0;

      for (const q of exam.questions) {
        const qMarks = q.marks || 1;
        totalMarks += qMarks;
        const chosen = safeAnswers[q.id];
        if (typeof chosen !== 'number' || !Number.isInteger(chosen) || chosen < 0) {
          unansweredCount += 1;
        } else if (chosen === q.correctIndex) {
          correctCount += 1;
          score += qMarks;
        } else {
          wrongCount += 1;
          score -= exam.negativeMarkPerWrong || 0;
        }
      }

      const roundedScore = Math.round(score * 100) / 100;
      const accuracyPct =
        exam.questions.length > 0
          ? Math.round((correctCount / exam.questions.length) * 100)
          : 0;

      const outcome = await appendSubmissionFast(
        examId,
        cleanUserId,
        exam.mode === 'LIVE',
        (): ExamSubmissionRecord => ({
          id: createSubmissionId(),
          examId,
          courseId,
          userId: cleanUserId,
          userName: String(userName || 'Student').trim().slice(0, 80) || 'Student',
          studentId: studentId ? String(studentId).trim().slice(0, 40) : undefined,
          answers: safeAnswers,
          score: roundedScore,
          totalMarks,
          correctCount,
          wrongCount,
          unansweredCount,
          accuracyPct,
          timeTakenSeconds: Math.max(1, Math.round(Number(timeTakenSeconds) || 1)),
          submittedAt: new Date().toISOString(),
        })
      );

      if (!('submission' in outcome)) {
        return res.status(409).json({
          error: 'আপনি ইতিমধ্যে এই লাইভ পরীক্ষায় অংশগ্রহণ করেছেন।',
        });
      }

      const submitNowMs = Date.now();
      const resultPublished =
        exam.mode === 'PRACTICE' || isLiveResultPublished(exam, submitNowMs);
      const resultUnlocksAt = getResultPublishIso(exam);

      if (!resultPublished) {
        return res.json({
          submitted: true,
          resultPublished: false,
          resultUnlocksAt,
          submissionReceipt: {
            id: outcome.submission.id,
            examId: outcome.submission.examId,
            submittedAt: outcome.submission.submittedAt,
            timeTakenSeconds: outcome.submission.timeTakenSeconds,
          },
          submission: null,
          solutions: null,
        });
      }

      if (exam.mode === 'LIVE') {
        void dispatchResultSmsForExam(exam.id, [outcome.submission.id]).catch(() => undefined);
      }

      return res.json({
        submitted: true,
        resultPublished: true,
        resultUnlocksAt,
        submission: outcome.submission,
        solutions: exam.questions.map((q) => ({
          id: q.id,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
        })),
      });
    } catch (err) {
      console.error('[Submit Exam Error]', err);
      return res.status(500).json({ error: 'উত্তরপত্র সাবমিট করতে সমস্যা হয়েছে।' });
    }
  });

  // Student: privacy-hardened merit lists (name + avatar + marks + time only) & full personal breakdown
  router.get('/:courseId/performance', async (req: Request, res: Response) => {
    const { courseId } = req.params;
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';

    res.setHeader('Cache-Control', 'no-store, private');
    const access = await verifyCourseAccess(userId, courseId);
    if (!access.allowed) {
      return res.status(access.httpStatus).json({
        error: access.message,
        reason: access.reason,
      });
    }

    const exams = readCourseExams(courseId);
    const submissions = readCourseSubmissions(courseId);
    const nowMs = Date.now();

    const liveExams = exams.filter((e) => e.mode === 'LIVE');
    const offlineExams = exams.filter((e) => e.mode === 'OFFLINE');
    const practiceExams = exams.filter((e) => e.mode === 'PRACTICE');

    const buildMeritBoard = (exam: CourseExamRecord) => {
      const windowStatus = getLiveWindowStatus(exam, nowMs);
      const projection = getCachedExamQuestionProjection(exam);
      const totalMarks = projection.totalMarks;
      const questionCount =
        exam.questions.length > 0
          ? exam.questions.length
          : Number(exam.offlineTotalQuestions) || 0;
      const { meritPublished, meritUnlocksAt, meritList, getRank } =
        computeLiveExamMeritList(exam, undefined, nowMs);

      const userSubs = readUserExamSubmissions(exam.id, userId);
      const myRawSub = userSubs[0] || null;
      const participantCount = readExamSubmissions(exam.id).length;

      const safeMeritList = meritPublished
        ? meritList.slice(0, 200).map((entry) => {
            const student = findStudentById(entry.userId);
            const safeName = student?.full_name || entry.userName || 'Student';
            const avatarUrl =
              student?.avatar_url ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                `${safeName}_${entry.rank}`
              )}`;
            return {
              rank: entry.rank,
              isMe: entry.userId === userId,
              userName: safeName,
              avatarUrl,
              score: entry.score,
              totalMarks: entry.totalMarks,
              timeTakenSeconds: exam.mode === 'OFFLINE' ? 0 : entry.timeTakenSeconds,
            };
          })
        : [];

      return {
        examId: exam.id,
        mode: exam.mode,
        title: exam.title,
        subjectId: exam.subjectId,
        startAt: exam.startAt,
        endAt: exam.endAt,
        resultPublishAt: meritUnlocksAt,
        durationMinutes: exam.durationMinutes,
        totalMarks,
        questionCount,
        windowStatus,
        participantCount,
        meritPublished,
        meritUnlocksAt,
        hasSubmitted: Boolean(myRawSub),
        mySubmissionMeta: myRawSub
          ? {
              submittedAt: myRawSub.submittedAt,
              timeTakenSeconds: exam.mode === 'OFFLINE' ? 0 : myRawSub.timeTakenSeconds,
            }
          : null,
        myRank: meritPublished ? getRank(userId) : null,
        mySubmission: meritPublished && myRawSub ? myRawSub : null,
        meritList: safeMeritList,
      };
    };

    const liveMeritBoards = liveExams.map(buildMeritBoard);
    const offlineMeritBoards = offlineExams.map(buildMeritBoard);

    const practiceHistory = practiceExams.map((exam) => {
      const totalMarks = exam.questions.reduce((sum, q) => sum + (q.marks || 1), 0);
      const rawAttempts = readUserExamSubmissions(exam.id, userId);
      const myAttempts =
        rawAttempts.length > 1
          ? [...rawAttempts].sort(
              (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
            )
          : rawAttempts;

      const bestAttempt =
        myAttempts.length > 0
          ? [...myAttempts].sort((a, b) => b.score - a.score || a.timeTakenSeconds - b.timeTakenSeconds)[0]
          : null;

      return {
        examId: exam.id,
        title: exam.title,
        subjectId: exam.subjectId,
        totalMarks,
        questionCount: exam.questions.length,
        attemptCount: myAttempts.length,
        bestScore: bestAttempt ? bestAttempt.score : null,
        latestAttempt: myAttempts[0] || null,
      };
    });

    const myAllSubs = submissions.filter((s) => s.userId === userId);
    const publishedExamIds = new Set<string>([
      ...practiceExams.map((e) => e.id),
      ...liveMeritBoards.filter((b) => b.meritPublished).map((b) => b.examId),
      ...offlineMeritBoards.filter((b) => b.meritPublished).map((b) => b.examId),
    ]);
    const myVisibleSubs = myAllSubs.filter((s) => publishedExamIds.has(s.examId));

    const avgAccuracy =
      myVisibleSubs.length > 0
        ? Math.round(
            myVisibleSubs.reduce((sum, s) => sum + s.accuracyPct, 0) / myVisibleSubs.length
          )
        : 0;

    const myPublishedRanks = [...liveMeritBoards, ...offlineMeritBoards]
      .map((b) => b.myRank)
      .filter((r): r is number => typeof r === 'number');

    return res.json({
      summary: {
        totalLiveExams: liveExams.length,
        attemptedLiveExams: liveMeritBoards.filter((b) => b.hasSubmitted).length,
        totalOfflineExams: offlineExams.length,
        totalPracticeExams: practiceExams.length,
        totalAttempts: myAllSubs.length,
        averageAccuracyPct: avgAccuracy,
        bestLiveRank:
          myPublishedRanks.length > 0 ? Math.min(...myPublishedRanks) : null,
      },
      liveMeritBoards,
      offlineMeritBoards,
      practiceHistory,
      serverTime: new Date(nowMs).toISOString(),
    });
  });

  return router;
}
