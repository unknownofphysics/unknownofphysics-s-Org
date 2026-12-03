import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  HelpCircle,
  Loader2,
  Lock,
  Play,
  Radio,
  RotateCcw,
  Timer,
  Trophy,
  XCircle,
} from 'lucide-react';
import { escapePdfHtml, exportStructuredBlocksToA4Pdf } from '../../lib/pdfUtils';

interface ExamQuestion {
  id: string;
  questionText: string;
  options: string[];
  marks: number;
  correctIndex?: number;
  explanation?: string;
}

interface ExamSubmission {
  id: string;
  examId: string;
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  accuracyPct: number;
  timeTakenSeconds: number;
  answers: Record<string, number>;
  submittedAt: string;
}

export interface StudentCourseExam {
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
  resultUnlocksAt?: string | null;
  negativeMarkPerWrong: number;
  totalMarks: number;
  questionCount: number;
  windowStatus: 'UPCOMING' | 'OPEN' | 'ENDED' | 'PRACTICE_OPEN' | 'OFFLINE_PUBLISHED';
  canAttempt: boolean;
  hasSubmitted?: boolean;
  mySubmissionMeta?: {
    submittedAt: string;
    timeTakenSeconds: number;
  } | null;
  mySubmission: ExamSubmission | null;
  attemptCount: number;
  meritPublished: boolean;
  resultPublished?: boolean;
  participantCount: number;
  questions: ExamQuestion[];
}

interface CourseExamSectionProps {
  courseId: string;
  user: {
    id: string;
    email?: string;
    user_metadata?: {
      full_name?: string;
      studentId?: string;
    };
  };
  subjectMap: Map<string, string>;
  initialExamId?: string | null;
  onOpenMeritBoard: () => void;
}

function formatSecondsTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface ExamQuestionCardProps {
  question: ExamQuestion;
  index: number;
  selectedOption: number | undefined;
  onSelect: (questionId: string, optIndex: number) => void;
}

const ExamQuestionCard = React.memo(function ExamQuestionCard({
  question,
  index,
  selectedOption,
  onSelect,
}: ExamQuestionCardProps) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base leading-relaxed">
          <span className="text-blue-600 dark:text-blue-400 mr-2 tabular-nums">
            {index + 1}.
          </span>
          {question.questionText}
        </h3>
        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
          {question.marks} নম্বর
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {question.options.map((opt, optIdx) => {
          const isPicked = selectedOption === optIdx;
          return (
            <button
              key={optIdx}
              type="button"
              onClick={() => onSelect(question.id, optIdx)}
              className={`p-3.5 rounded-xl border text-left text-sm font-semibold transition-colors flex items-center gap-3 ${
                isPicked
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-blue-400'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                  isPicked
                    ? 'bg-white/20 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {String.fromCharCode(65 + optIdx)}
              </span>
              <span className="leading-snug">{opt}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

const PAGE_SIZE = 10;

export default function CourseExamSection({
  courseId,
  user,
  subjectMap,
  initialExamId,
  onOpenMeritBoard,
}: CourseExamSectionProps) {
  const [exams, setExams] = useState<StudentCourseExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<'ALL' | 'LIVE' | 'PRACTICE' | 'OFFLINE'>('ALL');
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Pre-start Instructions screen state (shown before starting Live Exam)
  const [pendingInstructionExam, setPendingInstructionExam] =
    useState<StudentCourseExam | null>(null);

  // Active exam runner state
  const [activeExam, setActiveExam] = useState<StudentCourseExam | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitRetryNotice, setSubmitRetryNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paginateQuestions, setPaginateQuestions] = useState(true);
  const [questionPage, setQuestionPage] = useState(0);

  // Live exam lockout notice after immediate submission before resultPublishAt
  const [liveSubmittedNotice, setLiveSubmittedNotice] = useState<{
    examTitle: string;
    resultUnlocksAt: string | null;
    timeTakenSeconds: number;
  } | null>(null);

  // Review state (only when resultPublished is true)
  const [reviewExam, setReviewExam] = useState<StudentCourseExam | null>(null);
  const [reviewSubmission, setReviewSubmission] = useState<ExamSubmission | null>(null);
  const [reviewSolutions, setReviewSolutions] = useState<
    Array<{ id: string; correctIndex: number; explanation?: string }> | null
  >(null);
  const [reviewPage, setReviewPage] = useState(0);

  const startedAtRef = useRef<number>(Date.now());
  const autoSubmittedRef = useRef<boolean>(false);
  const submitInFlightRef = useRef<boolean>(false);
  const latestAnswersRef = useRef<Record<string, number>>({});
  const handledInitialExamRef = useRef<string | null>(null);
  const runnerTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeExam && !pendingInstructionExam) return;
    const raf = window.requestAnimationFrame(() => {
      if (runnerTopRef.current) {
        runnerTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeExam?.id, pendingInstructionExam?.id, questionPage]);

  useEffect(() => {
    latestAnswersRef.current = answers;
  }, [answers]);

  const getDraftKey = useCallback(
    (examId: string) => `uop_exam_draft_${user.id}_${examId}`,
    [user.id]
  );

  const clearDraft = useCallback(
    (examId: string) => {
      try {
        localStorage.removeItem(getDraftKey(examId));
      } catch {
        // ignore storage restrictions
      }
    },
    [getDraftKey]
  );

  useEffect(() => {
    if (!activeExam) return;
    try {
      localStorage.setItem(
        getDraftKey(activeExam.id),
        JSON.stringify({
          startedAt: startedAtRef.current,
          answers,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [activeExam, answers, getDraftKey]);

  const fetchExams = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(courseId)}/exams?userId=${encodeURIComponent(
          user.id
        )}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error || 'পরীক্ষার তালিকা লোড করা যায়নি।');
        setLoading(false);
        return;
      }
      const data = await res.json();
      setExams(Array.isArray(data.exams) ? data.exams : []);
    } catch {
      setError('নেটওয়ার্ক ত্রুটির কারণে পরীক্ষা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [courseId, user.id]);

  useEffect(() => {
    fetchExams();
  }, [fetchExams]);

  const submitExamAttempt = useCallback(
    async (exam: StudentCourseExam, chosenAnswers: Record<string, number>) => {
      if (submitInFlightRef.current) return;
      submitInFlightRef.current = true;
      setSubmitting(true);
      setSubmitError(null);
      setSubmitRetryNotice(null);

      const elapsedSec = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );

      const payload = JSON.stringify({
        userId: user.id,
        userName:
          user.user_metadata?.full_name || user.email?.split('@')[0] || 'Student',
        studentId: user.user_metadata?.studentId,
        answers: chosenAnswers,
        timeTakenSeconds: elapsedSec,
      });

      const url = `/api/courses/${encodeURIComponent(courseId)}/exams/${encodeURIComponent(
        exam.id
      )}/submit`;

      const maxAttempts = 3;
      let lastErrorMessage = 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে। আবার চেষ্টা করুন।';

      try {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            if (attempt > 1) {
              setSubmitRetryNotice(
                `সংযোগ ব্যস্ত থাকায় পুনরায় পাঠানো হচ্ছে (${attempt}/${maxAttempts})...`
              );
              await new Promise((r) => setTimeout(r, attempt === 2 ? 700 : 1600));
            }

            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: payload,
            });

            const data = await res.json().catch(() => ({}));
            if (res.ok) {
              clearDraft(exam.id);
              setSubmitRetryNotice(null);
              // Immediately exit active exam runner (student cannot stay in or re-enter LIVE exam)
              setActiveExam(null);

              if (data.resultPublished === false || !data.submission) {
                setReviewExam(null);
                setReviewSubmission(null);
                setReviewSolutions(null);
                setLiveSubmittedNotice({
                  examTitle: exam.title,
                  resultUnlocksAt: data.resultUnlocksAt || exam.resultUnlocksAt || exam.endAt,
                  timeTakenSeconds:
                    data.submissionReceipt?.timeTakenSeconds || elapsedSec,
                });
              } else {
                setLiveSubmittedNotice(null);
                setReviewPage(0);
                setReviewExam(exam);
                setReviewSubmission(data.submission);
                setReviewSolutions(data.solutions || null);
              }

              await fetchExams();
              return;
            }

            if (res.status >= 400 && res.status < 500) {
              lastErrorMessage = data.error || 'উত্তরপত্র সাবমিট করা যায়নি।';
              break;
            }

            lastErrorMessage = data.error || 'সার্ভারে সাময়িক চাপ রয়েছে, পুনরায় চেষ্টা করুন।';
          } catch {
            lastErrorMessage =
              'নেটওয়ার্ক দুর্বল থাকায় উত্তরপত্র পৌঁছায়নি। আপনার উত্তর নিরাপদে সেভ আছে, আবার সাবমিট করুন।';
          }
        }

        setSubmitRetryNotice(null);
        setSubmitError(lastErrorMessage);
      } finally {
        submitInFlightRef.current = false;
        setSubmitting(false);
      }
    },
    [clearDraft, courseId, fetchExams, user]
  );

  useEffect(() => {
    if (!activeExam) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          if (!autoSubmittedRef.current) {
            autoSubmittedRef.current = true;
            submitExamAttempt(activeExam, latestAnswersRef.current);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeExam, submitExamAttempt]);

  const handleSelectOption = useCallback((questionId: string, optIndex: number) => {
    setAnswers((prev) => {
      if (prev[questionId] === optIndex) return prev;
      return { ...prev, [questionId]: optIndex };
    });
  }, []);

  const enterActiveExamRunner = useCallback((exam: StudentCourseExam) => {
    if (!exam.canAttempt) return;
    const durationSec = (exam.durationMinutes || 20) * 60;
    let restoredStartedAt = Date.now();
    let restoredAnswers: Record<string, number> = {};

    try {
      const rawDraft = localStorage.getItem(getDraftKey(exam.id));
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.startedAt === 'number' && parsed.startedAt > 0) {
            const elapsed = Math.floor((Date.now() - parsed.startedAt) / 1000);
            if (elapsed >= 0 && elapsed < durationSec) {
              restoredStartedAt = parsed.startedAt;
              if (parsed.answers && typeof parsed.answers === 'object') {
                restoredAnswers = parsed.answers;
              }
            } else {
              clearDraft(exam.id);
            }
          }
        }
      }
    } catch {
      // ignore corrupted draft
    }

    const elapsedAlready = Math.max(0, Math.floor((Date.now() - restoredStartedAt) / 1000));
    let initialSeconds = Math.max(15, durationSec - elapsedAlready);
    if (exam.mode === 'LIVE' && exam.endAt) {
      const msLeft = Math.floor((new Date(exam.endAt).getTime() - Date.now()) / 1000);
      if (msLeft > 0) {
        initialSeconds = Math.min(initialSeconds, msLeft);
      }
    }

    startedAtRef.current = restoredStartedAt;
    autoSubmittedRef.current = false;
    submitInFlightRef.current = false;
    setPendingInstructionExam(null);
    setLiveSubmittedNotice(null);
    setAnswers(restoredAnswers);
    setSubmitError(null);
    setSubmitRetryNotice(null);
    setReviewExam(null);
    setReviewSubmission(null);
    setQuestionPage(0);
    setPaginateQuestions(exam.questions.length > 15);
    setRemainingSeconds(initialSeconds);
    setActiveExam(exam);
  }, [clearDraft, getDraftKey]);

  const startExam = useCallback((exam: StudentCourseExam) => {
    if (!exam.canAttempt) return;
    if (exam.mode === 'LIVE') {
      setReviewExam(null);
      setReviewSubmission(null);
      setActiveExam(null);
      setPendingInstructionExam(exam);
      return;
    }
    enterActiveExamRunner(exam);
  }, [enterActiveExamRunner]);

  const openReview = useCallback((exam: StudentCourseExam) => {
    if (!exam.mySubmission || exam.resultPublished === false) return;
    setPendingInstructionExam(null);
    setActiveExam(null);
    setLiveSubmittedNotice(null);
    setReviewPage(0);
    setReviewExam(exam);
    setReviewSubmission(exam.mySubmission);
    const hasKeys = exam.questions.some((q) => typeof q.correctIndex === 'number');
    setReviewSolutions(
      hasKeys
        ? exam.questions.map((q) => ({
            id: q.id,
            correctIndex: q.correctIndex ?? 0,
            explanation: q.explanation,
          }))
        : null
    );
  }, []);

  useEffect(() => {
    if (!initialExamId || loading || exams.length === 0) return;
    if (handledInitialExamRef.current === initialExamId) return;
    const target = exams.find((e) => e.id === initialExamId);
    if (!target) return;
    handledInitialExamRef.current = initialExamId;
    if (target.canAttempt) {
      startExam(target);
    } else if (target.mySubmission && target.resultPublished !== false) {
      openReview(target);
    } else {
      setModeFilter(target.mode);
    }
  }, [initialExamId, loading, exams, startExam, openReview]);

  const handleDownloadStudentResultPdf = async (
    exam: StudentCourseExam,
    submission: ExamSubmission,
    sols: Array<{ id: string; correctIndex: number; explanation?: string }> | null
  ) => {
    setDownloadingPdf(true);
    try {
      const solMap = new Map((sols || []).map((s) => [s.id, s]));
      const studentName =
        user.user_metadata?.full_name || user.email?.split('@')[0] || 'Student';
      const studentRoll = user.user_metadata?.studentId || '';
      const isOffline = exam.mode === 'OFFLINE';
      const modeLabel =
        exam.mode === 'LIVE'
          ? 'Live Exam'
          : exam.mode === 'OFFLINE'
          ? 'Offline Exam'
          : 'Practice Exam';

      const fifthTile = isOffline
        ? `<div style="padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
              <div style="font-size:10px;font-weight:700;color:#475569;">নির্ভুলতা</div>
              <div style="font-size:15px;font-weight:900;color:#0f172a;">${submission.accuracyPct}%</div>
            </div>`
        : `<div style="padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
              <div style="font-size:10px;font-weight:700;color:#475569;">সময় ও নির্ভুলতা</div>
              <div style="font-size:13px;font-weight:900;color:#0f172a;">${escapePdfHtml(
                formatSecondsTimer(submission.timeTakenSeconds)
              )} (${submission.accuracyPct}%)</div>
            </div>`;

      const headerHtml = `
        <div style="border-bottom:2px solid #0f172a;padding-bottom:12px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
            <div>
              <div style="font-size:10.5px;font-weight:800;letter-spacing:0.12em;color:#e11d48;text-transform:uppercase;">Unknown Of Physics &middot; Student Exam Transcript</div>
              <h1 style="font-size:19px;font-weight:900;color:#0f172a;margin:4px 0;">${escapePdfHtml(
                exam.title
              )}</h1>
              <div style="font-size:12px;font-weight:700;color:#334155;">শিক্ষার্থী: ${escapePdfHtml(
                studentName
              )}${studentRoll ? ` (${escapePdfHtml(studentRoll)})` : ''}</div>
            </div>
            <div style="text-align:right;font-size:11px;color:#475569;font-weight:700;">
              <div>মোড: ${modeLabel}</div>
              <div>${isOffline ? 'প্রকাশ:' : 'সাবমিট:'} ${escapePdfHtml(
                new Date(submission.submittedAt).toLocaleString('bn-BD', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })
              )}</div>
            </div>
          </div>

          <div style="margin-top:12px;display:grid;grid-template-columns:repeat(5,1fr);gap:8px;">
            <div style="padding:8px 10px;border-radius:8px;background:#eff6ff;border:1px solid #bfdbfe;">
              <div style="font-size:10px;font-weight:700;color:#1d4ed8;">প্রাপ্ত নম্বর</div>
              <div style="font-size:15px;font-weight:900;color:#0f172a;">${submission.score} / ${
        submission.totalMarks
      }</div>
            </div>
            <div style="padding:8px 10px;border-radius:8px;background:#ecfdf5;border:1px solid #a7f3d0;">
              <div style="font-size:10px;font-weight:700;color:#047857;">সঠিক</div>
              <div style="font-size:15px;font-weight:900;color:#047857;">${
                submission.correctCount
              } টি</div>
            </div>
            <div style="padding:8px 10px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;">
              <div style="font-size:10px;font-weight:700;color:#b91c1c;">ভুল</div>
              <div style="font-size:15px;font-weight:900;color:#b91c1c;">${
                submission.wrongCount
              } টি</div>
            </div>
            <div style="padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;">
              <div style="font-size:10px;font-weight:700;color:#475569;">স্কিপড</div>
              <div style="font-size:15px;font-weight:900;color:#334155;">${
                submission.unansweredCount
              } টি</div>
            </div>
            ${fifthTile}
          </div>
        </div>
      `;

      const blockHtmlList =
        exam.questions.length > 0
          ? exam.questions.map((q, idx) => {
              const sol = solMap.get(q.id);
              const correctIdx =
                typeof sol?.correctIndex === 'number'
                  ? sol.correctIndex
                  : typeof q.correctIndex === 'number'
                  ? q.correctIndex
                  : -1;
              const chosenIdx = submission.answers[q.id];
              const isSkipped = typeof chosenIdx !== 'number';
              const isCorrect = !isSkipped && correctIdx >= 0 && chosenIdx === correctIdx;

              const statusLabel = isSkipped
                ? '<span style="color:#64748b;font-weight:800;">○ স্কিপড</span>'
                : isCorrect
                ? '<span style="color:#059669;font-weight:800;">✓ সঠিক</span>'
                : '<span style="color:#dc2626;font-weight:800;">✗ ভুল</span>';

              const optionsHtml = q.options
                .map((opt, oIdx) => {
                  const isAnsKey = oIdx === correctIdx;
                  const isUserPick = oIdx === chosenIdx;
                  const bg = isAnsKey
                    ? '#ecfdf5'
                    : isUserPick
                    ? '#fef2f2'
                    : '#f8fafc';
                  const border = isAnsKey
                    ? '#6ee7b7'
                    : isUserPick
                    ? '#fca5a5'
                    : '#e2e8f0';
                  const tag = isAnsKey
                    ? ' ✓ সঠিক'
                    : isUserPick
                    ? ' ✗ আপনার উত্তর'
                    : '';
                  return `<div style="padding:6px 8px;border-radius:6px;background:${bg};border:1px solid ${border};font-size:11px;font-weight:600;color:#0f172a;">${String.fromCharCode(
                    65 + oIdx
                  )}. ${escapePdfHtml(opt)}${
                    tag ? `<strong style="margin-left:6px;">${tag}</strong>` : ''
                  }</div>`;
                })
                .join('');

              const expText = sol?.explanation || q.explanation;

              return `
                <div style="border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;background:#ffffff;">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:7px;">
                    <div style="font-size:12px;font-weight:800;color:#0f172a;line-height:1.45;">${
                      idx + 1
                    }. ${escapePdfHtml(q.questionText)}</div>
                    <div style="font-size:11px;white-space:nowrap;">${statusLabel}</div>
                  </div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                    ${optionsHtml}
                  </div>
                  ${
                    expText
                      ? `<div style="margin-top:7px;padding:6px 9px;background:#f8fafc;border-radius:6px;border:1px solid #e2e8f0;font-size:10.5px;color:#334155;line-height:1.4;"><strong>ব্যাখ্যা:</strong> ${escapePdfHtml(
                          expText
                        )}</div>`
                      : ''
                  }
                </div>
              `;
            })
          : [
              `<div style="border:1px solid #cbd5e1;border-radius:12px;padding:16px;background:#f8fafc;">
                <h2 style="font-size:14px;font-weight:900;color:#0f172a;margin:0 0 8px 0;">অফলাইন পরীক্ষার মূল্যায়ন বিবরণী</h2>
                <p style="font-size:12px;color:#475569;margin:0 0 12px 0;">সঠিক উত্তর: ${submission.correctCount} টি &middot; ভুল উত্তর: ${submission.wrongCount} টি &middot; স্কিপড: ${submission.unansweredCount} টি &middot; প্রাপ্ত নম্বর: ${submission.score} / ${submission.totalMarks} (${submission.accuracyPct}%)</p>
              </div>`,
            ];

      await exportStructuredBlocksToA4Pdf({
        fileName: `Result_${exam.title}_${studentName}`,
        headerHtml,
        blockHtmlList,
        footerNote: `${studentName} · ${exam.title} · Unknown Of Physics`,
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const filteredExams = useMemo(() => {
    return exams.filter((e) => (modeFilter === 'ALL' ? true : e.mode === modeFilter));
  }, [exams, modeFilter]);

  // 0. Live Exam Pre-Start Instructions Screen
  if (pendingInstructionExam) {
    const px = pendingInstructionExam;
    const subTitle = px.subjectId ? subjectMap.get(px.subjectId) : null;
    const pubAt = px.resultUnlocksAt || px.resultPublishAt || px.endAt;
    const formatBnTime = (iso?: string | null) =>
      iso
        ? new Date(iso).toLocaleString('bn-BD', {
            dateStyle: 'medium',
            timeStyle: 'short',
          })
        : '—';

    return (
      <div ref={runnerTopRef} className="space-y-6 scroll-mt-24">
        <button
          type="button"
          onClick={() => setPendingInstructionExam(null)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="w-4 h-4" />
          পরীক্ষার তালিকায় ফিরুন
        </button>

        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-black uppercase tracking-wider">
                <Radio className="w-3.5 h-3.5" />
                Live Exam Instructions
              </span>
              {subTitle && (
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                  {subTitle}
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              {px.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              পরীক্ষা শুরু করার আগে নিচের সময়সূচি ও গুরুত্বপূর্ণ নির্দেশনাবলী মনোযোগ সহকারে পড়ুন।
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 tabular-nums">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">মোট প্রশ্ন</p>
              <p className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
                {px.questionCount} টি MCQ
              </p>
              <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                পূর্ণমান: {px.totalMarks}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">পরীক্ষার সময়</p>
              <p className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
                {px.durationMinutes} মিনিট
              </p>
              <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                {px.negativeMarkPerWrong > 0
                  ? `নেগেটিভ: -${px.negativeMarkPerWrong}/ভুল`
                  : 'নেগেটিভ মার্ক নেই'}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">শুরু</p>
              <p className="text-xs font-extrabold text-slate-900 dark:text-white mt-1 leading-snug">
                {formatBnTime(px.startAt)}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">শেষ</p>
              <p className="text-xs font-extrabold text-rose-600 dark:text-rose-400 mt-1 leading-snug">
                {formatBnTime(px.endAt)}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 col-span-2 sm:col-span-1">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">ফলাফল প্রকাশ</p>
              <p className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 leading-snug">
                {formatBnTime(pubAt)}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-5 space-y-2.5">
            <h3 className="text-sm font-black text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              শিক্ষার্থীদের জন্য নির্দেশনাবলী
            </h3>
            {px.instructions?.trim() || px.description?.trim() ? (
              <div className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 whitespace-pre-line leading-relaxed font-semibold">
                {px.instructions?.trim() || px.description?.trim()}
              </div>
            ) : (
              <ul className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 space-y-1.5 list-disc pl-5 font-medium">
                <li>একবার পরীক্ষা শুরু হলে নির্ধারিত সময়ের মধ্যে উত্তরপত্র সাবমিট করতে হবে।</li>
                <li>সাবমিট করার সাথে সাথে পরীক্ষায় পুনরায় প্রবেশ বন্ধ হয়ে যাবে।</li>
                <li>নির্ধারিত ফলাফল প্রকাশের সময়ের পর সঠিক/ভুল উত্তর, ব্যাখ্যা ও মেরিট লিস্ট দেখা যাবে।</li>
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setPendingInstructionExam(null)}
              className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              ফিরে যান
            </button>
            <button
              type="button"
              disabled={!px.canAttempt}
              onClick={() => enterActiveExamRunner(px)}
              className="px-7 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-sm font-black inline-flex items-center gap-2 shadow-sm transition-colors"
            >
              <Play className="w-4 h-4" />
              পরীক্ষা শুরু করুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 1. Active Exam Runner View
  if (activeExam) {
    const answeredCount = Object.keys(answers).length;
    const totalQuestions = activeExam.questions.length;
    const totalPages = Math.max(1, Math.ceil(totalQuestions / PAGE_SIZE));
    const safePage = Math.min(questionPage, totalPages - 1);
    const visibleSliceStart = paginateQuestions ? safePage * PAGE_SIZE : 0;
    const visibleQuestions = paginateQuestions
      ? activeExam.questions.slice(visibleSliceStart, visibleSliceStart + PAGE_SIZE)
      : activeExam.questions;

    return (
      <div ref={runnerTopRef} className="space-y-6 scroll-mt-24">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 sticky top-20 z-20 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  activeExam.mode === 'LIVE'
                    ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                    : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                }`}
              >
                {activeExam.mode === 'LIVE' ? 'LIVE EXAM' : 'PRACTICE EXAM'}
              </span>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                উত্তর দিয়েছেন: {answeredCount} / {totalQuestions}
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {activeExam.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {totalQuestions > PAGE_SIZE && (
              <button
                type="button"
                onClick={() => {
                  setPaginateQuestions((prev) => !prev);
                  setQuestionPage(0);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {paginateQuestions ? 'সব প্রশ্ন একসাথে' : `${PAGE_SIZE}টি করে পেজ`}
              </button>
            )}
            <div
              className={`px-4 py-2 rounded-xl border font-mono text-sm font-extrabold flex items-center gap-2 tabular-nums ${
                remainingSeconds < 60
                  ? 'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-700 text-red-600 dark:text-red-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
              }`}
            >
              <Timer className="w-4 h-4" />
              {formatSecondsTimer(remainingSeconds)}
            </div>
            <button
              type="button"
              onClick={() => setActiveExam(null)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              বের হন
            </button>
          </div>
        </div>

        {submitRetryNotice && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 px-4 py-3 rounded-xl text-xs font-bold flex items-center gap-2">
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
            {submitRetryNotice}
          </div>
        )}

        {submitError && (
          <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {submitError}
            </span>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitExamAttempt(activeExam, answers)}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700 shrink-0"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        )}

        <div className="space-y-4">
          {visibleQuestions.map((q, localIdx) => (
            <ExamQuestionCard
              key={q.id}
              question={q}
              index={visibleSliceStart + localIdx}
              selectedOption={answers[q.id]}
              onSelect={handleSelectOption}
            />
          ))}
        </div>

        {paginateQuestions && totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setQuestionPage((p) => Math.max(0, p - 1))}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              পূর্বের পেজ
            </button>

            <div className="flex flex-wrap items-center gap-1.5">
              {Array.from({ length: totalPages }, (_, pageIdx) => (
                <button
                  key={pageIdx}
                  type="button"
                  onClick={() => setQuestionPage(pageIdx)}
                  className={`w-8 h-8 rounded-lg text-xs font-extrabold tabular-nums transition-colors ${
                    safePage === pageIdx
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {pageIdx + 1}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setQuestionPage((p) => Math.min(totalPages - 1, p + 1))}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              পরবর্তী পেজ
            </button>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitExamAttempt(activeExam, answers)}
            className="px-8 py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-extrabold text-sm flex items-center gap-2 transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            উত্তরপত্র সাবমিট করুন (Submit Exam)
          </button>
        </div>
      </div>
    );
  }

  // 2. Full Result & Solution Review View (Shown ONLY after Result Publish Time for LIVE, or immediately for PRACTICE)
  if (reviewExam && reviewSubmission) {
    const solutionEntries: Array<
      [string, { id: string; correctIndex: number; explanation?: string }]
    > = (reviewSolutions || []).map((s) => [s.id, s]);
    const solutionMap = new Map<
      string,
      { id: string; correctIndex: number; explanation?: string }
    >(solutionEntries);

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => {
            setReviewExam(null);
            setReviewSubmission(null);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="w-4 h-4" />
          সব পরীক্ষায় ফিরে যান
        </button>

        {/* Score Banner */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                {reviewExam.mode === 'LIVE'
                  ? 'Live Exam Result'
                  : reviewExam.mode === 'OFFLINE'
                  ? 'Offline Exam Result'
                  : 'Practice Exam Result'}
              </p>
              <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {reviewExam.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() =>
                  handleDownloadStudentResultPdf(
                    reviewExam,
                    reviewSubmission,
                    reviewSolutions
                  )
                }
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-2"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {reviewExam.mode === 'OFFLINE'
                  ? 'রেজাল্ট PDF ডাউনলোড'
                  : 'প্রশ্ন ও উত্তরসহ PDF ডাউনলোড'}
              </button>

              {reviewExam.mode === 'PRACTICE' && (
                <button
                  type="button"
                  onClick={() => startExam(reviewExam)}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  আবার প্র্যাকটিস করুন
                </button>
              )}
              {(reviewExam.mode === 'LIVE' || reviewExam.mode === 'OFFLINE') && (
                <button
                  type="button"
                  onClick={onOpenMeritBoard}
                  className="px-4 py-2.5 bg-slate-900 dark:bg-indigo-600 hover:bg-indigo-600 text-white rounded-xl text-xs font-bold flex items-center gap-2"
                >
                  <Trophy className="w-4 h-4 text-amber-400" />
                  মেরিট লিস্ট দেখুন
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 sm:gap-4">
            <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800">
              <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                প্রাপ্ত নম্বর
              </p>
              <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                {reviewSubmission.score} / {reviewSubmission.totalMarks}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                সঠিক উত্তর
              </p>
              <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                {reviewSubmission.correctCount} টি
              </p>
            </div>
            <div className="p-4 rounded-xl bg-red-50/70 dark:bg-red-950/40 border border-red-200/80 dark:border-red-800">
              <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                ভুল উত্তর
              </p>
              <p className="text-2xl font-extrabold text-red-700 dark:text-red-300 mt-1 tabular-nums">
                {reviewSubmission.wrongCount} টি
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                স্কিপড / অনুত্তরিত
              </p>
              <p className="text-2xl font-extrabold text-slate-700 dark:text-slate-200 mt-1 tabular-nums">
                {reviewSubmission.unansweredCount} টি
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 col-span-2 sm:col-span-1">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {reviewExam.mode === 'OFFLINE' ? 'নির্ভুলতা' : 'সময় ও নির্ভুলতা'}
              </p>
              <p className="text-lg font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                {reviewExam.mode === 'OFFLINE'
                  ? `${reviewSubmission.accuracyPct}%`
                  : `${formatSecondsTimer(reviewSubmission.timeTakenSeconds)} · ${reviewSubmission.accuracyPct}%`}
              </p>
            </div>
          </div>
        </div>

        {/* Question-by-question answer sheet when solutions are unlocked */}
        {solutionMap.size > 0 && (() => {
          const REVIEW_PAGE_SIZE = 20;
          const totalReviewPages = Math.max(
            1,
            Math.ceil(reviewExam.questions.length / REVIEW_PAGE_SIZE)
          );
          const safeReviewPage = Math.min(reviewPage, totalReviewPages - 1);
          const reviewSlice = reviewExam.questions.slice(
            safeReviewPage * REVIEW_PAGE_SIZE,
            (safeReviewPage + 1) * REVIEW_PAGE_SIZE
          );

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  উত্তরপত্র ও ব্যাখ্যা (Answer Review — {reviewExam.questions.length} টি প্রশ্ন)
                </h3>
                {totalReviewPages > 1 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {Array.from({ length: totalReviewPages }, (_, pIdx) => (
                      <button
                        key={pIdx}
                        type="button"
                        onClick={() => setReviewPage(pIdx)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-extrabold tabular-nums transition-colors ${
                          safeReviewPage === pIdx
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {pIdx * REVIEW_PAGE_SIZE + 1}–{Math.min((pIdx + 1) * REVIEW_PAGE_SIZE, reviewExam.questions.length)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {reviewSlice.map((q, sliceIdx) => {
                const idx = safeReviewPage * REVIEW_PAGE_SIZE + sliceIdx;
                const sol = solutionMap.get(q.id);
                const chosenIdx = reviewSubmission.answers[q.id];
                const isSkipped = typeof chosenIdx !== 'number';
                const isCorrect = sol && !isSkipped && chosenIdx === sol.correctIndex;
                return (
                  <div
                    key={q.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                        <span className="tabular-nums">{idx + 1}.</span> {q.questionText}
                      </p>
                      {isSkipped ? (
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
                          ○ স্কিপড
                        </span>
                      ) : isCorrect ? (
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0">
                          <CheckCircle2 className="w-4 h-4" /> সঠিক
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-1 shrink-0">
                          <XCircle className="w-4 h-4" /> ভুল
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, oIdx) => {
                        const isAnswerKey = sol?.correctIndex === oIdx;
                        const isUserPick = chosenIdx === oIdx;
                        return (
                          <div
                            key={oIdx}
                            className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                              isAnswerKey
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                                : isUserPick
                                ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200'
                                : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span>
                              {String.fromCharCode(65 + oIdx)}. {opt}
                            </span>
                            {isAnswerKey && <span>✓ সঠিক</span>}
                            {!isAnswerKey && isUserPick && <span>✗ আপনার উত্তর</span>}
                          </div>
                        );
                      })}
                    </div>

                    {sol?.explanation && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700 leading-relaxed">
                        <strong className="text-slate-900 dark:text-white">ব্যাখ্যা: </strong>
                        {sol.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>
    );
  }

  // 3. Exam Catalog View
  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-9 h-9 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-red-200 dark:border-red-800 p-8 text-center">
        <AlertCircle className="w-8 h-8 text-red-500 mx-auto mb-2" />
        <p className="text-sm font-bold text-red-600 dark:text-red-400">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {liveSubmittedNotice && (
        <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                "{liveSubmittedNotice.examTitle}" — উত্তরপত্র সফলভাবে জমা হয়েছে!
              </p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-1">
                নিরাপত্তার স্বার্থে পরীক্ষায় পুনরায় প্রবেশ লক করা হয়েছে। ফলাফল প্রকাশের নির্ধারিত সময়ের আগে নম্বর, সঠিক/ভুল বা উত্তরপত্র দেখা যাবে না।
                {liveSubmittedNotice.resultUnlocksAt && (
                  <span className="font-bold block mt-0.5 tabular-nums">
                    ফলাফল ও ব্যাখ্যা প্রকাশের সময়:{' '}
                    {new Date(liveSubmittedNotice.resultUnlocksAt).toLocaleString('bn-BD', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLiveSubmittedNotice(null)}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 self-start shrink-0"
          >
            ঠিক আছে
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
            পরীক্ষা সেকশন (Live, Practice &amp; Offline Exams)
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
            লাইভ পরীক্ষার আগে নির্দেশনাবলী দেখুন; অফলাইন ও লাইভ উভয় পরীক্ষার ফলাফল, মেরিট ও PDF এখান থেকেই পাবেন।
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start">
          {[
            { id: 'ALL' as const, label: `সব (${exams.length})` },
            {
              id: 'LIVE' as const,
              label: `Live (${exams.filter((e) => e.mode === 'LIVE').length})`,
            },
            {
              id: 'PRACTICE' as const,
              label: `Practice (${exams.filter((e) => e.mode === 'PRACTICE').length})`,
            },
            {
              id: 'OFFLINE' as const,
              label: `Offline (${exams.filter((e) => e.mode === 'OFFLINE').length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModeFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                modeFilter === tab.id
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredExams.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-14 text-center">
          <HelpCircle className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <p className="font-bold text-slate-700 dark:text-slate-300">
            এই কোর্সে এখনো কোনো পরীক্ষা যোগ করা হয়নি।
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredExams.map((ex) => {
            const isLive = ex.mode === 'LIVE';
            const isOffline = ex.mode === 'OFFLINE';
            const subName = ex.subjectId ? subjectMap.get(ex.subjectId) : null;
            const isLockedPendingResult =
              isLive && Boolean(ex.hasSubmitted) && !ex.meritPublished;

            return (
              <article
                key={ex.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                          isLive
                            ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                            : isOffline
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                        }`}
                      >
                        {isLive ? (
                          <Radio className="w-3 h-3" />
                        ) : (
                          <Award className="w-3 h-3" />
                        )}
                        {isLive
                          ? 'লাইভ পরীক্ষা'
                          : isOffline
                          ? 'অফলাইন পরীক্ষা'
                          : 'প্র্যাকটিস পরীক্ষা'}
                      </span>

                      {subName && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                          {subName}
                        </span>
                      )}
                    </div>

                    {isLive && (
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {ex.meritPublished
                          ? 'রেজাল্ট প্রকাশিত'
                          : ex.windowStatus === 'OPEN'
                          ? 'চলছে'
                          : ex.windowStatus === 'UPCOMING'
                          ? 'শীঘ্রই শুরু'
                          : 'রেজাল্ট অপেক্ষমাণ'}
                      </span>
                    )}
                    {isOffline && (
                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        {ex.meritPublished ? 'রেজাল্ট প্রকাশিত' : 'ফলাফল প্রক্রিয়াধীন'}
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                      {ex.title}
                    </h3>
                    {ex.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                        {ex.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                    {!isOffline && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {ex.durationMinutes} মিনিট
                      </span>
                    )}
                    <span>
                      {ex.questionCount} টি প্রশ্ন · {ex.totalMarks} নম্বর
                    </span>
                    {ex.negativeMarkPerWrong > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        -{ex.negativeMarkPerWrong} নেগেটিভ
                      </span>
                    )}
                  </div>

                  {isLive && ex.startAt && ex.endAt && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 tabular-nums">
                      <p className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        শুরু: {new Date(ex.startAt).toLocaleString('bn-BD', { dateStyle: 'short', timeStyle: 'short' })} · শেষ:{' '}
                        {new Date(ex.endAt).toLocaleString('bn-BD', { dateStyle: 'short', timeStyle: 'short' })}
                      </p>
                      {(ex.resultUnlocksAt || ex.endAt) && (
                        <p className="text-rose-600 dark:text-rose-400 font-semibold">
                          ফলাফল প্রকাশ:{' '}
                          {new Date(ex.resultUnlocksAt || ex.endAt || '').toLocaleString('bn-BD', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </p>
                      )}
                    </div>
                  )}

                  {isLockedPendingResult && (
                    <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>
                        উত্তরপত্র জমা সম্পন্ন (পুনরায় প্রবেশ বন্ধ)। নির্ধারিত সময়ে ফলাফল ও ব্যাখ্যা প্রকাশিত হবে।
                      </span>
                    </div>
                  )}

                  {ex.mySubmission && (
                    <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                      <span className="text-emerald-800 dark:text-emerald-300 tabular-nums">
                        প্রাপ্ত নম্বর: {ex.mySubmission.score} / {ex.mySubmission.totalMarks}
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                        সঠিক {ex.mySubmission.correctCount} · ভুল {ex.mySubmission.wrongCount} · স্কিপড {ex.mySubmission.unansweredCount}
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex flex-wrap gap-2">
                  {ex.canAttempt && (
                    <button
                      type="button"
                      onClick={() => startExam(ex)}
                      className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {ex.mySubmission ? 'আবার প্র্যাকটিস করুন' : 'পরীক্ষা শুরু করুন'}
                    </button>
                  )}

                  {ex.mySubmission && (
                    <>
                      <button
                        type="button"
                        onClick={() => openReview(ex)}
                        className="flex-1 py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-bold transition-colors"
                      >
                        {isOffline ? 'বিস্তারিত ফলাফল' : 'ফলাফল ও ব্যাখ্যা দেখুন'}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingPdf}
                        onClick={() =>
                          handleDownloadStudentResultPdf(
                            ex,
                            ex.mySubmission!,
                            ex.questions.map((q) => ({
                              id: q.id,
                              correctIndex: q.correctIndex ?? 0,
                              explanation: q.explanation,
                            }))
                          )
                        }
                        className="py-2.5 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                        title="রেজাল্ট PDF ডাউনলোড"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    </>
                  )}

                  {(isLive || isOffline) && ex.meritPublished && (
                    <button
                      type="button"
                      onClick={onOpenMeritBoard}
                      className="w-full py-2.5 px-4 bg-slate-900 dark:bg-indigo-600 hover:bg-indigo-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Trophy className="w-3.5 h-3.5 text-amber-400" />
                      সবার মেরিট লিস্ট দেখুন ({ex.participantCount} জন)
                    </button>
                  )}

                  {isLive && !ex.canAttempt && !ex.hasSubmitted && ex.windowStatus === 'UPCOMING' && (
                    <p className="w-full text-center py-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      নির্ধারিত সময়ে পরীক্ষাটি স্বয়ংক্রিয়ভাবে আনলক হবে।
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
