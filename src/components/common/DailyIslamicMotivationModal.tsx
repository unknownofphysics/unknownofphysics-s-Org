import React, { useEffect, useState } from 'react';
import { BookOpen, Sparkles, X } from 'lucide-react';
import { useDailyIslamicMotivation } from '../../data/islamicMotivations';

const LAST_POPUP_SHOWN_DAY_KEY = 'uop_last_islamic_motivation_day';

export default function DailyIslamicMotivationModal() {
  const { item, dayNumber } = useDailyIslamicMotivation();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    try {
      const rawLast = localStorage.getItem(LAST_POPUP_SHOWN_DAY_KEY);
      const lastDay = rawLast ? Number(rawLast) : NaN;

      if (!Number.isFinite(lastDay) || lastDay !== dayNumber) {
        setIsOpen(true);
      }
    } catch {
      // Ignore storage access failures in private browsing
    }
  }, [dayNumber]);

  const handleClose = () => {
    try {
      localStorage.setItem(LAST_POPUP_SHOWN_DAY_KEY, String(dayNumber));
    } catch {
      // ignore
    }
    setIsOpen(false);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="islamic-motivation-title"
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        onClick={handleClose}
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Top Accent Header */}
        <div className="bg-slate-900 dark:bg-slate-950 px-6 py-5 flex items-center justify-between gap-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-400">
                Daily Islamic Motivation (২৪ ঘণ্টা)
              </p>
              <h2
                id="islamic-motivation-title"
                className="text-base sm:text-lg font-extrabold text-white"
              >
                {item.topic}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close daily motivation"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Arabic + Bangla Pronunciation + Bangla Meaning */}
        <div className="p-6 sm:p-8 space-y-5">
          <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 p-5 sm:p-6 text-center">
            <p
              dir="rtl"
              lang="ar"
              className="font-arabic text-2xl sm:text-3xl leading-[1.9] text-slate-900 dark:text-emerald-100 font-bold"
            >
              {item.arabic}
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              {item.banglaText}
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {item.banglaMeaning}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>সূত্র: {item.source}</span>
            </div>

            <button
              type="button"
              onClick={handleClose}
              className="px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold transition-colors whitespace-nowrap"
            >
              আমিন • পড়া শুরু করুন
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
