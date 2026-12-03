import React, { useState, useEffect, useMemo } from 'react';
import {
  Clock,
  MoveRight,
  Loader2,
  PlayCircle,
  BookOpen,
  Folder,
  FolderOpen,
  ChevronRight,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  DEFAULT_SITE_SETTINGS,
  loadCoursesSynced,
  loadEnrollmentCountsSynced,
  loadSettingsSynced,
} from '../../lib/catalogSync';
import {
  COURSE_CATEGORIES,
  CourseFolderType,
  formatCourseCategoryBadge,
  getCourseFolderType,
  parseCoursePriceValue,
  resolveCourseCategoryId,
} from '../../lib/courseClassification';
import CoursePriceDisplay from '../course/CoursePriceDisplay';

interface Course {
  id: string;
  title: string;
  category: string;
  duration: string;
  price: string;
  originalPrice?: string;
  discountPercent?: number | null;
  courseType?: 'FREE' | 'PAID';
  color: string;
  imageUrl?: string;
}

const fallbackGradients: Record<string, string> = {
  blue: 'from-slate-900 to-blue-950',
  green: 'from-slate-900 to-emerald-950',
  purple: 'from-slate-900 to-indigo-950',
  orange: 'from-slate-900 to-rose-950',
};

export default function FeaturedCourses() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [enrollmentCounts, setEnrollmentCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<'ALL' | CourseFolderType | string>('ALL');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const syncCourses = () => {
      loadCoursesSynced().then((list) => {
        if (!active) return;
        setCourses(Array.isArray(list) ? list : []);
        setLoading(false);
      });
      loadEnrollmentCountsSynced().then((counts) => {
        if (active) setEnrollmentCounts(counts);
      });
    };
    const syncSettings = () => {
      loadSettingsSynced().then((settings) => {
        if (active && settings) {
          setSiteSettings({ ...DEFAULT_SITE_SETTINGS, ...settings });
        }
      });
    };
    syncCourses();
    syncSettings();
    window.addEventListener('uop-courses-updated', syncCourses);
    window.addEventListener('uop-settings-updated', syncSettings);
    return () => {
      active = false;
      window.removeEventListener('uop-courses-updated', syncCourses);
      window.removeEventListener('uop-settings-updated', syncSettings);
    };
  }, []);

  const freeCourses = useMemo(
    () => courses.filter((c) => getCourseFolderType(c) === 'FREE'),
    [courses]
  );

  const paidCourses = useMemo(
    () => courses.filter((c) => getCourseFolderType(c) === 'PAID'),
    [courses]
  );

  const extraCategories = useMemo(() => {
    const set = new Set<string>();
    courses.forEach((c) => {
      const cat = String(c.category || '').trim();
      if (cat && !resolveCourseCategoryId(cat)) set.add(cat);
    });
    return Array.from(set).slice(0, 3);
  }, [courses]);

  const visibleCourses = useMemo(() => {
    if (activeFilter === 'FREE') return freeCourses;
    if (activeFilter === 'PAID') return paidCourses;
    if (activeFilter === 'ALL') return courses;
    if (COURSE_CATEGORIES.some((cat) => cat.id === activeFilter)) {
      return courses.filter((c) => resolveCourseCategoryId(c.category) === activeFilter);
    }
    return courses.filter(
      (c) => String(c.category || '').trim().toLowerCase() === activeFilter.toLowerCase()
    );
  }, [activeFilter, courses, freeCourses, paidCourses]);

  return (
    <section
      id="featured-courses"
      className="bg-slate-50/80 dark:bg-slate-950 py-14 sm:py-18 px-4 sm:px-6 lg:px-8 border-b border-slate-200/80 dark:border-slate-800/80 transition-colors"
    >
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end mb-8 gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-600 dark:text-rose-400 mb-1.5">
              Curated Curriculum
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              সকল ব্যাচ ও জনপ্রিয় কোর্সসমূহ
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm mt-1.5 font-medium">
              ক্যাটাগরি বা ফোল্ডার নির্বাচন করে পছন্দের কোর্সে সরাসরি প্রবেশ করুন
            </p>
          </div>
          <button
            onClick={() => navigate('/courses')}
            className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 text-sm font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <span>সবগুলো দেখুন ({courses.length})</span>
            <MoveRight className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-9 h-9 text-rose-600 animate-spin" />
          </div>
        ) : (
          <div className="space-y-8">
            {/* Two Premium Course Folders: FREE COURSE & PAID COURSE */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <button
                type="button"
                onClick={() =>
                  setActiveFilter((prev) => (prev === 'FREE' ? 'ALL' : 'FREE'))
                }
                className={`relative overflow-hidden text-left rounded-2xl border p-5 sm:p-6 transition-all flex items-center justify-between gap-4 group ${
                  activeFilter === 'FREE'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 border-emerald-500 text-white shadow-lg shadow-emerald-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white hover:border-emerald-500 shadow-xs'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 overflow-hidden border ${
                      activeFilter === 'FREE'
                        ? 'bg-white/15 border-white/25 text-white'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {siteSettings.freeFolderLogoUrl ? (
                      <img
                        src={siteSettings.freeFolderLogoUrl}
                        alt="FREE COURSE Logo"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : activeFilter === 'FREE' ? (
                      <FolderOpen className="w-6 h-6" />
                    ) : (
                      <Folder className="w-6 h-6" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
                      FREE COURSE
                    </h3>
                    <p
                      className={`text-xs mt-0.5 tabular-nums truncate ${
                        activeFilter === 'FREE'
                          ? 'text-emerald-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {freeCourses.length} টি ফ্রি কোর্স · ক্লিক করে ফিল্টার করুন
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveFilter((prev) => (prev === 'PAID' ? 'ALL' : 'PAID'))
                }
                className={`relative overflow-hidden text-left rounded-2xl border p-5 sm:p-6 transition-all flex items-center justify-between gap-4 group ${
                  activeFilter === 'PAID'
                    ? 'bg-gradient-to-r from-rose-600 to-pink-600 border-rose-500 text-white shadow-lg shadow-rose-500/20'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white hover:border-rose-500 shadow-xs'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 overflow-hidden border ${
                      activeFilter === 'PAID'
                        ? 'bg-white/15 border-white/25 text-white'
                        : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {siteSettings.paidFolderLogoUrl ? (
                      <img
                        src={siteSettings.paidFolderLogoUrl}
                        alt="PAID COURSE Logo"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : activeFilter === 'PAID' ? (
                      <FolderOpen className="w-6 h-6" />
                    ) : (
                      <Folder className="w-6 h-6" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
                      PAID COURSE
                    </h3>
                    <p
                      className={`text-xs mt-0.5 tabular-nums truncate ${
                        activeFilter === 'PAID'
                          ? 'text-rose-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {paidCourses.length} টি পেইড কোর্স · ক্লিক করে ফিল্টার করুন
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>

            {/* Interactive Segmented Category Filter Bar */}
            <div className="flex justify-center">
              <div className="inline-flex flex-wrap items-center justify-center gap-1.5 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                {[
                  { id: 'ALL', label: `সব কোর্স (${courses.length})` },
                  { id: 'PAID', label: `পেইড ব্যাচ (${paidCourses.length})` },
                  { id: 'FREE', label: `ফ্রি কোর্স (${freeCourses.length})` },
                  ...COURSE_CATEGORIES.map((cat) => ({
                    id: cat.id,
                    label: `${cat.enLabel} · ${cat.bnLabel}`,
                  })),
                  ...extraCategories.map((cat) => ({ id: cat, label: cat })),
                ].map((tab) => {
                  const active = activeFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveFilter(tab.id)}
                      className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Always-Visible 3-Column Premium Course Grid */}
            {visibleCourses.length === 0 ? (
              <div className="text-center py-14 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <p className="text-slate-600 dark:text-slate-300 font-semibold text-sm">
                  এই ক্যাটাগরিতে এখনো কোনো কোর্স যোগ করা হয়নি।
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {visibleCourses.map((course) => {
                  const showImage = Boolean(course.imageUrl) && !brokenImages[course.id];
                  const isFree =
                    getCourseFolderType(course) === 'FREE' ||
                    parseCoursePriceValue(course.price) === 0;
                  const enrolledCount = enrollmentCounts[course.id] || 0;

                  return (
                    <article
                      key={course.id}
                      onClick={() => navigate(`/course/${course.id}`)}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col cursor-pointer hover:border-rose-500/70 dark:hover:border-rose-500/60 hover:shadow-lg hover:shadow-slate-200/50 dark:hover:shadow-black/30 transition-all group"
                    >
                      <div className="aspect-[16/10] w-full bg-slate-900 overflow-hidden border-b border-slate-100 dark:border-slate-800 relative">
                        {showImage ? (
                          <img
                            src={course.imageUrl}
                            alt={course.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [course.id]: true }))
                            }
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        ) : (
                          <div
                            className={`w-full h-full bg-gradient-to-br ${
                              fallbackGradients[course.color] || 'from-slate-900 to-indigo-950'
                            } flex flex-col items-center justify-center p-6 text-center`}
                          >
                            <PlayCircle className="w-10 h-10 text-rose-400 mb-2" />
                            <span className="text-white font-bold text-lg tracking-tight">
                              {formatCourseCategoryBadge(course.category)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-5 flex-1 flex flex-col">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                          <span className="text-rose-600 dark:text-rose-400 tracking-wide truncate">
                            {formatCourseCategoryBadge(course.category)}
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span className={isFree ? 'text-emerald-600 dark:text-emerald-400 font-bold' : ''}>
                            {isFree ? 'FREE COURSE' : 'PAID COURSE'}
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3.5 h-3.5" />
                            {course.duration || 'Self-paced'}
                          </span>
                        </div>

                        <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-lg leading-snug mb-3 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors line-clamp-2">
                          {course.title}
                        </h3>

                        <div className="mb-4 flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 tabular-nums">
                          <Users className="w-3.5 h-3.5 text-rose-500" />
                          <span>{enrolledCount} জন ভর্তি</span>
                        </div>

                        <div className="mt-auto pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                          <CoursePriceDisplay
                            price={course.price}
                            originalPrice={course.originalPrice}
                            discountPercent={course.discountPercent}
                            courseType={course.courseType}
                            variant="card"
                          />

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/course/${course.id}`);
                            }}
                            className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap shrink-0"
                          >
                            <span>বিস্তারিত</span>
                            <MoveRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
