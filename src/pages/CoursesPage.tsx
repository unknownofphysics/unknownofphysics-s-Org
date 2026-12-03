import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import {
  Loader2,
  CheckCircle2,
  Clock,
  Star,
  ChevronRight,
  UserPlus,
  Search,
  PlayCircle,
  BookOpen,
  RotateCcw,
  Folder,
  FolderOpen,
  ArrowLeft,
  Users,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../components/auth/AuthProvider';
import PaymentModal from '../components/enrollment/PaymentModal';
import StudentAuthModal from '../components/auth/StudentAuthModal';
import {
  DEFAULT_SITE_SETTINGS,
  loadCoursesSynced,
  loadEnrollmentCountsSynced,
  loadSettingsSynced,
  safeSetLocal,
} from '../lib/catalogSync';
import {
  COURSE_CATEGORIES,
  CourseFolderType,
  formatCourseCategoryBadge,
  getCourseFolderType,
  resolveCourseCategoryId,
} from '../lib/courseClassification';
import CoursePriceDisplay from '../components/course/CoursePriceDisplay';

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
  description?: string;
  accessDurationDays?: number | null;
}

type ServerEnrollmentStatus = 'ACTIVE' | 'EXPIRED' | 'REFUNDED' | 'REVOKED';
type FolderView = 'ROOT' | CourseFolderType;

const fallbackGradients: Record<string, string> = {
  blue: 'from-slate-900 to-blue-900',
  green: 'from-slate-900 to-emerald-900',
  purple: 'from-slate-900 to-indigo-900',
  orange: 'from-slate-900 to-amber-900',
};

export default function CoursesPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [enrollmentCounts, setEnrollmentCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFolder, setActiveFolder] = useState<FolderView>('ROOT');
  const [activeCategory, setActiveCategory] = useState('ALL');
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [enrollmentStatusMap, setEnrollmentStatusMap] = useState<
    Record<string, ServerEnrollmentStatus>
  >({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);

  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();

  useEffect(() => {
    const paramCat = searchParams.get('category');
    if (paramCat) {
      const resolved = resolveCourseCategoryId(paramCat);
      if (resolved) {
        setActiveFolder('ALL' as any);
        setActiveCategory(resolved);
      }
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    const syncCourses = () => {
      loadCoursesSynced().then((list) => {
        if (!active) return;
        setCourses(list);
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

  const fetchUserStatus = useCallback(async () => {
    if (!user) {
      setEnrollmentStatusMap({});
      return;
    }

    try {
      const res = await fetch(
        `/api/payments/enrollments?userId=${encodeURIComponent(user.id)}&includeAll=true`
      );
      if (res.ok) {
        const data = await res.json();
        const statusMap: Record<string, ServerEnrollmentStatus> = {};
        const activeIds: string[] = [];
        if (Array.isArray(data.enrollments)) {
          for (const enr of data.enrollments) {
            if (enr.courseId && enr.status) {
              statusMap[enr.courseId] = enr.status;
              if (enr.status === 'ACTIVE') {
                activeIds.push(enr.courseId);
              }
            }
          }
        }
        setEnrollmentStatusMap(statusMap);
        safeSetLocal(`enrollments_${user.id}`, activeIds);
      }
    } catch {
      // ignore transient network failure
    }
  }, [user]);

  useEffect(() => {
    fetchUserStatus();
  }, [fetchUserStatus]);

  const freeCourses = useMemo(
    () => courses.filter((c) => getCourseFolderType(c) === 'FREE'),
    [courses]
  );

  const paidCourses = useMemo(
    () => courses.filter((c) => getCourseFolderType(c) === 'PAID'),
    [courses]
  );

  const folderScopedCourses = useMemo(() => {
    if (activeFolder === 'FREE') return freeCourses;
    if (activeFolder === 'PAID') return paidCourses;
    return courses;
  }, [activeFolder, freeCourses, paidCourses, courses]);

  const extraCategories = useMemo(() => {
    const set = new Set<string>();
    folderScopedCourses.forEach((c) => {
      if (c.category && !resolveCourseCategoryId(c.category)) {
        set.add(c.category.toUpperCase());
      }
    });
    return Array.from(set);
  }, [folderScopedCourses]);

  const categories = useMemo(() => {
    return ['ALL', ...COURSE_CATEGORIES.map((c) => c.id), ...extraCategories];
  }, [extraCategories]);

  const filteredCourses = useMemo(() => {
    return folderScopedCourses.filter((course) => {
      const isStandardCat = COURSE_CATEGORIES.some((c) => c.id === activeCategory);
      const matchesCat =
        activeCategory === 'ALL' ||
        (isStandardCat
          ? resolveCourseCategoryId(course.category) === activeCategory
          : (course.category || '').toUpperCase() === activeCategory);
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        course.title.toLowerCase().includes(q) ||
        (course.category || '').toLowerCase().includes(q) ||
        formatCourseCategoryBadge(course.category).toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [folderScopedCourses, activeCategory, searchQuery]);

  const handleOpenFolder = (folder: CourseFolderType | 'ALL', categoryId: string = 'ALL') => {
    setActiveFolder(folder as FolderView);
    setActiveCategory(categoryId);
    if (categoryId !== 'ALL') {
      setSearchParams({ category: categoryId });
    } else {
      setSearchParams({});
    }
  };

  const handleEnrollAction = async (course: Course) => {
    const status = enrollmentStatusMap[course.id];
    if (status === 'ACTIVE') {
      navigate(`/dashboard/courses/${course.id}`);
      return;
    }

    if (!user) {
      setIsAuthOpen(true);
      return;
    }

    const folderType = getCourseFolderType(course);
    if (folderType === 'PAID') {
      setSelectedCourse(course);
      setIsPaymentModalOpen(true);
      return;
    }

    // Free course: instant auto-enroll without admin approval
    setEnrollingId(course.id);
    try {
      await fetch('/api/payments/enroll-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          courseTitle: course.title,
          priceBdt: 0,
          mode: 'AUTO',
        }),
      });
    } catch {
      // ignore
    }

    await fetchUserStatus();
    setEnrollingId(null);
    navigate(`/dashboard/courses/${course.id}`);
  };

  const isSearchingFromRoot = activeFolder === 'ROOT' && searchQuery.trim().length > 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <header className="mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400 mb-1.5">
              Academic Catalog
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              Explore All Courses
            </h1>
            <p className="text-slate-600 dark:text-slate-400 text-sm mt-1.5 max-w-2xl">
              ফ্রি এবং পেইড কোর্সের জন্য আলাদা ফোল্ডার নির্বাচন করুন অথবা পছন্দের কোর্স খুঁজে নিন।
            </p>
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search courses..."
              className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>
        </header>

        {/* Folder Switcher Bar when inside a folder */}
        {activeFolder !== 'ROOT' && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setActiveFolder('ROOT');
                  setActiveCategory('ALL');
                  setSearchParams({});
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                সব ফোল্ডার
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-blue-600 dark:text-blue-400 font-extrabold">
                {activeFolder === 'FREE'
                  ? 'FREE COURSE'
                  : activeFolder === 'PAID'
                  ? 'PAID COURSE'
                  : activeCategory !== 'ALL'
                  ? formatCourseCategoryBadge(activeCategory)
                  : 'ALL COURSES'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => handleOpenFolder('FREE')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  activeFolder === 'FREE'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                FREE COURSE ({freeCourses.length})
              </button>
              <button
                type="button"
                onClick={() => handleOpenFolder('PAID')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  activeFolder === 'PAID'
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                PAID COURSE ({paidCourses.length})
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-24">
            <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
          </div>
        ) : activeFolder === 'ROOT' && !isSearchingFromRoot ? (
          /* Two Premium Primary Course Folders: FREE COURSE & PAID COURSE */
          <section aria-label="Course folders" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Folder 1: FREE COURSE */}
              <button
                type="button"
                onClick={() => handleOpenFolder('FREE')}
                className="relative overflow-hidden text-left bg-gradient-to-br from-emerald-50/75 via-white to-white dark:from-emerald-950/35 dark:via-slate-900 dark:to-slate-900 rounded-3xl border border-emerald-200/80 dark:border-emerald-900/60 p-6 sm:p-7 hover:border-emerald-500 dark:hover:border-emerald-500 shadow-sm hover:shadow-xl hover:shadow-emerald-500/10 transition-all group flex flex-col justify-between gap-5"
              >
                <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-400 via-teal-500 to-emerald-600" />
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 border border-emerald-200/90 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 overflow-hidden shadow-sm group-hover:scale-105 transition-transform">
                    {siteSettings.freeFolderLogoUrl ? (
                      <img
                        src={siteSettings.freeFolderLogoUrl}
                        alt="FREE COURSE Logo"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Folder className="w-7 h-7" />
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    <span>Open Access</span>
                    <ChevronRight className="w-5 h-5 text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-600 dark:text-emerald-400">
                    Foundation &amp; Open Library
                  </p>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                    FREE COURSE
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    বিনামূল্যে সকল ফ্রি কোর্স, ভিডিও লেকচার, নোট ও প্র্যাকটিস এক্সাম এখানে পাবেন।
                  </p>
                </div>

                <div className="pt-4 border-t border-emerald-100/80 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                  <span>{freeCourses.length} টি ফ্রি কোর্স</span>
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <FolderOpen className="w-4 h-4" />
                    ফোল্ডার খুলুন
                  </span>
                </div>
              </button>

              {/* Folder 2: PAID COURSE */}
              <button
                type="button"
                onClick={() => handleOpenFolder('PAID')}
                className="relative overflow-hidden text-left bg-gradient-to-br from-blue-50/80 via-white to-white dark:from-blue-950/40 dark:via-slate-900 dark:to-slate-900 rounded-3xl border border-blue-200/80 dark:border-blue-900/60 p-6 sm:p-7 hover:border-blue-500 dark:hover:border-blue-500 shadow-sm hover:shadow-xl hover:shadow-blue-500/10 transition-all group flex flex-col justify-between gap-5"
              >
                <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-blue-500 via-indigo-500 to-blue-700" />
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 border border-blue-200/90 dark:border-blue-800/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 overflow-hidden shadow-sm group-hover:scale-105 transition-transform">
                    {siteSettings.paidFolderLogoUrl ? (
                      <img
                        src={siteSettings.paidFolderLogoUrl}
                        alt="PAID COURSE Logo"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Folder className="w-7 h-7" />
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                    <span>Premium Batch</span>
                    <ChevronRight className="w-5 h-5 text-blue-600 dark:text-blue-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                    Structured Academic &amp; Admission
                  </p>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    PAID COURSE
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    সকল প্রিমিয়াম পেইড কোর্স, বিষয় ও অধ্যায়ভিত্তিক ক্লাস এবং লাইভ পরীক্ষা।
                  </p>
                </div>

                <div className="pt-4 border-t border-blue-100/80 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                  <span>{paidCourses.length} টি পেইড কোর্স</span>
                  <span className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400">
                    <FolderOpen className="w-4 h-4" />
                    ফোল্ডার খুলুন
                  </span>
                </div>
              </button>
            </div>

            {/* 5 Square Bilingual Class Category Folders on /courses */}
            <div className="pt-4">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                    Course Categories (Class Six – HSC Science)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    শ্রেণি অনুযায়ী স্কয়ার ফোল্ডারে ক্লিক করে সরাসরি কোর্স দেখুন ও এনরোল করুন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenFolder('ALL', 'ALL')}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  সবগুলো একসাথে ({courses.length})
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {COURSE_CATEGORIES.map((cat) => {
                  const logoUrl = String(siteSettings.categoryLogos?.[cat.id] || '').trim();
                  const showLogo = Boolean(logoUrl) && !brokenImages[`cat_root_${cat.id}`];
                  const count = courses.filter(
                    (c) => resolveCourseCategoryId(c.category) === cat.id
                  ).length;

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleOpenFolder('ALL', cat.id)}
                      className="relative aspect-square rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 flex flex-col justify-between text-left transition-all shadow-xs hover:shadow-md group overflow-hidden"
                    >
                      <div
                        aria-hidden="true"
                        className={`absolute inset-x-0 top-0 h-1 z-10 bg-gradient-to-r ${cat.accentGradient}`}
                      />
                      <div className="px-3 sm:px-3.5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 shrink-0 bg-white/95 dark:bg-slate-900/95">
                        <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 dark:text-white leading-snug text-left">
                          {cat.enLabel}
                        </span>
                        <span className={`text-[11px] sm:text-xs font-extrabold leading-snug text-right ${cat.textColor}`}>
                          {cat.bnLabel}
                        </span>
                      </div>

                      <div className="flex-1 w-full min-h-0 flex items-center justify-center overflow-hidden bg-white dark:bg-slate-950/40">
                        {showLogo ? (
                          <img
                            src={logoUrl}
                            alt={`${cat.enLabel} logo`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => ({
                                ...prev,
                                [`cat_root_${cat.id}`]: true,
                              }))
                            }
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                          />
                        ) : (
                          <div className="w-full h-full rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                            <Folder className={`w-12 h-12 sm:w-14 sm:h-14 ${cat.textColor}`} />
                          </div>
                        )}
                      </div>

                      <div className="px-3 sm:px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums shrink-0 bg-white/95 dark:bg-slate-900/95">
                        <span>{count} টি কোর্স</span>
                        <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        ) : (
          <>
            {/* Category Filter Tabs inside opened folder */}
            {categories.length > 2 && (
              <div className="flex flex-wrap items-center gap-2 mb-8">
                {categories.map((cat) => {
                  const meta = COURSE_CATEGORIES.find((c) => c.id === cat);
                  const label =
                    cat === 'ALL'
                      ? 'All Classes'
                      : meta
                      ? `${meta.enLabel} · ${meta.bnLabel}`
                      : cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        activeCategory === cat
                          ? 'bg-slate-900 dark:bg-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {filteredCourses.length === 0 ? (
              <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 px-6">
                <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <p className="text-slate-700 dark:text-slate-200 font-bold mb-1">
                  {activeFolder === 'FREE'
                    ? 'FREE COURSE ফোল্ডারে এখনো কোনো ফ্রি কোর্স যোগ করা হয়নি'
                    : activeFolder === 'PAID'
                    ? 'PAID COURSE ফোল্ডারে এখনো কোনো পেইড কোর্স পাওয়া যায়নি'
                    : 'No matching courses found'}
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
                  {searchQuery
                    ? 'Try clearing your search filter.'
                    : 'অন্য ফোল্ডার দেখতে নিচের বাটনে ক্লিক করুন।'}
                </p>
                {activeFolder !== 'ROOT' && (
                  <button
                    type="button"
                    onClick={() => handleOpenFolder(activeFolder === 'FREE' ? 'PAID' : 'FREE')}
                    className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold hover:bg-blue-600 transition-colors"
                  >
                    {activeFolder === 'FREE' ? 'PAID COURSE ফোল্ডার দেখুন' : 'FREE COURSE ফোল্ডার দেখুন'}
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredCourses.map((course) => {
                  const status = enrollmentStatusMap[course.id];
                  const isEnrolled = status === 'ACTIVE';
                  const isExpiredOrRevoked =
                    status === 'EXPIRED' || status === 'REFUNDED' || status === 'REVOKED';
                  const showImage = Boolean(course.imageUrl) && !brokenImages[course.id];
                  const folderType = getCourseFolderType(course);
                  const enrolledCount = enrollmentCounts[course.id] || 0;

                  return (
                    <article
                      key={course.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col group hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-md transition-all relative"
                    >
                      {enrollingId === course.id && (
                        <div className="absolute inset-0 bg-white/85 dark:bg-slate-950/85 backdrop-blur-sm z-10 flex flex-col items-center justify-center">
                          <Loader2 className="w-9 h-9 text-blue-600 animate-spin mb-2" />
                          <span className="text-xs font-bold uppercase tracking-widest text-slate-900 dark:text-slate-100">
                            Enrolling...
                          </span>
                        </div>
                      )}

                      <div
                        onClick={() => handleEnrollAction(course)}
                        className="aspect-[4/3] w-full bg-slate-900 overflow-hidden border-b border-slate-100 dark:border-slate-800 cursor-pointer relative"
                      >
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
                              fallbackGradients[course.color] || 'from-slate-900 to-blue-900'
                            } flex flex-col items-center justify-center p-6 text-center`}
                          >
                            <PlayCircle className="w-10 h-10 text-blue-300 mb-2" />
                            <span className="text-white font-bold text-lg tracking-tight">
                              {formatCourseCategoryBadge(course.category)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-5 flex-1 flex flex-col">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-blue-600 dark:text-blue-400 tracking-wide truncate">
                              {formatCourseCategoryBadge(course.category)}
                            </span>
                            <span aria-hidden="true">&middot;</span>
                            <span
                              className={
                                folderType === 'FREE'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                  : 'text-slate-600 dark:text-slate-300 font-bold'
                              }
                            >
                              {folderType === 'FREE' ? 'FREE COURSE' : 'PAID COURSE'}
                            </span>
                            <span aria-hidden="true">&middot;</span>
                            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                              <Star className="w-3.5 h-3.5 fill-current" />
                              ৪.৯
                            </span>
                          </div>

                          {status === 'ACTIVE' && (
                            <span className="text-emerald-600 dark:text-emerald-400 text-[11px] font-bold shrink-0">
                              সক্রিয়
                            </span>
                          )}
                          {status === 'EXPIRED' && (
                            <span className="text-amber-600 dark:text-amber-400 text-[11px] font-bold shrink-0">
                              মেয়াদোত্তীর্ণ
                            </span>
                          )}
                          {status === 'REFUNDED' && (
                            <span className="text-red-600 dark:text-red-400 text-[11px] font-bold shrink-0">
                              রিফান্ডকৃত
                            </span>
                          )}
                          {status === 'REVOKED' && (
                            <span className="text-red-600 dark:text-red-400 text-[11px] font-bold shrink-0">
                              বাতিলকৃত
                            </span>
                          )}
                        </div>

                        <h2
                          onClick={() => handleEnrollAction(course)}
                          className="font-bold text-slate-900 dark:text-slate-100 text-lg leading-snug mb-2 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors cursor-pointer line-clamp-2"
                        >
                          {course.title}
                        </h2>

                        {course.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mb-4 leading-relaxed">
                            {course.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-3 mt-auto pt-4 border-t border-slate-100 dark:border-slate-800">
                          <div className="space-y-1">
                            <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5 tabular-nums">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              {course.duration || 'Self-paced'}
                            </span>
                            <span className="text-xs text-slate-600 dark:text-slate-300 font-bold flex items-center gap-1.5 tabular-nums">
                              <Users className="w-3.5 h-3.5 text-blue-500" />
                              {enrolledCount} জন ভর্তি
                            </span>
                          </div>
                          <div className="text-right">
                            <CoursePriceDisplay
                              price={course.price}
                              originalPrice={course.originalPrice}
                              discountPercent={course.discountPercent}
                              courseType={course.courseType}
                              variant="card"
                            />
                          </div>
                        </div>

                        <div className="mt-4">
                          {isEnrolled ? (
                            <button
                              onClick={() => navigate(`/dashboard/courses/${course.id}`)}
                              className="w-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-950 transition-colors"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Enter Classroom</span>
                            </button>
                          ) : isExpiredOrRevoked ? (
                            <button
                              onClick={() => handleEnrollAction(course)}
                              className="w-full bg-amber-600 text-white py-3 rounded-xl text-sm font-semibold hover:bg-amber-700 transition-colors flex items-center justify-center gap-2"
                            >
                              <RotateCcw className="w-4 h-4" />
                              <span>পুনরায় এনরোল করুন (Re-enroll)</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => handleEnrollAction(course)}
                              className="w-full bg-slate-900 dark:bg-blue-600 text-white py-3 rounded-xl text-sm font-semibold hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors flex items-center justify-center gap-2"
                            >
                              {user ? (
                                <>
                                  <span>{folderType === 'FREE' ? 'Free Enroll' : 'Enroll Now'}</span>
                                  <ChevronRight className="w-4 h-4" />
                                </>
                              ) : (
                                <>
                                  <UserPlus className="w-4 h-4" />
                                  <span>Sign In &amp; Enroll</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <Footer />

      <StudentAuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />

      {selectedCourse && (
        <PaymentModal
          isOpen={isPaymentModalOpen}
          onClose={() => setIsPaymentModalOpen(false)}
          course={{
            id: selectedCourse.id,
            title: selectedCourse.title,
            price: selectedCourse.price,
            accessDurationDays: selectedCourse.accessDurationDays,
          }}
          onSuccess={async () => {
            setIsPaymentModalOpen(false);
            await fetchUserStatus();
            navigate(`/dashboard/courses/${selectedCourse.id}`);
          }}
        />
      )}
    </div>
  );
}
