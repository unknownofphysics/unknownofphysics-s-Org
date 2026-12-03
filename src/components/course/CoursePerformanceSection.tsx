import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  Clock,
  Loader2,
  Medal,
  RefreshCw,
  ShieldCheck,
  Trophy,
  Users,
} from 'lucide-react';

interface MeritEntry {
  rank: number;
  isMe?: boolean;
  userName: string;
  avatarUrl?: string;
  score: number;
  totalMarks: number;
  timeTakenSeconds: number;
}

interface LiveMeritBoard {
  examId: string;
  title: string;
  mode?: 'LIVE' | 'PRACTICE' | 'OFFLINE';
  subjectId?: string;
  startAt: string | null;
  endAt: string | null;
  resultPublishAt?: string | null;
  durationMinutes: number;
  totalMarks: number;
  questionCount: number;
  windowStatus: 'UPCOMING' | 'OPEN' | 'ENDED' | 'PRACTICE_OPEN' | 'OFFLINE_PUBLISHED';
  participantCount: number;
  meritPublished: boolean;
  meritUnlocksAt: string | null;
  hasSubmitted?: boolean;
  mySubmissionMeta?: {
    submittedAt: string;
    timeTakenSeconds: number;
  } | null;
  myRank: number | null;
  mySubmission: {
    score: number;
    totalMarks: number;
    correctCount: number;
    wrongCount: number;
    unansweredCount: number;
    accuracyPct: number;
    timeTakenSeconds: number;
  } | null;
  meritList: MeritEntry[];
}

interface PracticeHistoryItem {
  examId: string;
  title: string;
  totalMarks: number;
  questionCount: number;
  attemptCount: number;
  bestScore: number | null;
  latestAttempt?: {
    score: number;
    totalMarks: number;
    correctCount: number;
    wrongCount: number;
    unansweredCount: number;
    accuracyPct: number;
    timeTakenSeconds: number;
  } | null;
}

interface PerformanceSummary {
  totalLiveExams: number;
  attemptedLiveExams: number;
  totalPracticeExams: number;
  totalAttempts: number;
  averageAccuracyPct: number;
  bestLiveRank: number | null;
}

interface CoursePerformanceSectionProps {
  courseId: string;
  userId: string;
  subjectMap: Map<string, string>;
}

function formatDurationSec(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export default function CoursePerformanceSection({
  courseId,
  userId,
  subjectMap,
}: CoursePerformanceSectionProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<PerformanceSummary | null>(null);
  const [liveBoards, setLiveBoards] = useState<LiveMeritBoard[]>([]);
  const [offlineBoards, setOfflineBoards] = useState<LiveMeritBoard[]>([]);
  const [practiceHistory, setPracticeHistory] = useState<PracticeHistoryItem[]>([]);

  const loadPerformance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(
          courseId
        )}/performance?userId=${encodeURIComponent(userId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error || 'পারফরম্যান্স ডেটা লোড করা যায়নি।');
        setLoading(false);
        return;
      }
      const data = await res.json();
      setSummary(data.summary || null);
      setLiveBoards(Array.isArray(data.liveMeritBoards) ? data.liveMeritBoards : []);
      setOfflineBoards(Array.isArray(data.offlineMeritBoards) ? data.offlineMeritBoards : []);
      setPracticeHistory(Array.isArray(data.practiceHistory) ? data.practiceHistory : []);
    } catch {
      setError('নেটওয়ার্ক সমস্যার কারণে পারফরম্যান্স লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [courseId, userId]);

  useEffect(() => {
    loadPerformance();
  }, [loadPerformance]);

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

  const renderMeritBoardCard = (board: LiveMeritBoard, isOfflineBoard: boolean) => {
    const subTitle = board.subjectId ? subjectMap.get(board.subjectId) : null;
    return (
      <div
        key={board.examId}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span
                className={`px-2.5 py-0.5 rounded text-[11px] font-bold ${
                  board.meritPublished
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                }`}
              >
                {isOfflineBoard
                  ? board.meritPublished
                    ? 'Offline Result & Merit Published'
                    : 'Offline Result Pending'
                  : board.meritPublished
                  ? 'Result & Merit Published'
                  : board.windowStatus === 'OPEN'
                  ? 'লাইভ চলছে — নির্ধারিত সময়ে মেরিট প্রকাশ হবে'
                  : board.windowStatus === 'ENDED'
                  ? 'ফলাফল প্রকাশের অপেক্ষায়'
                  : 'আসন্ন পরীক্ষা'}
              </span>
              {subTitle && (
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  {subTitle}
                </span>
              )}
            </div>
            <h4 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {board.title}
            </h4>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            <span className="flex items-center gap-1">
              <Users className="w-4 h-4 text-slate-400" />
              অংশগ্রহণকারী: {board.participantCount} জন
            </span>
            {board.myRank && (
              <span className="px-3 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                আপনার পজিশন: #{board.myRank}
              </span>
            )}
          </div>
        </div>

        {/* Personal Detailed Breakdown Card */}
        {board.meritPublished && board.mySubmission && (
          <div className="px-6 py-4 bg-blue-50/50 dark:bg-blue-950/25 border-b border-slate-100 dark:border-slate-800">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-300 mb-2">
              আপনার ব্যক্তিগত পারফরম্যান্স (শুধু আপনি দেখতে পাচ্ছেন)
            </p>
            <div
              className={`grid grid-cols-2 ${
                isOfflineBoard ? 'sm:grid-cols-4' : 'sm:grid-cols-5'
              } gap-3 text-xs tabular-nums`}
            >
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">প্রাপ্ত নম্বর</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">
                  {board.mySubmission.score} / {board.mySubmission.totalMarks}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">সঠিক</span>
                <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                  {board.mySubmission.correctCount} টি
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">ভুল</span>
                <span className="text-sm font-black text-red-600 dark:text-red-400">
                  {board.mySubmission.wrongCount} টি
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">স্কিপড</span>
                <span className="text-sm font-black text-slate-700 dark:text-slate-300">
                  {board.mySubmission.unansweredCount} টি
                </span>
              </div>
              {!isOfflineBoard && (
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">সময়</span>
                  <span className="text-sm font-black text-slate-900 dark:text-white">
                    {formatDurationSec(board.mySubmission.timeTakenSeconds)}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {!board.meritPublished ? (
          <div className="p-6 text-center space-y-1.5">
            <Clock className="w-7 h-7 text-amber-500 mx-auto" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {isOfflineBoard
                ? 'অফলাইন পরীক্ষার ফলাফল এখনো প্রকাশিত হয়নি।'
                : 'নির্ধারিত ফলাফল প্রকাশের সময়ের পর সবার মেরিট তালিকা ও আপনার বিস্তারিত স্কোর প্রকাশিত হবে'}
            </p>
            {!isOfflineBoard && board.meritUnlocksAt && (
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ফলাফল প্রকাশের সময়:{' '}
                {new Date(board.meritUnlocksAt).toLocaleString('bn-BD', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </p>
            )}
          </div>
        ) : board.meritList.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            এই পরীক্ষায় এখনো কোনো শিক্ষার্থীর ফলাফল যুক্ত হয়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-3 px-5">মেধাক্রম</th>
                  <th className="py-3 px-5">শিক্ষার্থী (নাম ও প্রোফাইল)</th>
                  <th className="py-3 px-5">প্রাপ্ত নম্বর</th>
                  {!isOfflineBoard && <th className="py-3 px-5">সময়</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {board.meritList.map((entry) => {
                  const isMe = Boolean(entry.isMe);
                  return (
                    <tr
                      key={`${board.examId}-${entry.rank}`}
                      className={
                        isMe ? 'bg-blue-50/70 dark:bg-blue-950/35 font-semibold' : ''
                      }
                    >
                      <td className="py-3.5 px-5 tabular-nums font-extrabold">
                        {entry.rank <= 3 ? (
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-extrabold ${
                              entry.rank === 1
                                ? 'bg-amber-400 text-slate-950'
                                : entry.rank === 2
                                ? 'bg-slate-300 text-slate-900'
                                : 'bg-amber-700 text-white'
                            }`}
                          >
                            {entry.rank}
                          </span>
                        ) : (
                          <span className="text-slate-700 dark:text-slate-300">
                            #{entry.rank}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3 select-none">
                          <img
                            src={
                              entry.avatarUrl ||
                              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                                entry.userName || `Student_${entry.rank}`
                              )}`
                            }
                            alt={entry.userName}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 object-cover bg-slate-100 shrink-0"
                          />
                          <span className="font-bold text-slate-900 dark:text-white">
                            {entry.userName}
                          </span>
                          {isMe && (
                            <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                              আপনি
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {entry.score} / {entry.totalMarks}
                      </td>
                      {!isOfflineBoard && (
                        <td className="py-3.5 px-5 tabular-nums text-xs font-bold text-slate-600 dark:text-slate-300">
                          {formatDurationSec(entry.timeTakenSeconds)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
            পারফরম্যান্স ও মেরিট বোর্ড (Performance &amp; Merit)
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
            লাইভ ও অফলাইন পরীক্ষার মেধাক্রম, সঠিক-ভুল-স্কিপড ও আপনার ব্যক্তিগত পারফরম্যান্স দেখুন।
          </p>
        </div>

        <button
          type="button"
          onClick={loadPerformance}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          রিফ্রেশ করুন
        </button>
      </div>

      {/* Personal Performance KPIs */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              সেরা লাইভ র‍্যাংক
            </p>
            <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums flex items-center gap-2">
              <Trophy className="w-5 h-5" />
              {summary.bestLiveRank ? `#${summary.bestLiveRank}` : '—'}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              গড় নির্ভুলতা
            </p>
            <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
              {summary.averageAccuracyPct}%
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              লাইভ পরীক্ষায় অংশগ্রহণ
            </p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              {summary.attemptedLiveExams} / {summary.totalLiveExams}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              মোট উত্তরপত্র সাবমিশন
            </p>
            <p className="text-2xl font-extrabold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
              {summary.totalAttempts}
            </p>
          </div>
        </div>
      )}

      {/* Automatic Live Exam Merit Boards */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Medal className="w-5 h-5 text-amber-500" />
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              লাইভ পরীক্ষার মেরিট লিস্ট (Live Exam Merit)
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            শিক্ষার্থীর ব্যক্তিগত তথ্য ও রোল সম্পূর্ণ গোপন রাখা হয়
          </span>
        </div>

        {liveBoards.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            এই কোর্সে এখনো কোনো লাইভ পরীক্ষা অনুষ্ঠিত হয়নি।
          </div>
        ) : (
          <div className="space-y-6">
            {liveBoards.map((board) => renderMeritBoardCard(board, false))}
          </div>
        )}
      </section>

      {/* Offline Exam Merit Boards (No Time Column) */}
      {offlineBoards.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                অফলাইন পরীক্ষার মেরিট লিস্ট (Offline Exam Merit)
              </h3>
            </div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              সর্বোচ্চ নম্বর ও সঠিক উত্তরের ভিত্তিতে মেধাক্রম
            </span>
          </div>

          <div className="space-y-6">
            {offlineBoards.map((board) => renderMeritBoardCard(board, true))}
          </div>
        </section>
      )}

      {/* Practice Exam Personal Progress */}
      {practiceHistory.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              প্র্যাকটিস পরীক্ষা (আপনার ব্যক্তিগত পারফরম্যান্স — মেরিট প্রযোজ্য নয়)
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {practiceHistory.map((p) => (
              <div
                key={p.examId}
                className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                      {p.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      প্রচেষ্টা: {p.attemptCount} বার · মোট প্রশ্ন: {p.questionCount}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      সেরা স্কোর
                    </p>
                    <p className="text-base font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                      {p.bestScore !== null ? `${p.bestScore} / ${p.totalMarks}` : 'দেওয়া হয়নি'}
                    </p>
                  </div>
                </div>

                {p.latestAttempt && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 text-[11px] font-bold tabular-nums">
                    <span className="text-slate-700 dark:text-slate-200">
                      সর্বশেষ: {p.latestAttempt.score} / {p.latestAttempt.totalMarks}
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      সঠিক {p.latestAttempt.correctCount}
                    </span>
                    <span className="text-red-600 dark:text-red-400">
                      ভুল {p.latestAttempt.wrongCount}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      স্কিপড {p.latestAttempt.unansweredCount}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      সময় {formatDurationSec(p.latestAttempt.timeTakenSeconds)}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
