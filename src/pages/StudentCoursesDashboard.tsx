import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Loader2,
  PlayCircle,
  RotateCcw,
  ShieldAlert,
  ChevronRight,
  CalendarDays,
  KeyRound,
  X,
  Download,
  Award,
  Lock,
  Radio,
  ArrowRight,
} from 'lucide-react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { useAuth } from '../components/auth/AuthProvider';
import { loadCoursesSynced, safeJsonParse } from '../lib/catalogSync';
import PaymentModal from '../components/enrollment/PaymentModal';
import CourseGroupAccessCard, {
  GroupVerificationStatus,
} from '../components/enrollment/CourseGroupAccessCard';
import CourseProgressOverview from '../components/dashboard/CourseProgressOverview';
import StudentLearningAnalyticsChart from '../components/dashboard/StudentLearningAnalyticsChart';
import NotificationBell from '../components/notifications/NotificationBell';
import {
  downloadIndividualExamResultPdf,
  formatTimerSecondsLabel,
} from '../lib/pdfUtils';

type EnrollmentStatus = 'ACTIVE' | 'EXPIRED' | 'REFUNDED' | 'REVOKED';

interface ServerEnrollment {
  id: string;
  userId: string;
  courseId: string;
  courseTitle?: string;
  orderId: string;
  enrolledAt: string;
  expiresAt: string | null;
  revokedAt?: string | null;
  revocationReason?: string | null;
  status: EnrollmentStatus;
  groupJoinCode?: string | null;
  groupVerificationStatus?: GroupVerificationStatus;
  groupMemberHandle?: string | null;
  groupPlatformSubmitted?: 'FACEBOOK' | 'TELEGRAM' | null;
  groupSubmittedAt?: string | null;
  groupReviewedAt?: string | null;
  groupReviewNote?: string | null;
  fbGroupUrl?: string;
  telegramGroupUrl?: string;
}

interface CatalogCourse {
  id: string;
  title: string;
  category: string;
  duration: string;
  price: string;
  color: string;
  imageUrl?: string;
  accessDurationDays?: number | null;
}

interface CourseProgressSummary {
  completedCount: number;
  totalLessons: number;
  percentage: number;
}

interface DashboardExamResultItem {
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
  mySubmission: {
    id: string;
    score: number;
    totalMarks: number;
    correctCount: number;
    wrongCount: number;
    unansweredCount: number;
    accuracyPct: number;
    timeTakenSeconds: number;
    submittedAt: string;
    answers: Record<string, number>;
  } | null;
  questions: Array<{
    id: string;
    questionText: string;
    options: string[];
    marks: number;
    correctIndex?: number;
    explanation?: string;
  }>;
}

const fallbackGradients: Record<string, string> = {
  blue: 'from-slate-900 to-blue-900',
  green: 'from-slate-900 to-emerald-900',
  purple: 'from-slate-900 to-indigo-900',
  orange: 'from-slate-900 to-amber-900',
};

function formatDateBn(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return String(iso).slice(0, 10);
  }
}

export default function StudentCoursesDashboard() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [enrollments, setEnrollments] = useState<ServerEnrollment[]>([]);
  const [courses, setCourses] = useState<CatalogCourse[]>([]);
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'ACTIVE' | 'EXPIRED' | 'REFUNDED'>('ALL');
  const [reEnrollCourse, setReEnrollCourse] = useState<CatalogCourse | null>(null);
  const [groupModalEnrollment, setGroupModalEnrollment] = useState<ServerEnrollment | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [progressMap, setProgressMap] = useState<Record<string, CourseProgressSummary>>({});
  const [examResults, setExamResults] = useState<DashboardExamResultItem[]>([]);
  const [liveNowExams, setLiveNowExams] = useState<
    Array<{
      examId: string;
      courseId: string;
      courseTitle: string;
      title: string;
      durationMinutes: number;
      questionCount: number;
      totalMarks: number;
      endAt: string | null;
      resultPublishAt: string | null;
      hasSubmitted: boolean;
    }>
  >([]);
  const [downloadingResultId, setDownloadingResultId] = useState<string | null>(null);

  const fetchDashboardData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [catalog, enrRes, progRes, resRes, liveNowRes] = await Promise.all([
        loadCoursesSynced(),
        fetch(`/api/payments/enrollments?userId=${encodeURIComponent(user.id)}&includeAll=true`, {
          cache: 'no-store',
        }),
        fetch(`/api/courses/progress?userId=${encodeURIComponent(user.id)}`, {
          cache: 'no-store',
        }),
        fetch(`/api/courses/student/my-results?userId=${encodeURIComponent(user.id)}`, {
          cache: 'no-store',
        }),
        fetch(`/api/courses/student/live-now?userId=${encodeURIComponent(user.id)}`, {
          cache: 'no-store',
        }),
      ]);
      setCourses(Array.isArray(catalog) ? catalog : []);

      if (resRes.ok) {
        const resData = await resRes.json();
        setExamResults(Array.isArray(resData.results) ? resData.results : []);
      }

      if (liveNowRes.ok) {
        const liveData = await liveNowRes.json();
        setLiveNowExams(Array.isArray(liveData.liveExams) ? liveData.liveExams : []);
      } else {
        setLiveNowExams([]);
      }

      const nextEnrollments: ServerEnrollment[] = [];
      if (enrRes.ok) {
        const data = await enrRes.json();
        if (Array.isArray(data.enrollments)) {
          nextEnrollments.push(...data.enrollments);
        }
        setEnrollments(nextEnrollments);
      }

      const serverProg: Record<
        string,
        {
          completedLessonIds: string[];
          completedCount: number;
          totalLessons: number;
          percentage: number;
        }
      > = progRes.ok ? (await progRes.json()).progressByCourse || {} : {};

      const nextMap: Record<string, CourseProgressSummary> = {};
      const allCourseIds = new Set<string>([
        ...Object.keys(serverProg),
        ...nextEnrollments.map((e) => e.courseId),
      ]);

      for (const cid of allCourseIds) {
        const sp = serverProg[cid];
        const totalLessons = sp?.totalLessons || 0;
        const localSaved = safeJsonParse<Record<string, boolean>>(
          localStorage.getItem(`progress_${user.id}_${cid}`),
          {}
        );
        const localCompletedIds = Object.entries(localSaved)
          .filter(([, v]) => Boolean(v))
          .map(([k]) => k);

        const mergedIds = new Set<string>([
          ...(sp?.completedLessonIds || []),
          ...localCompletedIds,
        ]);
        const completedCount =
          totalLessons > 0
            ? Math.min(totalLessons, mergedIds.size)
            : mergedIds.size;
        const percentage =
          totalLessons > 0
            ? Math.min(100, Math.round((completedCount / totalLessons) * 100))
            : 0;

        nextMap[cid] = {
          completedCount,
          totalLessons,
          percentage,
        };
      }

      setProgressMap(nextMap);
    } catch {
      // keep existing state
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (!authLoading && user) {
      fetchDashboardData();
    }
  }, [authLoading, user, fetchDashboardData]);

  const courseMap = useMemo(() => {
    const map = new Map<string, CatalogCourse>();
    for (const c of courses) {
      map.set(c.id, c);
    }
    return map;
  }, [courses]);

  const counts = useMemo(() => {
    let active = 0;
    let expired = 0;
    let refunded = 0;
    for (const e of enrollments) {
      if (e.status === 'ACTIVE') active++;
      else if (e.status === 'EXPIRED') expired++;
      else if (e.status === 'REFUNDED' || e.status === 'REVOKED') refunded++;
    }
    return {
      all: enrollments.length,
      active,
      expired,
      refunded,
    };
  }, [enrollments]);

  const overallStats = useMemo(() => {
    const activeEnrollments = enrollments.filter((e) => e.status === 'ACTIVE');
    let totalLessons = 0;
    let completedLessons = 0;
    let completedCoursesCount = 0;

    for (const e of activeEnrollments) {
      const p = progressMap[e.courseId];
      if (!p) continue;
      totalLessons += p.totalLessons;
      completedLessons += p.completedCount;
      if (p.totalLessons > 0 && p.percentage === 100) {
        completedCoursesCount++;
      }
    }

    const overallPercentage =
      totalLessons > 0
        ? Math.min(100, Math.round((completedLessons / totalLessons) * 100))
        : 0;

    return {
      overallPercentage,
      completedLessons,
      totalLessons,
      activeCoursesCount: activeEnrollments.length,
      completedCoursesCount,
    };
  }, [enrollments, progressMap]);

  const filteredEnrollments = useMemo(() => {
    return enrollments.filter((e) => {
      if (activeFilter === 'ALL') return true;
      if (activeFilter === 'ACTIVE') return e.status === 'ACTIVE';
      if (activeFilter === 'EXPIRED') return e.status === 'EXPIRED';
      if (activeFilter === 'REFUNDED') return e.status === 'REFUNDED' || e.status === 'REVOKED';
      return true;
    });
  }, [enrollments, activeFilter]);

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <header className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400 mb-1.5">
              Student Dashboard
            </p>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              আমার কোর্সসমূহ (My Courses)
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
              আপনার সক্রিয়, মেয়াদোত্তীর্ণ এবং রিফান্ডকৃত কোর্সগুলোর রিয়েল-টাইম অ্যাক্সেস স্ট্যাটাস দেখুন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
            {user && <NotificationBell userId={user.id} variant="profile" />}
            <button
              type="button"
              onClick={() => navigate('/routine')}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold hover:border-blue-500 transition-colors shrink-0"
            >
              <CalendarDays className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>রুটিন দেখুন</span>
            </button>
            <button
              onClick={() => navigate('/courses')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors shrink-0"
            >
              <span>নতুন কোর্স দেখুন</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Active Live Exam Alert Banner — Shown ONLY while a Live Exam is currently running */}
        {liveNowExams.length > 0 && (
          <section className="mb-8 space-y-3" aria-label="Running Live Exams">
            {liveNowExams.map((lx) => (
              <div
                key={lx.examId}
                onClick={() =>
                  navigate(
                    `/dashboard/courses/${encodeURIComponent(lx.courseId)}?tab=exams&examId=${encodeURIComponent(
                      lx.examId
                    )}`
                  )
                }
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(
                      `/dashboard/courses/${encodeURIComponent(lx.courseId)}?tab=exams&examId=${encodeURIComponent(
                        lx.examId
                      )}`
                    );
                  }
                }}
                className="group cursor-pointer rounded-3xl border-2 border-rose-500/70 bg-gradient-to-r from-rose-600 via-red-600 to-rose-700 text-white p-5 sm:p-6 shadow-lg shadow-rose-500/15 hover:brightness-105 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white text-rose-700 text-[11px] font-black uppercase tracking-wider">
                      <Radio className="w-3.5 h-3.5 animate-pulse" />
                      LIVE EXAM RUNNING NOW
                    </span>
                    <span className="text-xs font-bold text-rose-100 truncate">
                      {lx.courseTitle}
                    </span>
                  </div>
                  <h2 className="text-lg sm:text-xl font-black tracking-tight truncate">
                    {lx.title}
                  </h2>
                  <p className="text-xs font-semibold text-rose-100 tabular-nums">
                    প্রশ্ন: {lx.questionCount} টি · সময়: {lx.durationMinutes} মিনিট
                    {lx.endAt
                      ? ` · শেষ হবে: ${new Date(lx.endAt).toLocaleString('bn-BD', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}`
                      : ''}
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-white text-rose-700 font-black text-xs sm:text-sm shrink-0 self-start md:self-center shadow-sm group-hover:translate-x-0.5 transition-transform">
                  <span>{lx.hasSubmitted ? 'পরীক্ষার অবস্থা দেখুন' : 'পরীক্ষা শুরু করুন'}</span>
                  <ArrowRight className="w-4 h-4" />
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Summary Counters */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">মোট এনরোলমেন্ট</p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-slate-50 mt-1 tabular-nums">
              {counts.all}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">সক্রিয় কোর্স</p>
            <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
              {counts.active}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-amber-200/80 dark:border-amber-800/60">
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">মেয়াদোত্তীর্ণ</p>
            <p className="text-2xl font-extrabold text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
              {counts.expired}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-red-200/80 dark:border-red-800/60">
            <p className="text-xs font-semibold text-red-700 dark:text-red-400">রিফান্ডকৃত / বাতিল</p>
            <p className="text-2xl font-extrabold text-red-700 dark:text-red-300 mt-1 tabular-nums">
              {counts.refunded}
            </p>
          </div>
        </div>

        {/* Visual Overall Progress Tracker + D3 Learning Analytics */}
        {counts.active > 0 && (
          <>
            <CourseProgressOverview
              overallPercentage={overallStats.overallPercentage}
              completedLessons={overallStats.completedLessons}
              totalLessons={overallStats.totalLessons}
              activeCoursesCount={overallStats.activeCoursesCount}
              completedCoursesCount={overallStats.completedCoursesCount}
            />
            {user && (
              <StudentLearningAnalyticsChart
                userId={user.id}
                courseProgressItems={enrollments
                  .filter((e) => e.status === 'ACTIVE')
                  .map((e) => {
                    const prog = progressMap[e.courseId] || {
                      completedCount: 0,
                      totalLessons: 0,
                      percentage: 0,
                    };
                    return {
                      courseId: e.courseId,
                      title: courseMap.get(e.courseId)?.title || e.courseId,
                      percentage: prog.percentage,
                      completedCount: prog.completedCount,
                      totalLessons: prog.totalLessons,
                    };
                  })}
              />
            )}
          </>
        )}

        {/* Download My Result Section inside Student Dashboard */}
        {examResults.length > 0 && (
          <section className="mb-10 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400">
                  Exam Results &amp; Analytics
                </p>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-0.5 flex items-center gap-2">
                  <Award className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  <span>আমার পরীক্ষার ফলাফল ও রেজাল্ট PDF</span>
                </h2>
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                মোট {examResults.length} টি পরীক্ষা সম্পন্ন
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {examResults.map((resItem) => {
                const courseTitle =
                  courseMap.get(resItem.courseId)?.title || resItem.courseId;
                const sub = resItem.mySubmission;
                const isDownloading = downloadingResultId === resItem.examId;
                const studentName =
                  user?.user_metadata?.full_name ||
                  user?.email?.split('@')[0] ||
                  'Student';
                const studentRoll = user?.user_metadata?.studentId || '';

                return (
                  <div
                    key={resItem.examId}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                        <span
                          className={
                            resItem.mode === 'LIVE'
                              ? 'text-rose-600 dark:text-rose-400 uppercase'
                              : resItem.mode === 'OFFLINE'
                              ? 'text-emerald-600 dark:text-emerald-400 uppercase'
                              : 'text-blue-600 dark:text-blue-400 uppercase'
                          }
                        >
                          {resItem.mode === 'LIVE'
                            ? 'Live Exam'
                            : resItem.mode === 'OFFLINE'
                            ? 'Offline Exam'
                            : 'Practice Exam'}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDateBn(resItem.mySubmissionMeta.submittedAt)}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                        {resItem.title}
                      </h3>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                        {courseTitle}
                      </p>
                    </div>

                    {resItem.resultPublished && sub ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-4 gap-2 text-center bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                          <div>
                            <p className="text-[10px] font-bold text-slate-400">নম্বর</p>
                            <p className="text-sm font-black text-blue-600 dark:text-blue-400 tabular-nums">
                              {sub.score}/{sub.totalMarks}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                              সঠিক
                            </p>
                            <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                              {sub.correctCount}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                              ভুল
                            </p>
                            <p className="text-sm font-black text-rose-600 dark:text-rose-400 tabular-nums">
                              {sub.wrongCount}
                            </p>
                          </div>
                          {resItem.mode === 'OFFLINE' ? (
                            <div>
                              <p className="text-[10px] font-bold text-slate-400">স্কিপড</p>
                              <p className="text-sm font-black text-slate-800 dark:text-slate-200 tabular-nums">
                                {sub.unansweredCount}
                              </p>
                            </div>
                          ) : (
                            <div>
                              <p className="text-[10px] font-bold text-slate-400">সময়</p>
                              <p className="text-sm font-black text-slate-800 dark:text-slate-200 tabular-nums">
                                {formatTimerSecondsLabel(sub.timeTakenSeconds)}
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-400 tabular-nums">
                          <span>
                            {resItem.mode === 'OFFLINE'
                              ? `নির্ভুলতা: ${sub.accuracyPct}%`
                              : `স্কিপড: ${sub.unansweredCount} · নির্ভুলতা: ${sub.accuracyPct}%`}
                          </span>
                          {typeof resItem.myRank === 'number' && (
                            <span className="text-amber-600 dark:text-amber-400 font-extrabold">
                              মেরিট র‍্যাংক: #{resItem.myRank}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={async () => {
                            setDownloadingResultId(resItem.examId);
                            try {
                              await downloadIndividualExamResultPdf({
                                examTitle: resItem.title,
                                courseTitle,
                                mode: resItem.mode,
                                studentName,
                                studentRoll,
                                rank: resItem.myRank,
                                submission: sub,
                                questions: resItem.questions,
                              });
                            } finally {
                              setDownloadingResultId(null);
                            }
                          }}
                          className="w-full py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                        >
                          {isDownloading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Download className="w-4 h-4" />
                          )}
                          <span>Download My Result (PDF)</span>
                        </button>
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                        <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <div>
                          <p className="font-bold">ফলাফল প্রকাশ অপেক্ষমাণ</p>
                          {resItem.resultPublishAt && (
                            <p className="text-[11px] opacity-90 mt-0.5 tabular-nums">
                              প্রকাশ:{' '}
                              {new Date(resItem.resultPublishAt).toLocaleString('bn-BD', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 mb-8">
          {[
            { id: 'ALL' as const, label: `সবগুলো (${counts.all})` },
            { id: 'ACTIVE' as const, label: `সক্রিয় (${counts.active})` },
            { id: 'EXPIRED' as const, label: `মেয়াদোত্তীর্ণ (${counts.expired})` },
            { id: 'REFUNDED' as const, label: `রিফান্ডকৃত (${counts.refunded})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveFilter(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                activeFilter === tab.id
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {filteredEnrollments.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-14 text-center">
            <BookOpen className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
              {enrollments.length === 0
                ? 'আপনি এখনো কোনো কোর্সে এনরোল করেননি'
                : 'এই ক্যাটাগরিতে কোনো কোর্স নেই'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-6">
              কোর্স ক্যাটালগ থেকে পছন্দের কোর্স বেছে ইনস্ট্যান্ট অটো-এনরোল করুন।
            </p>
            <button
              onClick={() => navigate('/courses')}
              className="px-6 py-3 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 transition-colors"
            >
              সব কোর্স দেখুন
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEnrollments.map((enr) => {
              const course = courseMap.get(enr.courseId) || {
                id: enr.courseId,
                title: enr.courseId,
                category: 'COURSE',
                duration: 'Self-paced',
                price: '0',
                color: 'blue',
              };
              const showImage = Boolean(course.imageUrl) && !brokenImages[course.id];
              const isActive = enr.status === 'ACTIVE';
              const isExpired = enr.status === 'EXPIRED';
              const isRefunded = enr.status === 'REFUNDED';

              return (
                <article
                  key={enr.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col hover:shadow-md transition-all"
                >
                  <div
                    onClick={() => navigate(`/dashboard/courses/${course.id}`)}
                    className="aspect-[16/9] w-full bg-slate-900 overflow-hidden border-b border-slate-100 dark:border-slate-800 cursor-pointer relative"
                  >
                    {showImage ? (
                      <img
                        src={course.imageUrl}
                        alt={course.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [course.id]: true }))
                        }
                        className={`w-full h-full object-cover ${
                          !isActive ? 'opacity-60 grayscale' : ''
                        }`}
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${
                          fallbackGradients[course.color] || 'from-slate-900 to-blue-900'
                        } flex items-center justify-center p-6 text-center`}
                      >
                        <PlayCircle className="w-10 h-10 text-blue-300" />
                      </div>
                    )}
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        {course.category || 'COURSE'}
                      </span>

                      {isActive ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          সক্রিয়
                        </span>
                      ) : isExpired ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold">
                          <Clock className="w-3 h-3" />
                          মেয়াদোত্তীর্ণ
                        </span>
                      ) : isRefunded ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 text-[11px] font-bold">
                          <ShieldAlert className="w-3 h-3" />
                          রিফান্ডকৃত
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 text-[11px] font-bold">
                          <ShieldAlert className="w-3 h-3" />
                          বাতিলকৃত
                        </span>
                      )}
                    </div>

                    <h2 className="font-bold text-slate-900 dark:text-slate-100 text-lg leading-snug mb-2 line-clamp-2">
                      {course.title}
                    </h2>

                    <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1 mb-4">
                      <p>এনরোল: {formatDateBn(enr.enrolledAt)}</p>
                      {isActive && (
                        <p className="font-semibold text-slate-700 dark:text-slate-300">
                          {enr.expiresAt
                            ? `মেয়াদ শেষ: ${formatDateBn(enr.expiresAt)}`
                            : 'আজীবন অ্যাক্সেস'}
                        </p>
                      )}
                      {isExpired && (
                        <p className="font-semibold text-amber-700 dark:text-amber-400">
                          এই কোর্সটির মেয়াদ শেষ হয়েছে
                        </p>
                      )}
                      {isRefunded && (
                        <p className="font-semibold text-red-700 dark:text-red-400">
                          এই কোর্সটির পেমেন্ট রিফান্ড করা হয়েছে
                        </p>
                      )}
                    </div>

                    {/* Per-Course Visual Progress Tracker */}
                    {(() => {
                      const prog = progressMap[course.id] || {
                        completedCount: 0,
                        totalLessons: 0,
                        percentage: 0,
                      };
                      const pct = prog.percentage;
                      const isDone = prog.totalLessons > 0 && pct === 100;

                      return (
                        <div className="mb-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-600 dark:text-slate-300">
                              কোর্স প্রগ্রেস
                            </span>
                            <div className="flex items-center gap-2 tabular-nums">
                              {prog.totalLessons > 0 && (
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  {prog.completedCount}/{prog.totalLessons} ক্লাস
                                </span>
                              )}
                              <span
                                className={`font-extrabold ${
                                  isDone
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : isActive
                                    ? 'text-blue-600 dark:text-blue-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {pct}%
                              </span>
                            </div>
                          </div>

                          <div
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${course.title} completion ${pct}%`}
                            className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
                          >
                            <div
                              style={{ width: `${pct}%` }}
                              className={`h-full rounded-full transition-all duration-500 ${
                                !isActive
                                  ? 'bg-slate-400 dark:bg-slate-500'
                                  : isDone
                                  ? 'bg-emerald-500'
                                  : 'bg-blue-600 dark:bg-blue-500'
                              }`}
                            />
                          </div>

                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {prog.totalLessons === 0
                              ? 'কারিকুলাম শীঘ্রই যুক্ত হবে'
                              : isDone
                              ? 'অভিনন্দন! সব ক্লাস সম্পন্ন হয়েছে'
                              : pct > 0
                              ? `চলমান • আরও ${prog.totalLessons - prog.completedCount} টি ক্লাস বাকি`
                              : 'এখনো শুরু হয়নি — প্রথম ক্লাস দিয়ে শুরু করুন'}
                          </p>
                        </div>
                      );
                    })()}

                    <div className="mt-auto pt-2 flex flex-col gap-2">
                      {isActive ? (
                        <>
                          <button
                            onClick={() => navigate(`/dashboard/courses/${course.id}`)}
                            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                          >
                            <PlayCircle className="w-4 h-4" />
                            <span>ক্লাসে প্রবেশ করুন</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGroupModalEnrollment(enr)}
                            className="w-full py-2.5 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center justify-between gap-2 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              প্রাইভেট গ্রুপ ও OTP
                            </span>
                            {enr.groupJoinCode && (
                              <span className="font-mono font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                                {enr.groupJoinCode}
                              </span>
                            )}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => setReEnrollCourse(course)}
                            className="w-full py-3 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                          >
                            <RotateCcw className="w-4 h-4" />
                            <span>পুনরায় এনরোল করুন / Re-enroll</span>
                          </button>
                          <button
                            onClick={() => navigate(`/dashboard/courses/${course.id}`)}
                            className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
                          >
                            অবস্থা দেখুন (View Status)
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      <Footer />

      {groupModalEnrollment && user && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setGroupModalEnrollment(null)}
        >
          <div
            className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  Private Course Group
                </p>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                  {courseMap.get(groupModalEnrollment.courseId)?.title ||
                    groupModalEnrollment.courseTitle ||
                    groupModalEnrollment.courseId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGroupModalEnrollment(null)}
                aria-label="Close modal"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <CourseGroupAccessCard
              userId={user.id}
              access={{
                enrollmentId: groupModalEnrollment.id,
                courseTitle:
                  courseMap.get(groupModalEnrollment.courseId)?.title ||
                  groupModalEnrollment.courseTitle,
                fbGroupUrl: groupModalEnrollment.fbGroupUrl,
                telegramGroupUrl: groupModalEnrollment.telegramGroupUrl,
                groupJoinCode: groupModalEnrollment.groupJoinCode,
                groupVerificationStatus: groupModalEnrollment.groupVerificationStatus,
                groupMemberHandle: groupModalEnrollment.groupMemberHandle,
                groupPlatformSubmitted: groupModalEnrollment.groupPlatformSubmitted,
                groupSubmittedAt: groupModalEnrollment.groupSubmittedAt,
                groupReviewedAt: groupModalEnrollment.groupReviewedAt,
                groupReviewNote: groupModalEnrollment.groupReviewNote,
              }}
              onUpdated={(patch) => {
                setGroupModalEnrollment((prev) => (prev ? { ...prev, ...patch } : prev));
                setEnrollments((prev) =>
                  prev.map((item) =>
                    item.id === groupModalEnrollment.id ? { ...item, ...patch } : item
                  )
                );
              }}
            />
          </div>
        </div>
      )}

      {reEnrollCourse && (
        <PaymentModal
          isOpen={true}
          onClose={() => setReEnrollCourse(null)}
          course={{
            id: reEnrollCourse.id,
            title: reEnrollCourse.title,
            price: reEnrollCourse.price,
            accessDurationDays: reEnrollCourse.accessDurationDays,
          }}
          onSuccess={async () => {
            const targetId = reEnrollCourse.id;
            setReEnrollCourse(null);
            await fetchDashboardData();
            navigate(`/dashboard/courses/${targetId}`);
          }}
        />
      )}
    </div>
  );
}
