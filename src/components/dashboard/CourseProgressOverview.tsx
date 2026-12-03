import React from 'react';
import { Award, BookOpen, CheckCircle2, TrendingUp } from 'lucide-react';

interface CourseProgressOverviewProps {
  overallPercentage: number;
  completedLessons: number;
  totalLessons: number;
  activeCoursesCount: number;
  completedCoursesCount: number;
}

export default function CourseProgressOverview({
  overallPercentage,
  completedLessons,
  totalLessons,
  activeCoursesCount,
  completedCoursesCount,
}: CourseProgressOverviewProps) {
  const clamped = Math.max(0, Math.min(100, overallPercentage));
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;
  const isAllDone = totalLessons > 0 && clamped === 100;

  return (
    <section
      aria-label="Overall Course Completion Tracker"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 mb-8 transition-colors"
    >
      <div className="flex flex-col md:flex-row md:items-center gap-6">
        {/* Circular Progress Ring */}
        <div className="flex items-center gap-5 shrink-0">
          <div className="relative w-24 h-24 shrink-0">
            <svg
              className="w-24 h-24 -rotate-90"
              viewBox="0 0 96 96"
              role="img"
              aria-label={`Overall completion ${clamped}%`}
            >
              <circle
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                strokeWidth="8"
                className="stroke-slate-100 dark:stroke-slate-800"
              />
              <circle
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className={`transition-all duration-500 ${
                  isAllDone
                    ? 'stroke-emerald-500'
                    : 'stroke-blue-600 dark:stroke-blue-500'
                }`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums leading-none">
                {clamped}%
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1">
                সম্পন্ন
              </span>
            </div>
          </div>

          <div className="md:hidden">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">
              Progress Tracker
            </p>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-50 leading-snug">
              সামগ্রিক কোর্স অগ্রগতি
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {completedLessons} / {totalLessons} টি ক্লাস সম্পন্ন
            </p>
          </div>
        </div>

        {/* Progress Bar & Breakdown */}
        <div className="flex-1 min-w-0 space-y-3">
          <div className="hidden md:flex items-baseline justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                Visual Progress Tracker
              </p>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-50">
                সামগ্রিক শেখার অগ্রগতি (Overall Completion)
              </h2>
            </div>
            <span className="text-sm font-bold text-slate-700 dark:text-slate-300 tabular-nums">
              {completedLessons} / {totalLessons} টি ক্লাস সম্পন্ন
            </span>
          </div>

          {/* Horizontal Bar */}
          <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              style={{ width: `${clamped}%` }}
              className={`h-full rounded-full transition-all duration-500 ${
                isAllDone
                  ? 'bg-emerald-500'
                  : 'bg-gradient-to-r from-blue-600 to-indigo-500'
              }`}
            />
          </div>

          {/* Milestone Strip */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold text-slate-600 dark:text-slate-400 tabular-nums pt-0.5">
            <span className="inline-flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              সক্রিয় কোর্স: <strong className="text-slate-900 dark:text-slate-100">{activeCoursesCount}</strong> টি
            </span>
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              মোট ক্লাস: <strong className="text-slate-900 dark:text-slate-100">{totalLessons}</strong> টি
            </span>
            <span className="inline-flex items-center gap-1.5">
              {isAllDone ? (
                <Award className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              )}
              ১০০% সম্পন্ন কোর্স: <strong className="text-slate-900 dark:text-slate-100">{completedCoursesCount}</strong> টি
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
