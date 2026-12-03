import React, { useEffect, useMemo, useState } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import {
  CalendarDays,
  Download,
  FileText,
  Loader2,
  Maximize2,
  X,
} from 'lucide-react';
import { loadCoursesSynced } from '../lib/catalogSync';

interface RoutineItem {
  id: string;
  title: string;
  category: 'CLASS_ROUTINE' | 'EXAM_ROUTINE' | 'GENERAL';
  courseId?: string;
  courseTitle?: string;
  description?: string;
  fileUrl: string;
  fileType: 'image' | 'pdf';
  fileName: string;
  createdAt: string;
}

const CATEGORY_LABELS: Record<RoutineItem['category'], string> = {
  CLASS_ROUTINE: 'Class Routine',
  EXAM_ROUTINE: 'Exam Routine',
  GENERAL: 'Academic Schedule',
};

export default function RoutinePage() {
  const [routines, setRoutines] = useState<RoutineItem[]>([]);
  const [courses, setCourses] = useState<Array<{ id: string; title: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | RoutineItem['category']>('ALL');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('ALL');
  const [lightboxItem, setLightboxItem] = useState<RoutineItem | null>(null);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      setLoading(true);
      try {
        const [rRes, courseList] = await Promise.all([
          fetch('/api/routines', { cache: 'no-store' }),
          loadCoursesSynced(),
        ]);
        if (!active) return;
        if (rRes.ok) {
          const data = await rRes.json();
          setRoutines(Array.isArray(data.routines) ? data.routines : []);
        }
        setCourses(Array.isArray(courseList) ? courseList : []);
      } catch {
        // retain empty list
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAll();
    return () => {
      active = false;
    };
  }, []);

  const filteredRoutines = useMemo(() => {
    return routines.filter((r) => {
      if (selectedCategory !== 'ALL' && r.category !== selectedCategory) return false;
      if (selectedCourseId !== 'ALL' && (r.courseId || 'GENERAL') !== selectedCourseId) {
        return false;
      }
      return true;
    });
  }, [routines, selectedCategory, selectedCourseId]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
        <header className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400">
            <CalendarDays className="w-4 h-4" />
            <span>Class &amp; Exam Schedule</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            ক্লাস ও পরীক্ষার রুটিন (Academic Routine)
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            সকল ব্যাচের আপডেটেড ক্লাস রুটিন, লাইভ পরীক্ষার সময়সূচি এবং একাডেমিক নোটিশ এখান থেকে দেখুন ও ডাউনলোড করুন।
          </p>
        </header>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'ALL', label: 'সবগুলো' },
                { id: 'CLASS_ROUTINE', label: 'ক্লাস রুটিন' },
                { id: 'EXAM_ROUTINE', label: 'পরীক্ষার রুটিন' },
                { id: 'GENERAL', label: 'সাধারণ সময়সূচি' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedCategory(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                  selectedCategory === tab.id
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            aria-label="Filter routine by course"
            className="px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600"
          >
            <option value="ALL">সকল কোর্স / ব্যাচ</option>
            <option value="GENERAL">সব ব্যাচের সাধারণ রুটিন</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
          </div>
        ) : filteredRoutines.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-14 text-center space-y-2">
            <CalendarDays className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
            <h2 className="text-lg font-extrabold text-slate-800 dark:text-slate-100">
              এই ক্যাটাগরিতে এখনো কোনো রুটিন আপলোড করা হয়নি
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              নতুন রুটিন আপলোড হলে সাথে সাথে আপনার প্রোফাইল নোটিফিকেশনে জানিয়ে দেওয়া হবে।
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredRoutines.map((item) => (
              <article
                key={item.id}
                className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col shadow-sm hover:shadow-md transition-all"
              >
                {item.fileType === 'image' ? (
                  <div className="relative aspect-[16/10] bg-slate-100 dark:bg-slate-800 overflow-hidden group">
                    <img
                      src={item.fileUrl}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxItem(item)}
                      className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-slate-900/80 text-white text-xs font-bold flex items-center gap-1.5 backdrop-blur-sm hover:bg-blue-600 transition-colors"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      বড় করে দেখুন
                    </button>
                  </div>
                ) : (
                  <div className="aspect-[16/10] bg-gradient-to-br from-slate-900 to-blue-950 flex flex-col items-center justify-center p-6 text-center text-white gap-2">
                    <FileText className="w-12 h-12 text-blue-400" />
                    <span className="text-xs font-bold text-blue-200 truncate max-w-full">
                      {item.fileName}
                    </span>
                  </div>
                )}

                <div className="p-6 flex-1 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-black uppercase tracking-wider">
                      {CATEGORY_LABELS[item.category]}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                      {String(item.createdAt).slice(0, 10)}
                    </span>
                  </div>

                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                    {item.title}
                  </h2>

                  {item.courseTitle && (
                    <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                      ব্যাচ: {item.courseTitle}
                    </p>
                  )}

                  {item.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {item.description}
                    </p>
                  )}

                  <div className="mt-auto pt-3 flex items-center gap-2">
                    {item.fileType === 'image' && (
                      <button
                        type="button"
                        onClick={() => setLightboxItem(item)}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                      >
                        দেখুন
                      </button>
                    )}
                    <a
                      href={item.fileUrl}
                      download={item.fileName}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      ডাউনলোড
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {lightboxItem && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={() => setLightboxItem(null)}
            className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm"
          />
          <div className="relative z-10 max-w-4xl w-full bg-white dark:bg-slate-900 rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                {lightboxItem.title}
              </h3>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex justify-center max-h-[78vh] overflow-auto">
              <img
                src={lightboxItem.fileUrl}
                alt={lightboxItem.title}
                className="max-w-full h-auto rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
