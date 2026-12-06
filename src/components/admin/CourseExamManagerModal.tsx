import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit,
  FileSpreadsheet,
  FileText,
  KeyRound,
  ListPlus,
  Loader2,
  Plus,
  Radio,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { escapePdfHtml, exportStructuredBlocksToA4Pdf } from '../../lib/pdfUtils';
import type { SubjectItem } from './CourseCurriculumModal';

interface ExamQuestionDraft {
  id: string;
  questionText: string;
  options: string[];
  correctIndex: number;
  marks: number;
  explanation?: string;
}

interface AdminExamItem {
  id: string;
  courseId: string;
  subjectId?: string;
  title: string;
  description?: string;
  instructions?: string;
  mode: 'LIVE' | 'PRACTICE' | 'OFFLINE';
  durationMinutes: number;
  startAt: string | null;
  endAt: string | null;
  resultPublishAt?: string | null;
  negativeMarkPerWrong: number;
  totalMarks: number;
  offlineTotalQuestions?: number;
  offlineTotalMarks?: number;
  offlineAnswerKey?: string;
  lastResultSmsAt?: string | null;
  submissionCount: number;
  windowStatus: 'UPCOMING' | 'OPEN' | 'ENDED' | 'PRACTICE_OPEN' | 'OFFLINE_PUBLISHED';
  meritPublished?: boolean;
  questions: ExamQuestionDraft[];
}

function formatAnswerKeyPreview(rawKey: string): string {
  const letters = String(rawKey || '')
    .toUpperCase()
    .replace(/[^A-F]/g, '');
  if (!letters) return '';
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

interface CourseExamManagerModalProps {
  course: {
    id: string;
    title: string;
  };
  initialMode?: 'LIVE' | 'PRACTICE' | 'OFFLINE';
  initialOfflineExamId?: string | null;
  onExamsChanged?: () => void;
  onClose: () => void;
}

const SAMPLE_COACHING_BULK = `1. SI পদ্ধতিতে বলের একক কোনটি?
A) জুল
B) নিউটন
C) ওয়াট
D) প্যাসকেল
Answer: B
Explanation: বল F = ma এর একক kg·m/s² বা নিউটন (N)।

২. নিচের কোনটি ভেক্টর রাশি?
ক) দ্রুতি
খ) কাজ
গ) বেগ
ঘ) সময়
উত্তর: গ
ব্যাখ্যা: বেগের মান ও দিক উভয়ই আছে, তাই এটি ভেক্টর রাশি।

3. মুক্তভাবে পড়ন্ত বস্তুর ত্বরণ (g) এর আদর্শ মান কত?
A) 8.9 m/s²
*B) 9.8 m/s²
C) 10.8 m/s²
D) 6.67 m/s²
Marks: 1`;

function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function defaultStartEndInputs(): { start: string; end: string; publish: string } {
  const now = new Date();
  const end = new Date(now.getTime() + 60 * 60 * 1000);
  const endStr = toLocalDateTimeInput(end.toISOString());
  return {
    start: toLocalDateTimeInput(now.toISOString()),
    end: endStr,
    publish: endStr,
  };
}

function createEmptyQuestion(): ExamQuestionDraft {
  return {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    questionText: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    marks: 1,
    explanation: '',
  };
}

function answerTokenToIndex(rawToken: string): number {
  const token = rawToken.trim().replace(/[().:\s]/g, '').toUpperCase();
  if (token === 'A' || token === '1' || token === '১' || token === 'ক') return 0;
  if (token === 'B' || token === '2' || token === '২' || token === 'খ') return 1;
  if (token === 'C' || token === '3' || token === '৩' || token === 'গ') return 2;
  if (token === 'D' || token === '4' || token === '৪' || token === 'ঘ') return 3;
  return -1;
}

function formatSecLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

/**
 * Smart MCQ Importer compatible with ACS / Udvash / Physics Hunters multi-line blocks,
 * pipe-delimited single lines, and CSV/TSV lines.
 */
function parseSmartMcqText(rawInput: string): ExamQuestionDraft[] {
  const input = rawInput.replace(/\r\n/g, '\n').trim();
  if (!input) return [];

  const parsed: ExamQuestionDraft[] = [];
  const allLines = input.split('\n');

  // 1. Pipe-delimited lines (Question | A | B | C | D | Correct | Marks | Explanation)
  const pipeLines = allLines.filter((l) => l.includes('|') && l.split('|').length >= 6);
  if (pipeLines.length > 0 && pipeLines.length >= allLines.filter((l) => l.trim()).length * 0.5) {
    pipeLines.forEach((line, idx) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 6 && parts[0]) {
        const mapped = answerTokenToIndex(parts[5]);
        const correctIndex = mapped >= 0 ? mapped : 0;
        const marks = parseFloat(parts[6] || '1') || 1;
        parsed.push({
          id: `q_bulk_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          questionText: parts[0],
          options: [parts[1], parts[2], parts[3], parts[4]],
          correctIndex,
          marks,
          explanation: parts[7] || '',
        });
      }
    });
    if (parsed.length > 0) return parsed;
  }

  // 2. CSV lines
  const nonEmptyLines = allLines.map((l) => l.trim()).filter(Boolean);
  const csvCandidate = nonEmptyLines.every((l) => l.split(',').length >= 6);
  if (csvCandidate && nonEmptyLines.length > 0) {
    nonEmptyLines.forEach((line, idx) => {
      const cols = line
        .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
        .map((c) => c.trim().replace(/^"|"$/g, ''));
      if (idx === 0 && /^(question|প্রশ্ন)/i.test(cols[0])) return;
      if (cols.length >= 6 && cols[0]) {
        const mapped = answerTokenToIndex(cols[5]);
        parsed.push({
          id: `q_csv_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          questionText: cols[0],
          options: [cols[1] || '', cols[2] || '', cols[3] || '', cols[4] || ''],
          correctIndex: mapped >= 0 ? mapped : 0,
          marks: parseFloat(cols[6] || '1') || 1,
          explanation: cols[7] || '',
        });
      }
    });
    if (parsed.length > 0) return parsed;
  }

  // 3. Multi-line coaching block parser
  const optionRegex = /^\s*(\*)?\s*\(?([A-Da-dকখগঘ1-4১-৪])\s*[).:\-]\s*(.+)$/;
  const answerRegex =
    /^\s*(?:ans(?:wer)?|correct(?:\s*ans(?:wer)?)?|উত্তর|সঠিক\s*উত্তর)\s*[:=\-]\s*(.+)$/i;
  const explanationRegex =
    /^\s*(?:exp(?:lanation)?|sol(?:ution)?|ব্যাখ্যা|সমাধান)\s*[:=\-]\s*(.+)$/i;
  const marksRegex = /^\s*(?:marks?|নম্বর|মান)\s*[:=\-]\s*([0-9০-৯.]+)$/i;
  const questionPrefixRegex = /^\s*(?:Q\.?\s*)?[0-9০-৯]+[).:\-]\s*/i;

  let current: {
    questionText: string;
    options: string[];
    correctIndex: number;
    marks: number;
    explanation: string;
  } | null = null;

  const flushCurrent = () => {
    if (!current) return;
    const cleanQ = current.questionText.trim();
    const cleanOpts = current.options.map((o) => o.trim()).filter(Boolean);
    if (cleanQ && cleanOpts.length >= 2) {
      parsed.push({
        id: `q_smart_${Date.now()}_${parsed.length}_${Math.random().toString(36).slice(2, 5)}`,
        questionText: cleanQ,
        options: [...cleanOpts, '', '', '', ''].slice(0, 4),
        correctIndex:
          current.correctIndex >= 0 && current.correctIndex < cleanOpts.length
            ? current.correctIndex
            : 0,
        marks: current.marks > 0 ? current.marks : 1,
        explanation: current.explanation.trim(),
      });
    }
    current = null;
  };

  for (const rawLine of allLines) {
    const line = rawLine.trim();
    if (!line) {
      if (current && current.options.length >= 2) {
        flushCurrent();
      }
      continue;
    }

    const ansMatch = line.match(answerRegex);
    if (ansMatch && current) {
      const idx = answerTokenToIndex(ansMatch[1]);
      if (idx >= 0) current.correctIndex = idx;
      continue;
    }

    const expMatch = line.match(explanationRegex);
    if (expMatch && current) {
      current.explanation = current.explanation
        ? `${current.explanation} ${expMatch[1].trim()}`
        : expMatch[1].trim();
      continue;
    }

    const marksMatch = line.match(marksRegex);
    if (marksMatch && current) {
      const normalizedNum = marksMatch[1].replace(/[০-৯]/g, (d) =>
        String('০১২৩৪৫৬৭৮৯'.indexOf(d))
      );
      const val = parseFloat(normalizedNum);
      if (!isNaN(val) && val > 0) current.marks = val;
      continue;
    }

    const optMatch = line.match(optionRegex);
    if (optMatch && current) {
      const hasLeadingStar = Boolean(optMatch[1]);
      let optText = optMatch[3].trim();
      const hasTrailingStar = /\*\s*$/.test(optText);
      if (hasTrailingStar) {
        optText = optText.replace(/\*\s*$/, '').trim();
      }
      const mappedSlot = answerTokenToIndex(optMatch[2]);
      const optIdx = mappedSlot >= 0 ? mappedSlot : current.options.length;
      if (optIdx < 4) {
        current.options[optIdx] = optText;
        if (hasLeadingStar || hasTrailingStar) {
          current.correctIndex = optIdx;
        }
        continue;
      }
    }

    if (!current || current.options.length >= 2) {
      flushCurrent();
      current = {
        questionText: line.replace(questionPrefixRegex, '').trim(),
        options: [],
        correctIndex: 0,
        marks: 1,
        explanation: '',
      };
    } else {
      current.questionText = `${current.questionText} ${line}`.trim();
    }
  }
  flushCurrent();

  return parsed;
}

function parseCsvOrTsvLine(line: string, delimiter: string): string[] {
  if (delimiter !== ',') {
    return line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
  }
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function toEnglishDigits(str: string): string {
  return String(str || '').replace(/[০-৯]/g, (d) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(d))
  );
}

interface ParsedOfflineImportEntry {
  studentId: string;
  userName: string;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  score: number;
}

function parseOfflineResultImportText(
  rawInput: string,
  totalQ: number,
  markPerQ: number,
  negMark: number
): ParsedOfflineImportEntry[] {
  const lines = rawInput
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const sample = lines[0];
  const delimiter = sample.includes('\t')
    ? '\t'
    : sample.includes(';') && !sample.includes(',')
    ? ';'
    : ',';

  const matrix = lines.map((l) => parseCsvOrTsvLine(l, delimiter));
  const firstRowLower = matrix[0].map((c) => c.toLowerCase());
  const hasHeader = firstRowLower.some((c) =>
    /roll|student|name|correct|wrong|skip|unanswered|score|mark|রোল|নাম|সঠিক|ভুল|স্কিপ|নম্বর/.test(
      c
    )
  );

  let rollCol = -1;
  let nameCol = -1;
  let correctCol = -1;
  let wrongCol = -1;
  let skippedCol = -1;
  let scoreCol = -1;

  if (hasHeader) {
    firstRowLower.forEach((h, i) => {
      if (rollCol === -1 && /roll|student.?id|^id$|রোল/.test(h)) rollCol = i;
      else if (nameCol === -1 && /name|student|নাম/.test(h)) nameCol = i;
      else if (correctCol === -1 && /correct|right|সঠিক/.test(h)) correctCol = i;
      else if (wrongCol === -1 && /wrong|incorrect|ভুল/.test(h)) wrongCol = i;
      else if (skippedCol === -1 && /skip|unanswered|blank|স্কিপ/.test(h))
        skippedCol = i;
      else if (scoreCol === -1 && /score|mark|total|obtained|নম্বর/.test(h))
        scoreCol = i;
    });
  }

  const startIdx = hasHeader ? 1 : 0;
  const results: ParsedOfflineImportEntry[] = [];

  for (let i = startIdx; i < matrix.length; i++) {
    const cols = matrix[i];
    if (cols.length < 2) continue;

    let studentId = '';
    let userName = '';
    let correctVal = 0;
    let wrongVal = 0;
    let skippedVal: number | null = null;
    let scoreVal: number | null = null;

    if (hasHeader && correctCol >= 0) {
      studentId = rollCol >= 0 ? (cols[rollCol] || '').trim() : '';
      userName = nameCol >= 0 ? (cols[nameCol] || '').trim() : '';
      correctVal = Math.max(
        0,
        Math.round(Number(toEnglishDigits(cols[correctCol] || '0')) || 0)
      );
      wrongVal =
        wrongCol >= 0
          ? Math.max(
              0,
              Math.round(Number(toEnglishDigits(cols[wrongCol] || '0')) || 0)
            )
          : 0;
      if (skippedCol >= 0 && cols[skippedCol] !== undefined && cols[skippedCol] !== '') {
        skippedVal = Math.max(
          0,
          Math.round(Number(toEnglishDigits(cols[skippedCol])) || 0)
        );
      }
      if (scoreCol >= 0 && cols[scoreCol] !== undefined && cols[scoreCol] !== '') {
        const parsedScore = Number(toEnglishDigits(cols[scoreCol]));
        if (Number.isFinite(parsedScore)) scoreVal = parsedScore;
      }
    } else {
      // Positional fallback: detect first numeric column
      const isNum = (s: string) =>
        /^-?\d+(\.\d+)?$/.test(toEnglishDigits(s || '').trim());
      if (cols.length >= 5 && isNum(cols[2]) && isNum(cols[3])) {
        studentId = cols[0].trim();
        userName = cols[1].trim();
        correctVal = Math.max(0, Math.round(Number(toEnglishDigits(cols[2])) || 0));
        wrongVal = Math.max(0, Math.round(Number(toEnglishDigits(cols[3])) || 0));
        if (cols[4] !== undefined && isNum(cols[4])) {
          skippedVal = Math.max(0, Math.round(Number(toEnglishDigits(cols[4])) || 0));
        }
        if (cols[5] !== undefined && isNum(cols[5])) {
          scoreVal = Number(toEnglishDigits(cols[5]));
        }
      } else if (cols.length >= 3 && isNum(cols[1]) && isNum(cols[2])) {
        const firstToken = cols[0].trim();
        if (/^uop[-_]/i.test(firstToken) || /^\d{3,}$/.test(firstToken)) {
          studentId = firstToken;
        } else {
          userName = firstToken;
        }
        correctVal = Math.max(0, Math.round(Number(toEnglishDigits(cols[1])) || 0));
        wrongVal = Math.max(0, Math.round(Number(toEnglishDigits(cols[2])) || 0));
        if (cols[3] !== undefined && isNum(cols[3])) {
          skippedVal = Math.max(0, Math.round(Number(toEnglishDigits(cols[3])) || 0));
        }
        if (cols[4] !== undefined && isNum(cols[4])) {
          scoreVal = Number(toEnglishDigits(cols[4]));
        }
      } else {
        continue;
      }
    }

    if (!studentId && !userName) continue;
    const computedSkipped =
      skippedVal !== null
        ? skippedVal
        : Math.max(0, totalQ - correctVal - wrongVal);
    const computedScore =
      scoreVal !== null
        ? Math.round(scoreVal * 100) / 100
        : Number((correctVal * markPerQ - wrongVal * negMark).toFixed(2));

    results.push({
      studentId,
      userName: userName || studentId || 'Student',
      correctCount: correctVal,
      wrongCount: wrongVal,
      unansweredCount: computedSkipped,
      score: computedScore,
    });
  }

  return results;
}

export default function CourseExamManagerModal({
  course,
  initialMode = 'LIVE',
  initialOfflineExamId = null,
  onExamsChanged,
  onClose,
}: CourseExamManagerModalProps) {
  const { adminToken } = useAuth();

  const [exams, setExams] = useState<AdminExamItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingMeritId, setExportingMeritId] = useState<string | null>(null);

  // Form state
  const defaults = defaultStartEndInputs();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [mode, setMode] = useState<'LIVE' | 'PRACTICE' | 'OFFLINE'>(initialMode);
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [negativeMarkPerWrong, setNegativeMarkPerWrong] = useState(0.25);
  const [offlineTotalQuestions, setOfflineTotalQuestions] = useState(50);
  const [offlineTotalMarks, setOfflineTotalMarks] = useState(50);
  const [offlineAnswerKeyInput, setOfflineAnswerKeyInput] = useState('');
  const [startAtInput, setStartAtInput] = useState(defaults.start);
  const [endAtInput, setEndAtInput] = useState(defaults.end);
  const [resultPublishAtInput, setResultPublishAtInput] = useState(defaults.publish);
  const [publishTimeTouched, setPublishTimeTouched] = useState(false);

  const [questions, setQuestions] = useState<ExamQuestionDraft[]>([createEmptyQuestion()]);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);
  const [editorPage, setEditorPage] = useState(0);

  // Import Panel mode: Text/CSV Bulk Import
  const [importTab, setImportTab] = useState<'TEXT_BULK' | null>(null);
  const [bulkText, setBulkText] = useState('');
  const [quickKeyInput, setQuickKeyInput] = useState('');

  // Offline Result Entry Modal state (Zero Time Field)
  const [offlineExamTarget, setOfflineExamTarget] = useState<AdminExamItem | null>(null);
  const [offlineRows, setOfflineRows] = useState<
    Array<{
      userId: string;
      userName: string;
      studentId?: string;
      avatarUrl?: string;
      correctCount: number;
      wrongCount: number;
      unansweredCount: number;
      score: number;
    }>
  >([]);
  const [loadingOfflineRows, setLoadingOfflineRows] = useState(false);
  const [savingOfflineResults, setSavingOfflineResults] = useState(false);
  const [manualOfflineName, setManualOfflineName] = useState('');
  const [manualOfflineRoll, setManualOfflineRoll] = useState('');
  const [showOfflineCsvImport, setShowOfflineCsvImport] = useState(false);
  const [offlineCsvText, setOfflineCsvText] = useState('');
  const [offlineModalAnswerKey, setOfflineModalAnswerKey] = useState('');
  const [sendingSmsExamId, setSendingSmsExamId] = useState<string | null>(null);
  const [autoOpenedOfflineRef, setAutoOpenedOfflineRef] = useState<string | null>(null);

  const authHeaders = useCallback(
    (withJson = false): Record<string, string> => {
      const h: Record<string, string> = {};
      if (withJson) h['Content-Type'] = 'application/json';
      if (adminToken) h['Authorization'] = `Bearer ${adminToken}`;
      return h;
    },
    [adminToken]
  );

  const EDITOR_PAGE_SIZE = 20;
  const totalEditorPages = Math.max(1, Math.ceil(questions.length / EDITOR_PAGE_SIZE));
  const safeEditorPage = Math.min(editorPage, totalEditorPages - 1);
  const visibleEditorQuestions = useMemo(() => {
    const start = safeEditorPage * EDITOR_PAGE_SIZE;
    return questions.slice(start, start + EDITOR_PAGE_SIZE).map((q, offset) => ({
      q,
      qIdx: start + offset,
    }));
  }, [questions, safeEditorPage]);

  const parsedBulkPreview = useMemo(() => parseSmartMcqText(bulkText), [bulkText]);
  const safeActiveIdx = Math.min(activeQuestionIdx, Math.max(0, questions.length - 1));
  const activeQuestion = questions[safeActiveIdx];

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [examsRes, currRes] = await Promise.all([
        fetch(`/api/courses/${encodeURIComponent(course.id)}/admin-exams`, {
          headers: authHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch(`/api/courses/${encodeURIComponent(course.id)}/admin-curriculum`, {
          headers: authHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);
      if (examsRes.ok) {
        const data = await examsRes.json();
        setExams(Array.isArray(data.exams) ? data.exams : []);
      }
      if (currRes.ok) {
        const currData = await currRes.json();
        setSubjects(Array.isArray(currData.subjects) ? currData.subjects : []);
      }
    } catch {
      // ignore
    }
    setLoading(false);
  }, [authHeaders, course.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (
      initialOfflineExamId &&
      !loading &&
      exams.length > 0 &&
      autoOpenedOfflineRef !== initialOfflineExamId
    ) {
      const target = exams.find(
        (ex) => ex.id === initialOfflineExamId && ex.mode === 'OFFLINE'
      );
      if (target) {
        setAutoOpenedOfflineRef(initialOfflineExamId);
        void openOfflineResultsEditor(target);
      }
    }
  }, [initialOfflineExamId, loading, exams, autoOpenedOfflineRef]);

  const resetForm = () => {
    const nextTimes = defaultStartEndInputs();
    setEditingId(null);
    setTitle('');
    setDescription('');
    setInstructions('');
    setSubjectId('');
    setMode('LIVE');
    setDurationMinutes(20);
    setNegativeMarkPerWrong(0.25);
    setOfflineTotalQuestions(50);
    setOfflineTotalMarks(50);
    setOfflineAnswerKeyInput('');
    setStartAtInput(nextTimes.start);
    setEndAtInput(nextTimes.end);
    setResultPublishAtInput(nextTimes.publish);
    setPublishTimeTouched(false);
    setQuestions([createEmptyQuestion()]);
    setActiveQuestionIdx(0);
    setEditorPage(0);
    setBulkText('');
    setQuickKeyInput('');
    setError(null);
  };

  const handleEditExam = (exam: AdminExamItem) => {
    const defs = defaultStartEndInputs();
    const endStr = toLocalDateTimeInput(exam.endAt) || defs.end;
    const pubStr = toLocalDateTimeInput(exam.resultPublishAt || exam.endAt) || endStr;

    setEditingId(exam.id);
    setTitle(exam.title);
    setDescription(exam.description || '');
    setInstructions(exam.instructions || '');
    setSubjectId(exam.subjectId || '');
    setMode(exam.mode);
    setDurationMinutes(exam.durationMinutes);
    setNegativeMarkPerWrong(exam.negativeMarkPerWrong || 0);
    setOfflineTotalQuestions(exam.offlineTotalQuestions || exam.questions.length || 50);
    setOfflineTotalMarks(exam.offlineTotalMarks || exam.totalMarks || 50);
    setOfflineAnswerKeyInput(exam.offlineAnswerKey || '');
    setStartAtInput(toLocalDateTimeInput(exam.startAt) || defs.start);
    setEndAtInput(endStr);
    setResultPublishAtInput(pubStr);
    setPublishTimeTouched(true);
    setQuestions(
      exam.questions.length > 0
        ? exam.questions.map((q) => ({
            ...q,
            options: [...q.options, '', '', '', ''].slice(0, 4),
          }))
        : [createEmptyQuestion()]
    );
    setActiveQuestionIdx(0);
    setEditorPage(0);
    setImportTab(null);
    setError(null);
  };

  const handleEndTimeChange = (val: string) => {
    setEndAtInput(val);
    if (!publishTimeTouched) {
      setResultPublishAtInput(val);
    }
  };

  const handleImportBulkQuestions = () => {
    if (parsedBulkPreview.length === 0) {
      setError(
        'কোনো valid MCQ শনাক্ত করা যায়নি। "Insert Sample" বাটনে ক্লিক করে ফরম্যাট দেখুন।'
      );
      return;
    }

    setQuestions((prev) => {
      const nonEmpty = prev.filter((q) => q.questionText.trim());
      const next = [...nonEmpty, ...parsedBulkPreview];
      setActiveQuestionIdx(nonEmpty.length);
      setEditorPage(Math.max(0, Math.ceil(next.length / EDITOR_PAGE_SIZE) - 1));
      return next;
    });
    setBulkText('');
    setImportTab(null);
    setError(null);
    setBanner(`${parsedBulkPreview.length} টি MCQ একসাথে পরীক্ষায় যুক্ত হয়েছে!`);
    setTimeout(() => setBanner(null), 3500);
  };

  const handleBulkFileUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setBulkText(text);
      setError(null);
    } catch {
      setError('ফাইলটি পড়া যায়নি। অনুগ্রহ করে .txt বা .csv ফাইল আপলোড করুন।');
    }
  };

  // Batch quick answer key setter (supports "1:B 2:C 3:A" or "BACD...")
  const handleApplyBatchAnswerKeys = () => {
    const raw = quickKeyInput.trim();
    if (!raw) return;

    const indexedMatches = [...raw.matchAll(/(\d+)\s*[:=\-.\s]\s*([A-Da-dকখগঘ1-4১-৪])/g)];
    if (indexedMatches.length > 0) {
      setQuestions((prev) => {
        const next = [...prev];
        for (const m of indexedMatches) {
          const qNum = parseInt(m[1], 10);
          const ansIdx = answerTokenToIndex(m[2]);
          if (qNum >= 1 && qNum <= next.length && ansIdx >= 0) {
            next[qNum - 1] = { ...next[qNum - 1], correctIndex: ansIdx };
          }
        }
        return next;
      });
      setBanner(`${indexedMatches.length} টি প্রশ্নের সঠিক উত্তর সেট হয়েছে!`);
      setTimeout(() => setBanner(null), 3000);
      setQuickKeyInput('');
      return;
    }

    // Compact sequence e.g. "ABCDAB..."
    const tokens = raw.replace(/[\s,;]+/g, '').split('');
    let applied = 0;
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx >= tokens.length) return q;
        const mapped = answerTokenToIndex(tokens[idx]);
        if (mapped >= 0) {
          applied += 1;
          return { ...q, correctIndex: mapped };
        }
        return q;
      })
    );
    if (applied > 0) {
      setBanner(`${applied} টি প্রশ্নের Answer Key সেট হয়েছে!`);
      setTimeout(() => setBanner(null), 3000);
      setQuickKeyInput('');
    }
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('পরীক্ষার শিরোনাম লিখুন।');
      return;
    }

    const validQuestions = questions
      .map((q) => ({
        ...q,
        questionText: q.questionText.trim(),
        options: q.options.map((o) => o.trim()).filter(Boolean),
      }))
      .filter((q) => q.questionText && q.options.length >= 2);

    if (mode !== 'OFFLINE' && validQuestions.length === 0) {
      setError('অন্তত ১টি প্রশ্ন এবং কমপক্ষে ২টি অপশন পূরণ করুন।');
      return;
    }

    if (mode === 'OFFLINE') {
      if ((Number(offlineTotalQuestions) || 0) <= 0 || (Number(offlineTotalMarks) || 0) <= 0) {
        setError('অফলাইন পরীক্ষার মোট প্রশ্ন সংখ্যা ও পূর্ণমান ১ বা তার বেশি হতে হবে।');
        return;
      }
    }

    if (mode === 'LIVE') {
      if (!startAtInput || !endAtInput) {
        setError('লাইভ পরীক্ষার শুরু ও শেষ হওয়ার সময় নির্বাচন করুন।');
        return;
      }
      if (new Date(endAtInput).getTime() <= new Date(startAtInput).getTime()) {
        setError('শেষ হওয়ার সময় অবশ্যই শুরু হওয়ার সময়ের পর হতে হবে।');
        return;
      }
      const pubTime = resultPublishAtInput || endAtInput;
      if (new Date(pubTime).getTime() < new Date(endAtInput).getTime()) {
        setError('ফলাফল প্রকাশের সময় অবশ্যই পরীক্ষা শেষ হওয়ার সময়ের সমান বা তার পর হতে হবে।');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(course.id)}/exams`, {
        method: 'POST',
        headers: authHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          id: editingId,
          subjectId: subjectId || undefined,
          title: title.trim(),
          description: description.trim() || undefined,
          instructions: instructions.trim() || undefined,
          mode,
          durationMinutes: Number(durationMinutes) || 20,
          negativeMarkPerWrong: Number(negativeMarkPerWrong) || 0,
          offlineTotalQuestions:
            mode === 'OFFLINE' ? Number(offlineTotalQuestions) || 50 : undefined,
          offlineTotalMarks:
            mode === 'OFFLINE' ? Number(offlineTotalMarks) || 50 : undefined,
          offlineAnswerKey:
            mode === 'OFFLINE' ? offlineAnswerKeyInput.toUpperCase().replace(/[^A-F]/g, '') : undefined,
          startAt: mode === 'LIVE' ? new Date(startAtInput).toISOString() : null,
          endAt: mode === 'LIVE' ? new Date(endAtInput).toISOString() : null,
          resultPublishAt:
            mode === 'LIVE'
              ? new Date(resultPublishAtInput || endAtInput).toISOString()
              : null,
          questions: mode === 'OFFLINE' ? [] : validQuestions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'পরীক্ষা সেভ করতে সমস্যা হয়েছে।');
        setSaving(false);
        return;
      }
      setBanner(editingId ? 'পরীক্ষা আপডেট হয়েছে!' : 'নতুন পরীক্ষা যোগ করা হয়েছে!');
      setTimeout(() => setBanner(null), 3500);
      resetForm();
      await loadData();
      onExamsChanged?.();
    } catch {
      setError('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExam = async (examId: string) => {
    setConfirmDeleteId(null);
    await fetch(
      `/api/courses/${encodeURIComponent(course.id)}/exams/${encodeURIComponent(examId)}`,
      {
        method: 'DELETE',
        headers: authHeaders(false),
        credentials: 'same-origin',
      }
    );
    if (editingId === examId) resetForm();
    await loadData();
    onExamsChanged?.();
  };

  const openOfflineResultsEditor = async (examItem: AdminExamItem) => {
    setOfflineExamTarget(examItem);
    setOfflineModalAnswerKey(examItem.offlineAnswerKey || '');
    setLoadingOfflineRows(true);
    setError(null);
    try {
      const [enrRes, meritRes] = await Promise.all([
        fetch(
          `/api/courses/${encodeURIComponent(course.id)}/admin-enrolled-students`,
          {
            headers: authHeaders(false),
            credentials: 'same-origin',
            cache: 'no-store',
          }
        ),
        fetch(
          `/api/courses/${encodeURIComponent(course.id)}/admin-exams/${encodeURIComponent(
            examItem.id
          )}/merit`,
          {
            headers: authHeaders(false),
            credentials: 'same-origin',
            cache: 'no-store',
          }
        ),
      ]);

      const enrData = enrRes.ok ? await enrRes.json() : { students: [] };
      const meritData = meritRes.ok ? await meritRes.json() : { meritList: [] };

      const existingMap = new Map<string, any>();
      const meritList = Array.isArray(meritData.meritList) ? meritData.meritList : [];
      for (const m of meritList) {
        if (m.userId) existingMap.set(m.userId, m);
      }

      const enrolledList = Array.isArray(enrData.students) ? enrData.students : [];
      const seenUserIds = new Set<string>();
      const defaultTotalQ =
        examItem.offlineTotalQuestions || examItem.questions.length || examItem.totalMarks || 0;

      const mergedRows: Array<{
        userId: string;
        userName: string;
        studentId?: string;
        avatarUrl?: string;
        correctCount: number;
        wrongCount: number;
        unansweredCount: number;
        score: number;
      }> = [];

      for (const st of enrolledList) {
        seenUserIds.add(st.userId);
        const exSub = existingMap.get(st.userId);
        mergedRows.push({
          userId: st.userId,
          userName: exSub?.userName || st.userName || 'Student',
          studentId: exSub?.studentId || st.studentId || '',
          avatarUrl: st.avatarUrl,
          correctCount: exSub ? Number(exSub.correctCount || 0) : 0,
          wrongCount: exSub ? Number(exSub.wrongCount || 0) : 0,
          unansweredCount: exSub
            ? Number(exSub.unansweredCount || 0)
            : defaultTotalQ,
          score: exSub ? Number(exSub.score || 0) : 0,
        });
      }

      for (const m of meritList) {
        if (m.userId && !seenUserIds.has(m.userId)) {
          mergedRows.push({
            userId: m.userId,
            userName: m.userName || 'Student',
            studentId: m.studentId || '',
            avatarUrl: m.avatarUrl,
            correctCount: Number(m.correctCount || 0),
            wrongCount: Number(m.wrongCount || 0),
            unansweredCount: Number(m.unansweredCount || 0),
            score: Number(m.score || 0),
          });
        }
      }

      setOfflineRows(mergedRows);
    } catch {
      setError('শিক্ষার্থীদের তালিকা লোড করা যায়নি।');
    } finally {
      setLoadingOfflineRows(false);
    }
  };

  const handleOfflineRowFieldChange = (
    index: number,
    field: 'correctCount' | 'wrongCount' | 'unansweredCount' | 'score',
    rawVal: number
  ) => {
    if (!offlineExamTarget) return;
    const totalQ =
      offlineExamTarget.offlineTotalQuestions ||
      offlineExamTarget.questions.length ||
      Math.max(1, Math.round(offlineExamTarget.totalMarks));
    const markPerQ =
      totalQ > 0 ? offlineExamTarget.totalMarks / totalQ : 1;
    const negMark = offlineExamTarget.negativeMarkPerWrong || 0;
    const cleanVal = Math.max(0, Number(rawVal) || 0);

    setOfflineRows((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next = { ...row, [field]: cleanVal };
        if (field === 'correctCount' || field === 'wrongCount') {
          next.unansweredCount = Math.max(
            0,
            totalQ - next.correctCount - next.wrongCount
          );
          next.score = Number(
            (next.correctCount * markPerQ - next.wrongCount * negMark).toFixed(2)
          );
        }
        return next;
      })
    );
  };

  const handleDownloadOfflineCsvTemplate = () => {
    if (!offlineExamTarget) return;
    const header = 'Roll,Student Name,Correct,Wrong,Skipped,Score';
    const dataRows =
      offlineRows.length > 0
        ? offlineRows.map((r) => {
            const safeRoll = String(r.studentId || '').replace(/"/g, '""');
            const safeName = String(r.userName || '').replace(/"/g, '""');
            return `"${safeRoll}","${safeName}",${r.correctCount},${r.wrongCount},${r.unansweredCount},${r.score}`;
          })
        : ['"UOP-00001","Example Student",42,5,3,40.75'];
    const csvContent = '\uFEFF' + [header, ...dataRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Offline_Results_Template_${offlineExamTarget.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const applyOfflineImportText = (rawText: string) => {
    if (!offlineExamTarget) return;
    const totalQ =
      offlineExamTarget.offlineTotalQuestions ||
      offlineExamTarget.questions.length ||
      Math.max(1, Math.round(offlineExamTarget.totalMarks));
    const markPerQ = totalQ > 0 ? offlineExamTarget.totalMarks / totalQ : 1;
    const negMark = offlineExamTarget.negativeMarkPerWrong || 0;
    const parsed = parseOfflineResultImportText(rawText, totalQ, markPerQ, negMark);
    if (parsed.length === 0) {
      setError('কোনো সঠিক রেজাল্ট সারি পাওয়া যায়নি। ফরম্যাট: Roll, Name, Correct, Wrong, Skipped');
      return;
    }

    setOfflineRows((prev) => {
      const next = [...prev];
      for (const item of parsed) {
        const cleanRoll = item.studentId.trim().toUpperCase();
        const cleanName = item.userName.trim().toLowerCase();
        const matchIdx = next.findIndex((r) => {
          if (cleanRoll && r.studentId && r.studentId.trim().toUpperCase() === cleanRoll) {
            return true;
          }
          if (cleanName && r.userName.trim().toLowerCase() === cleanName) {
            return true;
          }
          return false;
        });

        if (matchIdx >= 0) {
          next[matchIdx] = {
            ...next[matchIdx],
            studentId: next[matchIdx].studentId || item.studentId,
            correctCount: item.correctCount,
            wrongCount: item.wrongCount,
            unansweredCount: item.unansweredCount,
            score: item.score,
          };
        } else {
          next.push({
            userId: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            userName: item.userName,
            studentId: item.studentId,
            correctCount: item.correctCount,
            wrongCount: item.wrongCount,
            unansweredCount: item.unansweredCount,
            score: item.score,
          });
        }
      }
      return next;
    });

    setOfflineCsvText('');
    setShowOfflineCsvImport(false);
    setError(null);
    setBanner(`${parsed.length} জন শিক্ষার্থীর অফলাইন পারফরম্যান্স ইমপোর্ট করা হয়েছে! সেভ করতে নিচের "রেজাল্ট ও মেরিট পাবলিশ করুন" বাটনে ক্লিক করুন।`);
    setTimeout(() => setBanner(null), 4500);
  };

  const handleSaveOfflineResults = async (andDownloadPdf = false) => {
    if (!offlineExamTarget) return;
    setSavingOfflineResults(true);
    setError(null);
    const targetSnapshot = offlineExamTarget;
    try {
      const payloadEntries = offlineRows.filter((r) => r.userName.trim() || r.studentId?.trim());
      const res = await fetch(
        `/api/courses/${encodeURIComponent(course.id)}/admin-exams/${encodeURIComponent(
          targetSnapshot.id
        )}/offline-results`,
        {
          method: 'POST',
          headers: authHeaders(true),
          credentials: 'same-origin',
          body: JSON.stringify({
            entries: payloadEntries,
            offlineAnswerKey: offlineModalAnswerKey.toUpperCase().replace(/[^A-F]/g, ''),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'অফলাইন রেজাল্ট সেভ করতে সমস্যা হয়েছে।');
        return;
      }
      const savedTotal = data.savedCount || data.publishedCount || payloadEntries.length;
      const smsSent = Number(data.smsStats?.sentSmsCount || 0);
      setBanner(
        `"${targetSnapshot.title}" এর অফলাইন রেজাল্ট ও মেরিট লিস্ট (${savedTotal} জন) প্রকাশিত হয়েছে!${
          smsSent > 0 ? ` (${smsSent}টি নম্বরে রেজাল্ট ও উত্তর SMS পাঠানো হয়েছে)` : ''
        }`
      );
      setTimeout(() => setBanner(null), 5000);
      await loadData();
      onExamsChanged?.();
      if (andDownloadPdf) {
        await handleDownloadAdminMeritPdf(targetSnapshot);
      } else {
        setOfflineExamTarget(null);
      }
    } catch {
      setError('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setSavingOfflineResults(false);
    }
  };

  const handleSendResultSms = async (examItem: AdminExamItem) => {
    setSendingSmsExamId(examItem.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(course.id)}/admin-exams/${encodeURIComponent(
          examItem.id
        )}/send-result-sms`,
        {
          method: 'POST',
          headers: authHeaders(true),
          credentials: 'same-origin',
          body: JSON.stringify({ forceResend: true }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'রেজাল্ট SMS পাঠানো যায়নি।');
        return;
      }
      setBanner(
        `"${examItem.title}" এর রেজাল্ট + উত্তর (${data.sentSmsCount || 0}টি শিক্ষার্থী ও অভিভাবক নম্বরে) SMS পাঠানো হয়েছে!`
      );
      setTimeout(() => setBanner(null), 5000);
      await loadData();
    } catch {
      setError('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setSendingSmsExamId(null);
    }
  };

  const handleDownloadAdminMeritPdf = async (examItem: AdminExamItem) => {
    setExportingMeritId(examItem.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(course.id)}/admin-exams/${encodeURIComponent(
          examItem.id
        )}/merit`,
        {
          headers: authHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'মেরিট তালিকা লোড করা যায়নি।');
        setExportingMeritId(null);
        return;
      }

      const meritList = Array.isArray(data.meritList) ? data.meritList : [];
      if (meritList.length === 0) {
        setError('এই পরীক্ষায় এখনো কোনো শিক্ষার্থী অংশগ্রহণ করেনি।');
        setExportingMeritId(null);
        return;
      }

      const isOffline = examItem.mode === 'OFFLINE';
      const totalQCount =
        examItem.offlineTotalQuestions ?? examItem.questions.length;
      const gridCols = isOffline
        ? '52px 1.8fr 95px 115px 75px'
        : '52px 1.6fr 90px 85px 70px 70px';

      const headerHtml = `
        <div style="border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
            <div>
              <div style="font-size:11px;font-weight:800;letter-spacing:0.12em;color:#e11d48;text-transform:uppercase;">Unknown Of Physics &middot; Official ${
                isOffline ? 'Offline Exam ' : ''
              }Merit Sheet</div>
              <h1 style="font-size:20px;font-weight:900;color:#0f172a;margin:4px 0;">${escapePdfHtml(
                examItem.title
              )}</h1>
              <div style="font-size:12px;color:#475569;font-weight:600;">কোর্স: ${escapePdfHtml(
                course.title
              )} &middot; মোট প্রশ্ন: ${totalQCount}টি &middot; পূর্ণমান: ${
        examItem.totalMarks
      }</div>
            </div>
            <div style="text-align:right;font-size:11px;color:#475569;font-weight:700;">
              <div>মোট পরীক্ষার্থী: ${meritList.length} জন</div>
              <div>প্রকাশ: ${escapePdfHtml(
                new Date().toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' })
              )}</div>
            </div>
          </div>
          <div style="margin-top:10px;padding:7px 10px;background:#f1f5f9;border-radius:6px;display:grid;grid-template-columns:${gridCols};gap:8px;font-size:10.5px;font-weight:800;color:#334155;">
            <span>র‍্যাংক</span>
            <span>শিক্ষার্থীর নাম ও রোল</span>
            <span>প্রাপ্ত নম্বর</span>
            <span>সঠিক / ভুল / স্কিপড</span>
            <span>নির্ভুলতা</span>
            ${isOffline ? '' : '<span>সময়</span>'}
          </div>
        </div>
      `;

      const blockHtmlList = meritList.map((row: any, i: number) => {
        const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
        const badgeColor =
          row.rank === 1
            ? '#f59e0b'
            : row.rank === 2
            ? '#64748b'
            : row.rank === 3
            ? '#b45309'
            : '#0f172a';
        return `
          <div style="display:grid;grid-template-columns:${gridCols};gap:8px;align-items:center;padding:8px 10px;background:${bg};border:1px solid #e2e8f0;border-radius:6px;font-size:11px;color:#0f172a;">
            <span style="font-weight:900;color:${badgeColor};">#${row.rank}</span>
            <div>
              <div style="font-weight:800;">${escapePdfHtml(row.userName)}</div>
              ${
                row.studentId
                  ? `<div style="font-size:10px;color:#64748b;">Roll: ${escapePdfHtml(
                      row.studentId
                    )}</div>`
                  : ''
              }
            </div>
            <span style="font-weight:900;color:#1d4ed8;">${row.score} / ${row.totalMarks}</span>
            <span style="font-weight:700;font-size:10.5px;"><span style="color:#059669;">${
              row.correctCount
            }</span> / <span style="color:#dc2626;">${
          row.wrongCount
        }</span> / <span style="color:#64748b;">${row.unansweredCount}</span></span>
            <span style="font-weight:700;">${row.accuracyPct}%</span>
            ${
              isOffline
                ? ''
                : `<span style="font-weight:700;color:#334155;">${escapePdfHtml(
                    formatSecLabel(row.timeTakenSeconds)
                  )}</span>`
            }
          </div>
        `;
      });

      await exportStructuredBlocksToA4Pdf({
        fileName: `Merit_List_${examItem.title}`,
        headerHtml,
        blockHtmlList,
        footerNote: isOffline
          ? `Sorted by Highest Marks -> Highest Correct · ${course.title}`
          : `Sorted by Highest Marks -> Highest Correct -> Shortest Time · ${course.title}`,
      });
    } catch {
      setError('মেরিট PDF তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setExportingMeritId(null);
    }
  };

  const subjectMap = new Map(subjects.map((s) => [s.id, s.title]));

  return (
    <div className="fixed inset-0 z-[155] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-[1380px] bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden my-4 flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="bg-slate-900 dark:bg-slate-950 text-white px-6 sm:px-8 py-4 flex items-center justify-between gap-4 border-b border-slate-800 shrink-0">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-blue-400">
              AI OCR + Answer Matrix &amp; Scheduled Merit Manager
            </p>
            <h2 className="text-lg sm:text-xl font-extrabold mt-0.5">
              {course.title} — পরীক্ষা ও প্রশ্নপত্র ব্যবস্থাপনা
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {banner && (
          <div className="bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 px-8 py-2.5 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {banner}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left 8 Cols: Exam Settings + Question & Side-by-Side Answer Key Builder */}
          <form
            onSubmit={handleSaveExam}
            className="xl:col-span-8 space-y-5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-700"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editingId ? 'পরীক্ষা এডিট করুন' : 'নতুন পরীক্ষা তৈরি করুন'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  + নতুন তৈরি করুন
                </button>
              )}
            </div>

            {/* Mode Switch */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-xl">
              <button
                type="button"
                onClick={() => setMode('LIVE')}
                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'LIVE'
                    ? 'bg-red-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Radio className="w-4 h-4 shrink-0" />
                <span>Live Exam</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('PRACTICE')}
                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'PRACTICE'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Award className="w-4 h-4 shrink-0" />
                <span>Practice Exam</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('OFFLINE')}
                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'OFFLINE'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
                <span>Offline Exam (Result)</span>
              </button>
            </div>

            {/* Metadata & Schedule Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="sm:col-span-2 lg:col-span-2">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  পরীক্ষার শিরোনাম (Title) *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="যেমন: ভেক্টর অধ্যায় — সাপ্তাহিক লাইভ টেস্ট ০১"
                  className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none focus:border-blue-600"
                />
              </div>

              {subjects.length > 0 && (
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    বিষয় (Subject)
                  </label>
                  <select
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none"
                  >
                    <option value="">সকল বিষয়</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={subjects.length > 0 ? '' : 'sm:col-span-2 lg:col-span-1'}>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  সংক্ষিপ্ত ট্যাগ (Optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="যেমন: অধ্যায় ০১–০৩"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-medium outline-none"
                />
              </div>

              {mode !== 'OFFLINE' && (
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    সময় (মিনিট)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={360}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold outline-none tabular-nums"
                  />
                </div>
              )}

              {mode === 'OFFLINE' && (
                <>
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      মোট প্রশ্ন সংখ্যা *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={offlineTotalQuestions}
                      onChange={(e) => setOfflineTotalQuestions(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      পূর্ণমান (Total Marks) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      step={0.5}
                      value={offlineTotalMarks}
                      onChange={(e) => setOfflineTotalMarks(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold outline-none tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="text-xs font-bold text-emerald-700 dark:text-emerald-300 block mb-1">
                      অটো রেজাল্ট SMS Answer Key (যেমন: DBACB...) — ফলাফলের সাথে উত্তর SMS যাবে
                    </label>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <input
                        type="text"
                        value={offlineAnswerKeyInput}
                        onChange={(e) =>
                          setOfflineAnswerKeyInput(
                            e.target.value.toUpperCase().replace(/[^A-F]/g, '')
                          )
                        }
                        placeholder="যেমন: DBACBADBCA..."
                        className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white rounded-xl text-xs font-mono font-bold tracking-widest outline-none"
                      />
                      {offlineAnswerKeyInput && (
                        <span className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          SMS Preview: {formatAnswerKeyPreview(offlineAnswerKeyInput)}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  নেগেটিভ মার্ক (প্রতি ভুলে)
                </label>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={5}
                  value={negativeMarkPerWrong}
                  onChange={(e) => setNegativeMarkPerWrong(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold outline-none tabular-nums"
                />
              </div>

              {mode === 'LIVE' && (
                <>
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      শুরুর সময় (Start Time) *
                    </label>
                    <input
                      type="datetime-local"
                      value={startAtInput}
                      onChange={(e) => setStartAtInput(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      শেষ সময় (End Time) *
                    </label>
                    <input
                      type="datetime-local"
                      value={endAtInput}
                      onChange={(e) => handleEndTimeChange(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-rose-600 dark:text-rose-400 block mb-1">
                      ফলাফল ও মেরিট প্রকাশের সময় *
                    </label>
                    <input
                      type="datetime-local"
                      value={resultPublishAtInput}
                      onChange={(e) => {
                        setPublishTimeTouched(true);
                        setResultPublishAtInput(e.target.value);
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none tabular-nums"
                    />
                  </div>
                </>
              )}

              {mode !== 'OFFLINE' && (
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    শিক্ষার্থীদের জন্য নির্দেশনাবলী (Pre-Start Exam Instructions — লাইভ শুরুর আগে দেখাবে)
                  </label>
                  <textarea
                    rows={3}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="যেমন: প্রতিটি প্রশ্নের মান ১ নম্বর এবং প্রতিটি ভুল উত্তরের জন্য ০.২৫ কাটা যাবে। সময় শেষ হওয়ার আগেই উত্তরপত্র সাবমিট করুন।"
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-medium outline-none focus:border-blue-600"
                  />
                </div>
              )}
            </div>

            {mode === 'OFFLINE' ? (
              <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <p className="font-extrabold">
                  অফলাইন পরীক্ষার রেজাল্ট ও মেরিট সিস্টেম
                </p>
                <p className="leading-relaxed opacity-90">
                  অফলাইন পরীক্ষা সেভ করার পর ডানপাশের তালিকায় &ldquo;অফলাইন রেজাল্ট এন্ট্রি / পাবলিশ&rdquo; বাটনে ক্লিক করে প্রতিটি শিক্ষার্থীর সঠিক, ভুল, স্কিপড এবং প্রাপ্ত নম্বর বসিয়ে সরাসরি পাবলিশ করতে পারবেন (সময় অপশন ছাড়াই অটো মেরিট লিস্ট তৈরি হবে)।
                </p>
              </div>
            ) : (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                  প্রশ্নপত্র ({questions.filter((q) => q.questionText.trim()).length} / {questions.length} টি MCQ)
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportTab((v) => (v === 'TEXT_BULK' ? null : 'TEXT_BULK'))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                      importTab === 'TEXT_BULK'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                    }`}
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    Bulk Text / CSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setQuestions((prev) => {
                        const next = [...prev, createEmptyQuestion()];
                        setActiveQuestionIdx(next.length - 1);
                        setEditorPage(Math.max(0, Math.ceil(next.length / EDITOR_PAGE_SIZE) - 1));
                        return next;
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    প্রশ্ন যোগ
                  </button>
                </div>
              </div>

              {/* Text / CSV Bulk Importer Box */}
              {importTab === 'TEXT_BULK' && (
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border-2 border-indigo-200 dark:border-indigo-800/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      একসাথে ১০-২০০+ প্রশ্ন পেস্ট বা TXT/CSV আপলোড করুন
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkText(SAMPLE_COACHING_BULK)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold"
                      >
                        Insert Sample
                      </button>
                      <label className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-bold cursor-pointer flex items-center gap-1">
                        <Upload className="w-3 h-3" />
                        Upload .txt / .csv
                        <input
                          type="file"
                          accept=".txt,.csv,text/plain,text/csv"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            handleBulkFileUpload(f);
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <textarea
                    rows={6}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={`1. প্রশ্ন লিখুন?\nA) অপশন ১\nB) অপশন ২\nC) অপশন ৩\nD) অপশন ৪\nAnswer: B\nExplanation: ব্যাখ্যা (ঐচ্ছিক)`}
                    className="w-full p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl text-xs font-mono outline-none focus:border-indigo-500"
                  />

                  {bulkText.trim().length > 0 && (
                    <div className="flex items-center justify-between text-xs font-bold px-2">
                      <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                        <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-500" />
                        সনাক্তকৃত প্রশ্ন:
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {parsedBulkPreview.length} টি
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleImportBulkQuestions}
                      disabled={parsedBulkPreview.length === 0}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {parsedBulkPreview.length} টি প্রশ্ন যুক্ত করুন
                    </button>
                    {bulkText && (
                      <button
                        type="button"
                        onClick={() => setBulkText('')}
                        className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                      >
                        Clear Text
                      </button>
                    )}
                  </div>
                </div>
              )}

              {totalEditorPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                    পেজ {safeEditorPage + 1} / {totalEditorPages}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {Array.from({ length: totalEditorPages }, (_, pageIdx) => (
                      <button
                        key={pageIdx}
                        type="button"
                        onClick={() => setEditorPage(pageIdx)}
                        className={`px-2 py-1 rounded-md text-[11px] font-extrabold tabular-nums transition-colors ${
                          safeEditorPage === pageIdx
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {pageIdx * EDITOR_PAGE_SIZE + 1}-{Math.min((pageIdx + 1) * EDITOR_PAGE_SIZE, questions.length)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Split Workspace: Questions List (Left) + Dedicated Answer Key & Explanation Matrix (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left 7 Cols: Question Cards */}
                <div className="lg:col-span-7 space-y-3 max-h-[430px] overflow-y-auto pr-1">
                  {visibleEditorQuestions.map(({ q, qIdx }) => {
                    const isActive = qIdx === safeActiveIdx;
                    return (
                      <div
                        key={q.id}
                        onClick={() => setActiveQuestionIdx(qIdx)}
                        className={`p-4 rounded-xl bg-white dark:bg-slate-900 border transition-colors space-y-2.5 ${
                          isActive
                            ? 'border-blue-500 ring-1 ring-blue-500/20'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                            প্রশ্ন #{qIdx + 1}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              Ans: {String.fromCharCode(65 + (q.correctIndex || 0))}
                            </span>
                            <label className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                              মার্কস:
                              <input
                                type="number"
                                min={0.5}
                                step={0.5}
                                value={q.marks}
                                onChange={(e) => {
                                  const val = Number(e.target.value) || 1;
                                  setQuestions((prev) =>
                                    prev.map((item, i) =>
                                      i === qIdx ? { ...item, marks: val } : item
                                    )
                                  );
                                }}
                                className="w-12 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold tabular-nums"
                              />
                            </label>
                            {questions.length > 1 && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setQuestions((prev) => prev.filter((_, i) => i !== qIdx));
                                }}
                                className="p-1 text-slate-400 hover:text-red-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <input
                          type="text"
                          value={q.questionText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setQuestions((prev) =>
                              prev.map((item, i) =>
                                i === qIdx ? { ...item, questionText: val } : item
                              )
                            );
                          }}
                          placeholder="প্রশ্নটি লিখুন..."
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-xs font-semibold outline-none"
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {[0, 1, 2, 3].map((optIdx) => (
                            <div key={optIdx} className="flex items-center gap-1.5">
                              <span className="text-[11px] font-extrabold text-slate-500 w-4 text-center">
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <input
                                type="text"
                                value={q.options[optIdx] || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQuestions((prev) =>
                                    prev.map((item, i) => {
                                      if (i !== qIdx) return item;
                                      const nextOpts = [...item.options];
                                      nextOpts[optIdx] = val;
                                      return { ...item, options: nextOpts };
                                    })
                                  );
                                }}
                                placeholder={`অপশন ${String.fromCharCode(65 + optIdx)}`}
                                className={`w-full px-2.5 py-1.5 rounded-lg text-xs border outline-none ${
                                  q.correctIndex === optIdx
                                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white font-semibold'
                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
                                }`}
                              />
                            </div>
                          ))}
                        </div>

                        <textarea
                          rows={2}
                          value={q.explanation || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setQuestions((prev) =>
                              prev.map((item, i) =>
                                i === qIdx ? { ...item, explanation: val } : item
                              )
                            );
                          }}
                          placeholder="ব্যাখ্যা / সমাধান লিখুন (রেজাল্ট প্রকাশের পর শিক্ষার্থী দেখতে পাবে)"
                          className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-[11px] outline-none"
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Right 5 Cols: Dedicated Side-by-Side Answer Key & Quick Explanation Submit Panel */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 lg:sticky lg:top-2">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <h5 className="text-xs font-extrabold text-slate-900 dark:text-white">
                        দ্রুত উত্তর ও ব্যাখ্যা প্যানেল (Answer Key)
                      </h5>
                    </div>
                    <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                      {questions.length}টি MCQ
                    </span>
                  </div>

                  {/* 1-Line Quick Batch Answer Key Importer */}
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={quickKeyInput}
                      onChange={(e) => setQuickKeyInput(e.target.value)}
                      placeholder="যেমন: 1:B 2:C 3:A অথবা ABCD..."
                      className="flex-1 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] text-slate-900 dark:text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleApplyBatchAnswerKeys}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0"
                    >
                      সেট করুন
                    </button>
                  </div>

                  {/* Quick A/B/C/D Selector Grid for Every MCQ */}
                  <div className="max-h-[210px] overflow-y-auto space-y-1.5 pr-1">
                    {questions.map((q, idx) => {
                      const selected = idx === safeActiveIdx;
                      return (
                        <div
                          key={q.id}
                          onClick={() => {
                            setActiveQuestionIdx(idx);
                            setEditorPage(Math.floor(idx / EDITOR_PAGE_SIZE));
                          }}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border cursor-pointer transition-colors ${
                            selected
                              ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-400 dark:border-blue-700'
                              : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 tabular-nums w-9 shrink-0">
                            #{idx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            {[0, 1, 2, 3].map((optIdx) => {
                              const picked = q.correctIndex === optIdx;
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setActiveQuestionIdx(idx);
                                    setQuestions((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, correctIndex: optIdx } : item
                                      )
                                    );
                                  }}
                                  className={`w-7 h-7 rounded-lg text-xs font-extrabold transition-colors ${
                                    picked
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-400'
                                  }`}
                                >
                                  {String.fromCharCode(65 + optIdx)}
                                </button>
                              );
                            })}
                          </div>
                          <span
                            className={`text-[10px] font-bold shrink-0 ${
                              q.explanation?.trim()
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {q.explanation?.trim() ? 'ব্যাখ্যা ✓' : '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Active Question Quick Explanation Box */}
                  {activeQuestion && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                      <p className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                        <span>প্রশ্ন #{safeActiveIdx + 1} — দ্রুত ব্যাখ্যা লিখুন</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          উত্তর: {String.fromCharCode(65 + (activeQuestion.correctIndex || 0))}
                        </span>
                      </p>
                      <textarea
                        rows={3}
                        value={activeQuestion.explanation || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setQuestions((prev) =>
                            prev.map((item, i) =>
                              i === safeActiveIdx ? { ...item, explanation: val } : item
                            )
                          );
                        }}
                        placeholder={`প্রশ্ন #${safeActiveIdx + 1} এর সঠিক উত্তরের ব্যাখ্যা এখানে লিখুন...`}
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs outline-none focus:border-emerald-500"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
            )}

            {error && (
              <div className="flex items-start gap-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-3.5 py-2.5 rounded-xl text-xs font-bold">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {mode === 'OFFLINE'
                ? editingId
                  ? 'অফলাইন পরীক্ষা আপডেট করুন'
                  : 'অফলাইন পরীক্ষা তৈরি করুন'
                : editingId
                ? 'পরীক্ষা ও উত্তরপত্র আপডেট করুন'
                : 'পরীক্ষা ও উত্তরপত্র পাবলিশ করুন'}
            </button>
          </form>

          {/* Right 4 Cols: Published Exams List + Bulk Merit PDF Export + Offline Result Entry */}
          <div className="xl:col-span-4 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              কোর্সের পরীক্ষাসমূহ ({exams.length} টি)
            </h3>

            {loading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
              </div>
            ) : exams.length === 0 ? (
              <div className="p-10 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-center text-sm text-slate-500 dark:text-slate-400">
                এখনো কোনো লাইভ, প্র্যাকটিস বা অফলাইন পরীক্ষা যোগ করা হয়নি।
              </div>
            ) : (
              <div className="space-y-3">
                {exams.map((ex) => {
                  const totalQs = ex.offlineTotalQuestions ?? ex.questions.length;
                  return (
                    <div
                      key={ex.id}
                      className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                ex.mode === 'LIVE'
                                  ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                  : ex.mode === 'OFFLINE'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                              }`}
                            >
                              {ex.mode === 'LIVE'
                                ? 'Live Exam'
                                : ex.mode === 'OFFLINE'
                                ? 'Offline Exam'
                                : 'Practice'}
                            </span>
                            {ex.mode === 'LIVE' && (
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold">
                                {ex.meritPublished
                                  ? 'Result Published'
                                  : ex.windowStatus === 'ENDED'
                                  ? 'Ended • Result Pending'
                                  : ex.windowStatus === 'OPEN'
                                  ? 'Running Now'
                                  : 'Upcoming'}
                              </span>
                            )}
                            {ex.mode === 'OFFLINE' && (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                {ex.submissionCount > 0 ? 'Merit Published' : 'Pending Entry'}
                              </span>
                            )}
                            {ex.subjectId && subjectMap.has(ex.subjectId) && (
                              <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                {subjectMap.get(ex.subjectId)}
                              </span>
                            )}
                          </div>
                          <h4 className="font-bold text-slate-900 dark:text-white text-sm">
                            {ex.title}
                          </h4>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditExam(ex)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-blue-600"
                            title="Edit"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === ex.id ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteExam(ex.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-[11px] font-bold"
                            >
                              মুছুন
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ex.id)}
                              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-red-500"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-semibold tabular-nums">
                        {ex.mode !== 'OFFLINE' && (
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {ex.durationMinutes} মিনিট
                          </span>
                        )}
                        <span>
                          {totalQs} প্রশ্ন ({ex.totalMarks} নম্বর)
                        </span>
                        <span>অংশগ্রহণ: {ex.submissionCount} জন</span>
                      </div>

                      {ex.mode === 'LIVE' && (ex.resultPublishAt || ex.endAt) && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 tabular-nums">
                          <Calendar className="w-3.5 h-3.5" />
                          রেজাল্ট প্রকাশ:{' '}
                          {new Date(ex.resultPublishAt || ex.endAt || '').toLocaleString('bn-BD', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </p>
                      )}

                      {ex.mode === 'OFFLINE' && (
                        <button
                          type="button"
                          onClick={() => openOfflineResultsEditor(ex)}
                          className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          অফলাইন রেজাল্ট এন্ট্রি / পাবলিশ
                        </button>
                      )}

                      {ex.submissionCount > 0 && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={exportingMeritId === ex.id}
                            onClick={() => handleDownloadAdminMeritPdf(ex)}
                            className="w-full py-2 px-3 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-indigo-600 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                          >
                            {exportingMeritId === ex.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            সবার মেরিট লিস্ট PDF ডাউনলোড ({ex.submissionCount} জন)
                          </button>

                          {(ex.mode === 'OFFLINE' || (ex.mode === 'LIVE' && ex.meritPublished)) && (
                            <button
                              type="button"
                              disabled={sendingSmsExamId === ex.id}
                              onClick={() => handleSendResultSms(ex)}
                              className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                            >
                              {sendingSmsExamId === ex.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              রেজাল্ট + উত্তর SMS পাঠান (Student &amp; Parent)
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Offline Exam Results Entry & Merit Publisher Drawer/Modal (NO Time Taken Field) */}
      {offlineExamTarget && (
        <div
          className="fixed inset-0 z-[170] flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm"
          onClick={() => setOfflineExamTarget(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-emerald-700 text-white flex items-center justify-between gap-4 shrink-0">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-100">
                  Offline Exam Result Entry &amp; Merit Publisher
                </p>
                <h3 className="text-base sm:text-lg font-extrabold truncate">
                  {offlineExamTarget.title} · মোট প্রশ্ন:{' '}
                  {offlineExamTarget.offlineTotalQuestions || offlineExamTarget.totalMarks} ·
                  পূর্ণমান: {offlineExamTarget.totalMarks}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOfflineExamTarget(null)}
                className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              {/* Offline Exam Answer Key for Auto Result SMS */}
              <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/80 space-y-2">
                <label className="block text-xs font-extrabold text-blue-800 dark:text-blue-300">
                  রেজাল্ট + Answer Key অটো SMS (শিক্ষার্থী ও অভিভাবকের নম্বরে যাবে)
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="text"
                    value={offlineModalAnswerKey}
                    onChange={(e) =>
                      setOfflineModalAnswerKey(e.target.value.toUpperCase().replace(/[^A-F]/g, ''))
                    }
                    placeholder="যেমন: DBACB (১=D, ২=B, ৩=A, ৪=C, ৫=B)"
                    className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-xs font-mono font-bold tracking-widest text-slate-900 dark:text-white outline-none"
                  />
                  {offlineModalAnswerKey && (
                    <span className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-[11px] font-mono font-bold text-blue-700 dark:text-blue-300">
                      {formatAnswerKeyPreview(offlineModalAnswerKey)}
                    </span>
                  )}
                </div>
              </div>

              {/* Bulk CSV / Excel Upload & Template Bar */}
              <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <p className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4" />
                      বাল্ক CSV / Excel ফলাফল ইমপোর্ট (Correct, Wrong, Skipped)
                    </p>
                    <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/75 mt-0.5">
                      টেমপ্লেট ডাউনলোড করে Excel/Sheets-এ Correct, Wrong, Skipped বসিয়ে এক ক্লিকেই সবার রেজাল্ট আপলোড করুন।
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadOfflineCsvTemplate}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-100/60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download CSV Template
                    </button>
                    <label className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      Upload CSV / TSV
                      <input
                        type="file"
                        accept=".csv,.tsv,.txt,text/csv,text/plain"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          try {
                            const txt = await file.text();
                            applyOfflineImportText(txt);
                          } catch {
                            setError('CSV ফাইলটি পড়া যায়নি।');
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowOfflineCsvImport((v) => !v)}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                      {showOfflineCsvImport ? 'Hide Paste Box' : 'Paste Excel / CSV'}
                    </button>
                  </div>
                </div>

                {showOfflineCsvImport && (
                  <div className="space-y-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-800/60">
                    <textarea
                      rows={5}
                      value={offlineCsvText}
                      onChange={(e) => setOfflineCsvText(e.target.value)}
                      placeholder={`Roll,Name,Correct,Wrong,Skipped\nUOP-00001,Rahim Uddin,42,5,3\nUOP-00002,Karim Hasan,38,8,4`}
                      className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Score কলাম না দিলে নেগেটিভ মার্কিং অনুযায়ী অটো হিসাব হবে।
                      </span>
                      <button
                        type="button"
                        onClick={() => applyOfflineImportText(offlineCsvText)}
                        disabled={!offlineCsvText.trim()}
                        className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        টেবিলে ইমপোর্ট করুন
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Add Student Not in Enrolled List */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={manualOfflineName}
                  onChange={(e) => setManualOfflineName(e.target.value)}
                  placeholder="শিক্ষার্থীর নাম (ম্যানুয়াল যুক্ত করতে)"
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white outline-none"
                />
                <input
                  type="text"
                  value={manualOfflineRoll}
                  onChange={(e) => setManualOfflineRoll(e.target.value)}
                  placeholder="রোল / আইডি (যেমন: UOP-00001)"
                  className="w-48 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cleanName = manualOfflineName.trim();
                    if (!cleanName) return;
                    const defaultTotalQ =
                      offlineExamTarget.offlineTotalQuestions ||
                      offlineExamTarget.totalMarks ||
                      0;
                    setOfflineRows((prev) => [
                      ...prev,
                      {
                        userId: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        userName: cleanName,
                        studentId: manualOfflineRoll.trim(),
                        correctCount: 0,
                        wrongCount: 0,
                        unansweredCount: defaultTotalQ,
                        score: 0,
                      },
                    ]);
                    setManualOfflineName('');
                    setManualOfflineRoll('');
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  শিক্ষার্থী যোগ করুন
                </button>
              </div>

              {loadingOfflineRows ? (
                <div className="flex justify-center py-14">
                  <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
                </div>
              ) : offlineRows.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl">
                  এই কোর্সে কোনো এনরোল করা শিক্ষার্থী পাওয়া যায়নি। উপরের বক্স থেকে CSV আপলোড করুন অথবা ম্যানুয়ালি শিক্ষার্থী যোগ করুন।
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-2xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-800 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                        <th className="py-3 px-4">শিক্ষার্থীর নাম ও রোল</th>
                        <th className="py-3 px-3 text-center">সঠিক</th>
                        <th className="py-3 px-3 text-center">ভুল</th>
                        <th className="py-3 px-3 text-center">স্কিপড</th>
                        <th className="py-3 px-3 text-center">প্রাপ্ত নম্বর</th>
                        <th className="py-3 px-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {offlineRows.map((row, idx) => (
                        <tr key={row.userId} className="bg-white dark:bg-slate-900">
                          <td className="py-2.5 px-4">
                            <p className="font-bold text-slate-900 dark:text-white">
                              {row.userName}
                            </p>
                            {row.studentId && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                Roll: {row.studentId}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              min={0}
                              value={row.correctCount}
                              onChange={(e) =>
                                handleOfflineRowFieldChange(
                                  idx,
                                  'correctCount',
                                  Number(e.target.value)
                                )
                              }
                              className="w-16 px-2 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 text-center font-bold text-slate-900 dark:text-white tabular-nums outline-none"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              min={0}
                              value={row.wrongCount}
                              onChange={(e) =>
                                handleOfflineRowFieldChange(
                                  idx,
                                  'wrongCount',
                                  Number(e.target.value)
                                )
                              }
                              className="w-16 px-2 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/30 text-center font-bold text-slate-900 dark:text-white tabular-nums outline-none"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              min={0}
                              value={row.unansweredCount}
                              onChange={(e) =>
                                handleOfflineRowFieldChange(
                                  idx,
                                  'unansweredCount',
                                  Number(e.target.value)
                                )
                              }
                              className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center font-bold text-slate-900 dark:text-white tabular-nums outline-none"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              step={0.25}
                              value={row.score}
                              onChange={(e) =>
                                handleOfflineRowFieldChange(
                                  idx,
                                  'score',
                                  Number(e.target.value)
                                )
                              }
                              className="w-20 px-2 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/30 text-center font-extrabold text-blue-700 dark:text-blue-300 tabular-nums outline-none"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setOfflineRows((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 text-slate-400 hover:text-red-500"
                              title="Remove row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                অফলাইন পরীক্ষায় কোনো টাইমার বা সময়সীমা নেই — সরাসরি স্কোর ও সঠিক উত্তরের ভিত্তিতে মেরিট তৈরি হবে ({offlineRows.length} জন)।
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOfflineExamTarget(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={savingOfflineResults || offlineRows.length === 0}
                  onClick={() => handleSaveOfflineResults(true)}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-indigo-600 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  পাবলিশ ও মেরিট PDF ডাউনলোড
                </button>
                <button
                  type="button"
                  disabled={savingOfflineResults || offlineRows.length === 0}
                  onClick={() => handleSaveOfflineResults(false)}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-2"
                >
                  {savingOfflineResults ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  রেজাল্ট ও মেরিট পাবলিশ করুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
