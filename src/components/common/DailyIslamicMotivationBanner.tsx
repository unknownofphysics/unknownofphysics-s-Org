import React from 'react';
import { BookOpen, Clock, Sparkles } from 'lucide-react';
import { useDailyIslamicMotivation } from '../../data/islamicMotivations';

function formatCountdownBn(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}ঘ ${String(minutes).padStart(2, '0')}মি পর`;
}

export default function DailyIslamicMotivationBanner() {
  const { item, remainingMs } = useDailyIslamicMotivation();

  return (
    <section
      aria-label="Daily Islamic Motivation"
      className="bg-emerald-50/75 dark:bg-emerald-950/35 border-b border-emerald-200/80 dark:border-emerald-900/60 transition-colors"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 sm:py-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 lg:gap-6">
          {/* Top/Left Label & Topic */}
          <div className="flex items-center justify-between lg:justify-start gap-3 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 flex-wrap">
                  <span>Daily Motivation (২৪ ঘণ্টা)</span>
                  <span aria-hidden="true">&middot;</span>
                  <span className="inline-flex items-center gap-1 font-semibold tracking-normal normal-case tabular-nums">
                    <Clock className="w-3 h-3 shrink-0" />
                    নতুন: {formatCountdownBn(remainingMs)}
                  </span>
                </p>
                <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-tight">
                  {item.topic}
                </p>
              </div>
            </div>

            <span className="lg:hidden inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              {item.source}
            </span>
          </div>

          {/* Center Content: Arabic + Bangla Pronunciation + Bangla Meaning */}
          <div className="flex-1 min-w-0 space-y-1 lg:border-l lg:border-emerald-200/80 dark:lg:border-emerald-800/60 lg:pl-6">
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5 sm:gap-4">
              <p
                dir="rtl"
                lang="ar"
                className="font-arabic text-lg sm:text-xl font-bold text-slate-900 dark:text-emerald-100 leading-relaxed"
              >
                {item.arabic}
              </p>
              <p className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200 shrink-0">
                {item.banglaText}
              </p>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {item.banglaMeaning}
            </p>
          </div>

          {/* Right Source Tag (Desktop) */}
          <div className="hidden lg:flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0 pl-2">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{item.source}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
