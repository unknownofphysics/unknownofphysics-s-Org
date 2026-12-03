import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { useAuth } from '../components/auth/AuthProvider';
import { safeJsonParse, safeSetLocal } from '../lib/catalogSync';
import {
  BookOpen,
  Clock,
  Coffee,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Utensils,
  Volume2,
  VolumeX,
  CheckCircle2,
  Timer,
  Compass,
} from 'lucide-react';

type ActivityCategory = 'STUDY' | 'NAMAZ' | 'SLEEP' | 'REST' | 'EAT' | 'CUSTOM';
type TimerMode = 'COUNTDOWN' | 'STOPWATCH';

interface ActivityPreset {
  id: ActivityCategory;
  labelBn: string;
  labelEn: string;
  description: string;
  defaultMinutes: number;
  quickDurations: { label: string; minutes: number }[];
  accentText: string;
  accentBg: string;
  accentBorder: string;
  ringColor: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface StudySessionLog {
  id: string;
  category: ActivityCategory;
  title: string;
  mode: TimerMode;
  durationSeconds: number;
  completedAt: string;
  dateKey: string;
}

const ACTIVITIES: ActivityPreset[] = [
  {
    id: 'STUDY',
    labelBn: 'পড়াশোনা',
    labelEn: 'Study',
    description: 'গভীর মনোযোগে পড়া, ম্যাথ সলভিং ও রিভিশন',
    defaultMinutes: 25,
    quickDurations: [
      { label: '25m (Pomodoro)', minutes: 25 },
      { label: '45m', minutes: 45 },
      { label: '60m', minutes: 60 },
      { label: '90m', minutes: 90 },
    ],
    accentText: 'text-blue-600 dark:text-blue-400',
    accentBg: 'bg-blue-600',
    accentBorder: 'border-blue-600',
    ringColor: '#2563EB',
    icon: BookOpen,
  },
  {
    id: 'NAMAZ',
    labelBn: 'নামাজ',
    labelEn: 'Namaz',
    description: 'ওয়াক্ত অনুযায়ী সালাত ও জিকিরের জন্য নির্ধারিত সময়',
    defaultMinutes: 15,
    quickDurations: [
      { label: '10m', minutes: 10 },
      { label: '15m', minutes: 15 },
      { label: '20m', minutes: 20 },
      { label: '30m', minutes: 30 },
    ],
    accentText: 'text-emerald-600 dark:text-emerald-400',
    accentBg: 'bg-emerald-600',
    accentBorder: 'border-emerald-600',
    ringColor: '#059669',
    icon: Compass,
  },
  {
    id: 'SLEEP',
    labelBn: 'ঘুম',
    labelEn: 'Sleep',
    description: 'পাওয়ার ন্যাপ অথবা রাতের পরিপূর্ণ ঘুমের টাইমার',
    defaultMinutes: 20,
    quickDurations: [
      { label: '20m Nap', minutes: 20 },
      { label: '45m Nap', minutes: 45 },
      { label: '6 Hours', minutes: 360 },
      { label: '7.5 Hours', minutes: 450 },
    ],
    accentText: 'text-indigo-600 dark:text-indigo-400',
    accentBg: 'bg-indigo-600',
    accentBorder: 'border-indigo-600',
    ringColor: '#4F46E5',
    icon: Moon,
  },
  {
    id: 'REST',
    labelBn: 'বিশ্রাম',
    labelEn: 'Rest',
    description: 'পড়ার ফাঁকে মস্তিষ্ক ও চোখকে প্রশান্তি দেওয়ার বিরতি',
    defaultMinutes: 10,
    quickDurations: [
      { label: '5m', minutes: 5 },
      { label: '10m', minutes: 10 },
      { label: '15m', minutes: 15 },
      { label: '30m', minutes: 30 },
    ],
    accentText: 'text-amber-600 dark:text-amber-400',
    accentBg: 'bg-amber-600',
    accentBorder: 'border-amber-600',
    ringColor: '#D97706',
    icon: Coffee,
  },
  {
    id: 'EAT',
    labelBn: 'খাওয়া-দাওয়া',
    labelEn: 'Eat',
    description: 'সকাল, দুপুর বা রাতের খাবারের নির্ধারিত সময়',
    defaultMinutes: 25,
    quickDurations: [
      { label: '15m', minutes: 15 },
      { label: '25m', minutes: 25 },
      { label: '35m', minutes: 35 },
      { label: '45m', minutes: 45 },
    ],
    accentText: 'text-rose-600 dark:text-rose-400',
    accentBg: 'bg-rose-600',
    accentBorder: 'border-rose-600',
    ringColor: '#E11D48',
    icon: Utensils,
  },
  {
    id: 'CUSTOM',
    labelBn: 'কাস্টম',
    labelEn: 'Custom',
    description: 'ব্যায়াম, পরিবারের সাথে সময় বা নিজের পছন্দমতো কাজ',
    defaultMinutes: 30,
    quickDurations: [
      { label: '15m', minutes: 15 },
      { label: '30m', minutes: 30 },
      { label: '45m', minutes: 45 },
      { label: '60m', minutes: 60 },
    ],
    accentText: 'text-slate-700 dark:text-slate-300',
    accentBg: 'bg-slate-800 dark:bg-blue-600',
    accentBorder: 'border-slate-800 dark:border-blue-500',
    ringColor: '#334155',
    icon: Sparkles,
  },
];

function getTodayDateKey(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

function formatHumanDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}ঘ ${mins}মি`;
  if (mins > 0) return `${mins} মি ${secs > 0 ? `${secs} সে` : ''}`.trim();
  return `${secs} সেকেন্ড`;
}

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.16);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.16 + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.16);
      osc.stop(ctx.currentTime + idx * 0.16 + 0.55);
    });
  } catch {
    // Ignore audio context blocks
  }
}

export default function StudyRoomPage() {
  const { user } = useAuth();
  const storageKey = `uop_study_room_logs_${user?.id || 'guest'}`;

  const [category, setCategory] = useState<ActivityCategory>('STUDY');
  const [timerMode, setTimerMode] = useState<TimerMode>('COUNTDOWN');
  const [targetMinutes, setTargetMinutes] = useState<number>(25);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>('25');
  const [activityNote, setActivityNote] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(25 * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [completionBanner, setCompletionBanner] = useState<string | null>(null);

  const [logs, setLogs] = useState<StudySessionLog[]>(() =>
    safeJsonParse<StudySessionLog[]>(localStorage.getItem(storageKey), [])
  );

  // Sync logs when auth user changes
  useEffect(() => {
    setLogs(safeJsonParse<StudySessionLog[]>(localStorage.getItem(storageKey), []));
  }, [storageKey]);

  const activePreset = useMemo(
    () => ACTIVITIES.find((a) => a.id === category) || ACTIVITIES[0],
    [category]
  );

  const appendLogEntry = useCallback(
    (secondsToRecord: number, cat: ActivityCategory, mode: TimerMode, note: string) => {
      if (secondsToRecord < 5) return;
      const preset = ACTIVITIES.find((a) => a.id === cat) || ACTIVITIES[0];
      const entry: StudySessionLog = {
        id: `sr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        category: cat,
        title: note.trim() || `${preset.labelBn} (${preset.labelEn})`,
        mode,
        durationSeconds: Math.round(secondsToRecord),
        completedAt: new Date().toISOString(),
        dateKey: getTodayDateKey(),
      };
      setLogs((prev) => {
        const next = [entry, ...prev].slice(0, 120);
        safeSetLocal(storageKey, next);
        return next;
      });
    },
    [storageKey]
  );

  const latestRef = useRef({
    category,
    timerMode,
    targetMinutes,
    activityNote,
    soundEnabled,
    appendLogEntry,
  });
  latestRef.current = {
    category,
    timerMode,
    targetMinutes,
    activityNote,
    soundEnabled,
    appendLogEntry,
  };

  useEffect(() => {
    if (!isRunning) return;

    const interval = setInterval(() => {
      if (latestRef.current.timerMode === 'COUNTDOWN') {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            setIsRunning(false);
            const {
              category: cat,
              targetMinutes: mins,
              activityNote: note,
              soundEnabled: chime,
              appendLogEntry: logFn,
            } = latestRef.current;
            const preset = ACTIVITIES.find((a) => a.id === cat) || ACTIVITIES[0];
            if (chime) playGentleChime();
            logFn(mins * 60, cat, 'COUNTDOWN', note);
            setCompletionBanner(
              `আলহামদুলিল্লাহ! আপনার "${note.trim() || preset.labelBn}" সেশন (${mins} মিনিট) সম্পন্ন হয়েছে।`
            );
            return 0;
          }
          return prev - 1;
        });
      } else {
        setElapsedSeconds((prev) => prev + 1);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isRunning]);

  const handleSelectActivity = (preset: ActivityPreset) => {
    setIsRunning(false);
    setCompletionBanner(null);
    setCategory(preset.id);
    setTargetMinutes(preset.defaultMinutes);
    setCustomMinutesInput(String(preset.defaultMinutes));
    setRemainingSeconds(preset.defaultMinutes * 60);
    setElapsedSeconds(0);
  };

  const handleSelectDuration = (mins: number) => {
    const cleanMins = Math.max(1, Math.min(720, Math.round(mins)));
    setIsRunning(false);
    setCompletionBanner(null);
    setTargetMinutes(cleanMins);
    setCustomMinutesInput(String(cleanMins));
    setRemainingSeconds(cleanMins * 60);
  };

  const handleReset = () => {
    setIsRunning(false);
    setCompletionBanner(null);
    if (timerMode === 'COUNTDOWN') {
      setRemainingSeconds(targetMinutes * 60);
    } else {
      setElapsedSeconds(0);
    }
  };

  const handleFinishAndLog = () => {
    const spent =
      timerMode === 'COUNTDOWN'
        ? Math.max(0, targetMinutes * 60 - remainingSeconds)
        : elapsedSeconds;
    if (spent < 5) {
      setCompletionBanner('কমপক্ষে ৫ সেকেন্ড চলার পর সেশন সেভ করা যাবে।');
      return;
    }
    setIsRunning(false);
    appendLogEntry(spent, category, timerMode, activityNote);
    setCompletionBanner(
      `"${activityNote.trim() || activePreset.labelBn}" সেশন (${formatHumanDuration(
        spent
      )}) আজকের রুটিনে সেভ করা হয়েছে!`
    );
    if (timerMode === 'COUNTDOWN') {
      setRemainingSeconds(targetMinutes * 60);
    } else {
      setElapsedSeconds(0);
    }
  };

  const handleSwitchMode = (mode: TimerMode) => {
    setIsRunning(false);
    setCompletionBanner(null);
    setTimerMode(mode);
    setRemainingSeconds(targetMinutes * 60);
    setElapsedSeconds(0);
  };

  const todayKey = getTodayDateKey();
  const todayLogs = useMemo(
    () => logs.filter((item) => item.dateKey === todayKey),
    [logs, todayKey]
  );

  const todaySummary = useMemo(() => {
    const totals: Record<ActivityCategory, number> = {
      STUDY: 0,
      NAMAZ: 0,
      SLEEP: 0,
      REST: 0,
      EAT: 0,
      CUSTOM: 0,
    };
    for (const item of todayLogs) {
      totals[item.category] = (totals[item.category] || 0) + item.durationSeconds;
    }
    return totals;
  }, [todayLogs]);

  const totalTargetSeconds = Math.max(1, targetMinutes * 60);
  const progressPct =
    timerMode === 'COUNTDOWN'
      ? Math.min(100, Math.max(0, ((totalTargetSeconds - remainingSeconds) / totalTargetSeconds) * 100))
      : Math.min(100, ((elapsedSeconds % 3600) / 3600) * 100);

  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progressPct / 100) * circumference;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-600 dark:text-blue-400 mb-1.5">
              Focus &amp; Daily Routine Workspace
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Study Room — ডেইলি ফোকাস ও রুটিন টাইমার
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-2xl">
              পড়াশোনা, নামাজ, ঘুম, বিশ্রাম ও খাওয়া-দাওয়াসহ প্রতিদিনের সব কাজের জন্য আলাদা টাইমার চালু করে সময় হিসাব রাখুন।
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {soundEnabled ? (
                <>
                  <Volume2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>অ্যালার্ম সাউন্ড চালু</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4 text-slate-400" />
                  <span>সাউন্ড মিউট</span>
                </>
              )}
            </button>
          </div>
        </header>

        {completionBanner && (
          <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-2xl px-5 py-4 flex items-center justify-between gap-4 text-emerald-800 dark:text-emerald-200 text-sm font-bold">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{completionBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setCompletionBanner(null)}
              className="text-xs underline shrink-0"
            >
              বন্ধ করুন
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 7 Cols: Activity Picker + Focus Clock */}
          <section className="lg:col-span-7 space-y-6">
            {/* Activity Category Selector */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {ACTIVITIES.map((act) => {
                const selected = category === act.id;
                const Icon = act.icon;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => handleSelectActivity(act)}
                    className={`text-left p-4 rounded-2xl border-2 transition-all flex items-start gap-3 ${
                      selected
                        ? `${act.accentBorder} bg-white dark:bg-slate-900 shadow-sm`
                        : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        selected
                          ? `${act.accentBg} text-white`
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                        {act.labelBn}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {act.labelEn} · {act.defaultMinutes >= 60 ? `${act.defaultMinutes / 60}h` : `${act.defaultMinutes}m`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Timer Stage */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm space-y-6">
              {/* Top Controls: Mode Switch & Session Note */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className={`text-xs font-extrabold uppercase tracking-wider ${activePreset.accentText}`}>
                    {activePreset.labelEn} Mode
                  </p>
                  <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    {activePreset.labelBn} টাইমার
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {activePreset.description}
                  </p>
                </div>

                <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 self-start">
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('COUNTDOWN')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                      timerMode === 'COUNTDOWN'
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Timer className="w-3.5 h-3.5" />
                    Countdown
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('STOPWATCH')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                      timerMode === 'STOPWATCH'
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Stopwatch
                  </button>
                </div>
              </div>

              {/* Activity Note Input */}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  কাজের বিবরণ (ঐচ্ছিক — যেমন: বিজ্ঞান অধ্যায় রিভিশন / জোহর নামাজ)
                </label>
                <input
                  type="text"
                  value={activityNote}
                  onChange={(e) => setActivityNote(e.target.value)}
                  placeholder={`${activePreset.labelBn} সেশনের নাম লিখুন...`}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white outline-none focus:border-blue-600"
                />
              </div>

              {/* Circular Clock Display */}
              <div className="flex flex-col items-center justify-center py-4">
                <div className="relative w-60 h-60 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 240 240">
                    <circle
                      cx="120"
                      cy="120"
                      r={radius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="12"
                      className="text-slate-100 dark:text-slate-800"
                    />
                    <circle
                      cx="120"
                      cy="120"
                      r={radius}
                      fill="none"
                      stroke={activePreset.ringColor}
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      className="transition-all duration-500"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                      {isRunning ? 'Running' : 'Ready'}
                    </span>
                    <span className="text-4xl sm:text-5xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight mt-1">
                      {formatClock(timerMode === 'COUNTDOWN' ? remainingSeconds : elapsedSeconds)}
                    </span>
                    <span className={`text-xs font-bold mt-2 ${activePreset.accentText}`}>
                      {activityNote.trim() || activePreset.labelBn}
                    </span>
                  </div>
                </div>
              </div>

              {/* Duration Presets & Custom Minutes (Countdown mode) */}
              {timerMode === 'COUNTDOWN' && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      দ্রুত সময় নির্বাচন করুন:
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={720}
                        value={customMinutesInput}
                        onChange={(e) => setCustomMinutesInput(e.target.value)}
                        className="w-20 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSelectDuration(Number(customMinutesInput) || 25)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold"
                      >
                        মিনিট সেট
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activePreset.quickDurations.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleSelectDuration(preset.minutes)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                          targetMinutes === preset.minutes
                            ? `${activePreset.accentBg} text-white border-transparent`
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Primary Timer Controls */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCompletionBanner(null);
                    if (timerMode === 'COUNTDOWN' && remainingSeconds === 0) {
                      setRemainingSeconds(targetMinutes * 60);
                    }
                    setIsRunning((v) => !v);
                  }}
                  className={`px-7 py-3.5 rounded-2xl text-white font-extrabold text-sm flex items-center gap-2 shadow-sm transition-all ${activePreset.accentBg}`}
                >
                  {isRunning ? (
                    <>
                      <Pause className="w-4 h-4" />
                      <span>বিরতি (Pause)</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      <span>শুরু করুন (Start)</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  className="px-5 py-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm flex items-center gap-2 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>রিসেট</span>
                </button>

                <button
                  type="button"
                  onClick={handleFinishAndLog}
                  className="px-5 py-3.5 rounded-2xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold text-sm flex items-center gap-2 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>সম্পন্ন ও সেভ</span>
                </button>
              </div>
            </div>
          </section>

          {/* Right 5 Cols: Daily Summary & Routine Log */}
          <aside className="lg:col-span-5 space-y-6">
            {/* Today's Time Breakdown */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  আজকের সময়ের হিসাব (Today&apos;s Summary)
                </h2>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                  {todayLogs.length} সেশন
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {ACTIVITIES.map((act) => {
                  const Icon = act.icon;
                  const secs = todaySummary[act.id] || 0;
                  return (
                    <div
                      key={act.id}
                      className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 flex items-center gap-3"
                    >
                      <div
                        className={`w-9 h-9 rounded-xl ${act.accentBg} text-white flex items-center justify-center shrink-0`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                          {act.labelBn}
                        </p>
                        <p className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                          {secs > 0 ? formatHumanDuration(secs) : '০ মি'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Session Log List */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  সাম্প্রতিক রুটিন লগ
                </h3>
                {logs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogs([]);
                      safeSetLocal(storageKey, []);
                    }}
                    className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline"
                  >
                    সব মুছুন
                  </button>
                )}
              </div>

              {logs.length === 0 ? (
                <div className="py-10 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  <Clock className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    এখনো কোনো সেশন সেভ করা হয়নি। টাইমার চালিয়ে পড়া, নামাজ বা কাজের হিসাব রাখুন।
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {logs.slice(0, 25).map((item) => {
                    const preset =
                      ACTIVITIES.find((a) => a.id === item.category) || ACTIVITIES[0];
                    const Icon = preset.icon;
                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg ${preset.accentBg} text-white flex items-center justify-center shrink-0`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatHumanDuration(item.durationSeconds)} ·{' '}
                              {new Date(item.completedAt).toLocaleTimeString('bn-BD', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const next = logs.filter((l) => l.id !== item.id);
                            setLogs(next);
                            safeSetLocal(storageKey, next);
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-500 shrink-0"
                          aria-label="Delete session log"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      <Footer />
    </div>
  );
}
