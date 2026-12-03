import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  MoveRight,
  PlayCircle,
  Sparkles,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { loadCoursesSynced, loadEnrollmentCountsSynced } from '../../lib/catalogSync';
import {
  formatCourseCategoryBadge,
  getCourseFolderType,
  parseCoursePriceValue,
} from '../../lib/courseClassification';
import CoursePriceDisplay from '../course/CoursePriceDisplay';

interface SliderCourse {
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
  isRecentAnnounced?: boolean;
  createdAt?: string;
}

const fallbackGradients: Record<string, string> = {
  blue: 'from-slate-900 via-slate-900 to-blue-950',
  green: 'from-slate-900 via-slate-900 to-emerald-950',
  purple: 'from-slate-900 via-slate-900 to-indigo-950',
  orange: 'from-slate-900 via-slate-900 to-rose-950',
};

function getCourseCreatedRank(course: SliderCourse): number {
  if (course.createdAt) {
    const t = Date.parse(course.createdAt);
    if (Number.isFinite(t)) return t;
  }
  const match = String(course.id || '').match(/(\d{10,})/);
  if (match) {
    const n = Number(match[1]);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

export default function RecentCoursesSlider() {
  const [courses, setCourses] = useState<SliderCourse[]>([]);
  const [enrollmentCounts, setEnrollmentCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [isPaused, setIsPaused] = useState(false);
  const [bannerIndex, setBannerIndex] = useState(0);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    isDown: boolean;
    startX: number;
    scrollLeft: number;
    didDrag: boolean;
  }>({ isDown: false, startX: 0, scrollLeft: 0, didDrag: false });
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const sync = () => {
      loadCoursesSynced().then((list) => {
        if (!active) return;
        setCourses(Array.isArray(list) ? list : []);
        setLoading(false);
      });
      loadEnrollmentCountsSynced().then((counts) => {
        if (active) setEnrollmentCounts(counts);
      });
    };
    sync();
    window.addEventListener('uop-courses-updated', sync);
    return () => {
      active = false;
      window.removeEventListener('uop-courses-updated', sync);
    };
  }, []);

  const recentCourses = useMemo(() => {
    const explicitlyRecent = courses.filter((c) => c.isRecentAnnounced !== false);
    const pool = explicitlyRecent.length > 0 ? explicitlyRecent : courses;
    return [...pool].sort((a, b) => getCourseCreatedRank(b) - getCourseCreatedRank(a));
  }, [courses]);

  useEffect(() => {
    if (bannerIndex >= recentCourses.length && recentCourses.length > 0) {
      setBannerIndex(0);
    }
  }, [bannerIndex, recentCourses.length]);

  // Auto-advance the featured top announcement slide when not hovered
  useEffect(() => {
    if (isPaused || recentCourses.length <= 1) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setBannerIndex((prev) => (prev + 1) % recentCourses.length);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [isPaused, recentCourses.length]);

  const stepBanner = (direction: 'prev' | 'next') => {
    if (recentCourses.length === 0) return;
    setBannerIndex((prev) =>
      direction === 'next'
        ? (prev + 1) % recentCourses.length
        : (prev - 1 + recentCourses.length) % recentCourses.length
    );
  };

  const scrollStrip = (direction: 'prev' | 'next') => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.min(360, el.clientWidth * 0.85) + 20;
    if (direction === 'next') {
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 16;
      el.scrollTo({ left: atEnd ? 0 : el.scrollLeft + step, behavior: 'smooth' });
    } else {
      const atStart = el.scrollLeft <= 16;
      el.scrollTo({
        left: atStart ? el.scrollWidth : Math.max(0, el.scrollLeft - step),
        behavior: 'smooth',
      });
    }
  };

  const handleOpenCourse = (courseId: string) => {
    navigate(`/course/${courseId}`);
  };

  if (loading || recentCourses.length === 0) {
    return null;
  }

  const activeBanner = recentCourses[bannerIndex] || recentCourses[0];
  const activeBannerHasImage =
    Boolean(activeBanner?.imageUrl) && !brokenImages[`banner_${activeBanner.id}`];
  const activeEnrolledCount = enrollmentCounts[activeBanner.id] || 0;

  return (
    <section
      aria-label="Recent Announcements"
      className="bg-white dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800/80 pt-4 pb-12 sm:pt-5 sm:pb-14 px-2 sm:px-4 lg:px-6 transition-colors"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className="w-full max-w-[1440px] mx-auto space-y-9">
        {/* Top Full-Scale Responsive Hero Course Banner Carousel with Left/Right Arrow Controls */}
        <div className="relative w-full mx-auto rounded-2xl sm:rounded-3xl overflow-hidden bg-[#05060b] border border-slate-200/80 dark:border-slate-800 shadow-xl">
          <div
            onClick={() => handleOpenCourse(activeBanner.id)}
            className="relative w-full h-[230px] sm:h-[360px] md:h-[450px] lg:h-[530px] xl:h-[580px] cursor-pointer group overflow-hidden"
          >
            {activeBannerHasImage ? (
              <img
                src={activeBanner.imageUrl}
                alt={activeBanner.title}
                referrerPolicy="no-referrer"
                onError={() =>
                  setBrokenImages((prev) => ({
                    ...prev,
                    [`banner_${activeBanner.id}`]: true,
                  }))
                }
                className="relative z-10 w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.015]"
              />
            ) : (
              <div
                className={`w-full h-full bg-gradient-to-br ${
                  fallbackGradients[activeBanner.color] || 'from-slate-950 to-indigo-950'
                } flex flex-col items-center justify-center p-8 text-center`}
              >
                <PlayCircle className="w-14 h-14 text-rose-400 mb-3" />
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-400 mb-2">
                  Recent Announcement &middot; {formatCourseCategoryBadge(activeBanner.category)}
                </p>
                <h2 className="text-2xl sm:text-4xl font-extrabold text-white max-w-2xl leading-tight">
                  {activeBanner.title}
                </h2>
              </div>
            )}

            {/* Contrast Scrim & Course Action Footer */}
            <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/55 to-transparent pt-16 pb-9 px-5 sm:px-8 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="min-w-0 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-400 mb-1">
                  <span>Recent Announcement</span>
                  <span aria-hidden="true">&middot;</span>
                  <span className="text-slate-300 normal-case">
                    {formatCourseCategoryBadge(activeBanner.category)}
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <span className="inline-flex items-center gap-1 text-slate-200 tabular-nums normal-case">
                    <Users className="w-3.5 h-3.5 text-rose-400" />
                    {activeEnrolledCount} জন ভর্তি
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <CoursePriceDisplay
                    price={activeBanner.price}
                    originalPrice={activeBanner.originalPrice}
                    discountPercent={activeBanner.discountPercent}
                    courseType={activeBanner.courseType}
                    variant="banner"
                  />
                </div>
                <h1 className="text-lg sm:text-2xl md:text-3xl font-extrabold text-white tracking-tight truncate">
                  {activeBanner.title}
                </h1>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenCourse(activeBanner.id);
                }}
                className="self-start sm:self-auto px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-lg shadow-rose-600/30 whitespace-nowrap shrink-0"
              >
                <span>বিস্তারিত দেখুন</span>
                <MoveRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Left & Right Circular Navigation Arrows */}
          {recentCourses.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepBanner('prev');
                }}
                aria-label="Previous recent course"
                className="absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/65 hover:bg-black/90 text-white border border-white/25 backdrop-blur-sm flex items-center justify-center transition-all hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepBanner('next');
                }}
                aria-label="Next recent course"
                className="absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/65 hover:bg-black/90 text-white border border-white/25 backdrop-blur-sm flex items-center justify-center transition-all hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              {/* Bottom Center Slide Indicators */}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5">
                {recentCourses.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={`View recent course ${idx + 1}: ${c.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setBannerIndex(idx);
                    }}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === bannerIndex
                        ? 'w-7 bg-rose-500'
                        : 'w-4 bg-white/40 hover:bg-white/70'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Horizontal Scrollable 'Recent Announcements' Course Strip */}
        <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-2">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-600 dark:text-rose-400 mb-1 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Recent Announcements</span>
              </p>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                সাম্প্রতিক ঘোষিত ও নতুন কোর্সসমূহ
              </h2>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => scrollStrip('prev')}
                aria-label="Scroll recent courses left"
                className="w-10 h-10 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-rose-500 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollStrip('next')}
                aria-label="Scroll recent courses right"
                className="w-10 h-10 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-rose-500 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/courses')}
                className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white hover:bg-rose-600 dark:hover:bg-rose-600 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <span>সব কোর্স ({courses.length})</span>
                <MoveRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            ref={trackRef}
            onMouseDown={(e) => {
              const el = trackRef.current;
              if (!el) return;
              dragStateRef.current = {
                isDown: true,
                startX: e.pageX - el.offsetLeft,
                scrollLeft: el.scrollLeft,
                didDrag: false,
              };
            }}
            onMouseMove={(e) => {
              const el = trackRef.current;
              if (!el || !dragStateRef.current.isDown) return;
              const x = e.pageX - el.offsetLeft;
              const walk = x - dragStateRef.current.startX;
              if (Math.abs(walk) > 6) {
                dragStateRef.current.didDrag = true;
              }
              el.scrollLeft = dragStateRef.current.scrollLeft - walk;
            }}
            onMouseUp={() => {
              dragStateRef.current.isDown = false;
              window.setTimeout(() => {
                dragStateRef.current.didDrag = false;
              }, 80);
            }}
            onMouseLeave={() => {
              dragStateRef.current.isDown = false;
            }}
            className="flex gap-5 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-2 no-scrollbar cursor-grab active:cursor-grabbing"
          >
            {recentCourses.map((course, idx) => {
              const showImage = Boolean(course.imageUrl) && !brokenImages[course.id];
              const isFree =
                getCourseFolderType(course) === 'FREE' ||
                parseCoursePriceValue(course.price) === 0;
              const enrolledCount = enrollmentCounts[course.id] || 0;
              const isSelected = idx === bannerIndex;

              return (
                <article
                  key={course.id}
                  onClick={() => {
                    if (dragStateRef.current.didDrag) return;
                    handleOpenCourse(course.id);
                  }}
                  className={`snap-start shrink-0 w-[84%] sm:w-[325px] md:w-[345px] bg-white dark:bg-slate-900 rounded-2xl border overflow-hidden flex flex-col cursor-pointer transition-all group ${
                    isSelected
                      ? 'border-rose-500/70 shadow-md shadow-rose-500/10'
                      : 'border-slate-200 dark:border-slate-800 hover:border-rose-400 dark:hover:border-rose-600 hover:shadow-md'
                  }`}
                >
                  <div className="aspect-[16/10] w-full bg-slate-900 overflow-hidden border-b border-slate-100 dark:border-slate-800 relative">
                    {showImage ? (
                      <img
                        src={course.imageUrl}
                        alt={course.title}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [course.id]: true }))
                        }
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${
                          fallbackGradients[course.color] || 'from-slate-900 to-indigo-950'
                        } flex flex-col items-center justify-center p-5 text-center`}
                      >
                        <PlayCircle className="w-9 h-9 text-rose-400 mb-2" />
                        <span className="text-white font-bold text-base tracking-tight">
                          {formatCourseCategoryBadge(course.category)}
                        </span>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 via-black/25 to-transparent pointer-events-none" />
                    <span className="absolute bottom-2.5 left-3.5 text-[11px] font-bold text-white/95 tracking-wide">
                      {isFree ? 'FREE COURSE' : 'PAID COURSE'}
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                      <span className="text-rose-600 dark:text-rose-400 tracking-wide truncate">
                        {formatCourseCategoryBadge(course.category)}
                      </span>
                      <span aria-hidden="true">&middot;</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        {course.duration || 'Self-paced'}
                      </span>
                    </div>

                    <h3 className="font-extrabold text-slate-900 dark:text-slate-100 text-base sm:text-lg leading-snug line-clamp-2 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
                      {course.title}
                    </h3>

                    <div className="mt-3 flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 tabular-nums">
                      <Users className="w-3.5 h-3.5 text-rose-500" />
                      <span>{enrolledCount} জন ভর্তি</span>
                    </div>

                    <div className="mt-auto pt-4 mt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                      <CoursePriceDisplay
                        price={course.price}
                        originalPrice={course.originalPrice}
                        discountPercent={course.discountPercent}
                        courseType={course.courseType}
                        variant="card"
                      />
                      <span className="px-4 py-2 rounded-xl bg-rose-600 group-hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0">
                        <span>বিস্তারিত</span>
                        <MoveRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
