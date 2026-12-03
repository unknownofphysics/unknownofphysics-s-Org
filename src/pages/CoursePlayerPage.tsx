import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../components/auth/AuthProvider';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import PaymentModal from '../components/enrollment/PaymentModal';
import StudentAuthModal from '../components/auth/StudentAuthModal';
import CourseVideoPlayer, {
  PlayerLesson,
} from '../components/player/CourseVideoPlayer';
import CourseExamSection from '../components/course/CourseExamSection';
import CoursePerformanceSection from '../components/course/CoursePerformanceSection';
import CourseGroupAccessCard, {
  CourseGroupAccessData,
} from '../components/enrollment/CourseGroupAccessCard';
import CoursePriceDisplay from '../components/course/CoursePriceDisplay';
import {
  PlayCircle,
  Lock,
  Loader2,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  CheckCircle,
  Plus,
  Clock,
  AlertTriangle,
  SkipForward,
  FileText,
  Download,
  RotateCcw,
  ShieldAlert,
  BookMarked,
  FolderOpen,
  Video,
  ClipboardCheck,
  BarChart3,
  Upload,
  ExternalLink,
  StickyNote,
  Film,
  KeyRound,
  ChevronDown,
  ChevronLeft,
  Search,
  BookOpen,
} from 'lucide-react';
import { MOCK_LESSONS } from '../data/mockData';
import { loadCoursesSynced, safeJsonParse, safeSetLocal } from '../lib/catalogSync';
import { parseCoursePriceValue } from '../lib/courseClassification';

interface Course {
  id: string;
  title: string;
  category: string;
  price?: string;
  originalPrice?: string;
  discountPercent?: number | null;
  accessDurationDays?: number | null;
}

interface Subject {
  id: string;
  course_id: string;
  title: string;
  description?: string;
  order_index: number;
}

interface Chapter {
  id: string;
  course_id?: string;
  subject_id?: string;
  title: string;
  order_index: number;
}

interface Lesson extends PlayerLesson {
  videoFile?: string;
  subject_id?: string;
  chapter_id?: string;
}

interface CourseMaterial {
  id: string;
  course_id?: string;
  lesson_id?: string;
  title: string;
  file_url?: string;
  source: 'upload' | 'url';
  downloadUrl?: string;
  mime_type?: string;
}

interface ExtraItem {
  id: string;
  course_id: string;
  title: string;
  type: 'video' | 'pdf' | 'link' | 'note';
  url?: string;
  video_source?: 'url' | 'upload';
  mime_type?: string;
  mimeType?: string;
  duration?: string;
  description?: string;
  created_at?: string;
  fileExists?: boolean;
  streamUrl?: string;
  downloadUrl?: string;
}

type AccessStatusType =
  | 'ACTIVE'
  | 'EXPIRED'
  | 'REFUNDED'
  | 'REVOKED'
  | 'NOT_ENROLLED'
  | 'UNAUTHENTICATED';

interface AccessStatusMeta {
  status: AccessStatusType;
  message: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
}

type ClassroomSectionTab = 'CLASSES' | 'EXAMS' | 'EXTRA' | 'PERFORMANCE';

const GENERAL_SUBJECT_ID = '__general_subject__';
const GENERAL_CHAPTER_ID = '__general_chapter__';

function formatBengaliDate(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('bn-BD', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return String(iso).slice(0, 10);
  }
}

export default function CoursePlayerPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const { user, isAdmin, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [course, setCourse] = useState<Course | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [materials, setMaterials] = useState<CourseMaterial[]>([]);
  const [extras, setExtras] = useState<ExtraItem[]>([]);
  const [selectedExtraVideo, setSelectedExtraVideo] = useState<ExtraItem | null>(null);

  // Section tabs: Classes vs Exams vs EXTRA vs Performance
  const [activeSection, setActiveSection] = useState<ClassroomSectionTab>('CLASSES');

  // Physics Hunters Class Section: Subject filter, searchable accordion & direct player
  const [subjectFilterId, setSubjectFilterId] = useState<string>('ALL');
  const [classSearchQuery, setClassSearchQuery] = useState<string>('');
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [currentLesson, setCurrentLesson] = useState<Lesson | null>(null);

  const [isEnrolled, setIsEnrolled] = useState(false);
  const [accessMeta, setAccessMeta] = useState<AccessStatusMeta>({
    status: 'NOT_ENROLLED',
    message: '',
    expiresAt: null,
    revokedAt: null,
    revocationReason: null,
  });
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<Record<string, boolean>>({});

  const [enrolling, setEnrolling] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [lockedClassCount, setLockedClassCount] = useState(0);
  const [groupAccess, setGroupAccess] = useState<CourseGroupAccessData | null>(null);
  const [showGroupPanel, setShowGroupPanel] = useState(false);

  // Admin quick class-note PDF upload directly inside Class Section
  const [showQuickPdfUpload, setShowQuickPdfUpload] = useState(false);
  const [quickPdfTitle, setQuickPdfTitle] = useState('');
  const [quickPdfUploading, setQuickPdfUploading] = useState(false);
  const [quickPdfFeedback, setQuickPdfFeedback] = useState<string | null>(null);

  const checkEnrollmentAndFetchData = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);

    try {
      const allCourses: Course[] = await loadCoursesSynced();
      const courseData = allCourses.find((c) => c.id === courseId);
      if (courseData) {
        setCourse(courseData);
      } else {
        setCourse({ id: courseId, title: 'Course Classroom', category: 'COURSE' });
      }

      if (!user) {
        try {
          const countRes = await fetch(
            `/api/courses/${encodeURIComponent(courseId)}/curriculum`
          );
          if (countRes.ok) {
            const countJson = await countRes.json();
            setLockedClassCount(Number(countJson.lessonCount || 0));
          }
        } catch {
          const localLessons = safeJsonParse<any[]>(
            localStorage.getItem('restored_lessons'),
            MOCK_LESSONS
          );
          setLockedClassCount(
            localLessons.filter((l: any) => l.course_id === courseId).length
          );
        }

        setIsEnrolled(false);
        setAccessMeta({
          status: 'UNAUTHENTICATED',
          message: 'কোর্সটি দেখার জন্য অনুগ্রহ করে লগইন করুন।',
          expiresAt: null,
          revokedAt: null,
          revocationReason: null,
        });
        setSubjects([]);
        setChapters([]);
        setLessons([]);
        setMaterials([]);
        setExtras([]);
        setSelectedExtraVideo(null);
        setCurrentLesson(null);
        setLoading(false);
        return;
      }

      const currRes = await fetch(
        `/api/courses/${encodeURIComponent(courseId)}/curriculum?userId=${encodeURIComponent(
          user.id
        )}`,
        { cache: 'no-store' }
      );

      if (!currRes.ok) {
        setIsEnrolled(false);
        setSubjects([]);
        setChapters([]);
        setLessons([]);
        setMaterials([]);
        setExtras([]);
        setSelectedExtraVideo(null);
        setCurrentLesson(null);
        setLoading(false);
        return;
      }

      const currData = await currRes.json();
      setLockedClassCount(Number(currData.lessonCount || 0));

      if (!currData.enrolled || currData.accessStatus !== 'ACTIVE') {
        const enrollList = safeJsonParse<string[]>(
          localStorage.getItem(`enrollments_${user.id}`),
          []
        );
        if (enrollList.includes(courseId)) {
          safeSetLocal(
            `enrollments_${user.id}`,
            enrollList.filter((id) => id !== courseId)
          );
        }

        setIsEnrolled(false);
        setAccessMeta({
          status: (currData.accessStatus as AccessStatusType) || 'NOT_ENROLLED',
          message: currData.message || '',
          expiresAt: currData.expiresAt || null,
          revokedAt: currData.revokedAt || null,
          revocationReason: currData.revocationReason || null,
        });
        setSubjects([]);
        setChapters([]);
        setLessons([]);
        setMaterials([]);
        setExtras([]);
        setSelectedExtraVideo(null);
        setCurrentLesson(null);
        setGroupAccess(null);
        setLoading(false);
        return;
      }

      setIsEnrolled(true);
      setGroupAccess(currData.groupAccess || null);
      setAccessMeta({
        status: 'ACTIVE',
        message: 'Access granted',
        expiresAt: currData.expiresAt || null,
        revokedAt: null,
        revocationReason: null,
      });

      const localProgress = safeJsonParse<Record<string, boolean>>(
        localStorage.getItem(`progress_${user.id}_${courseId}`),
        {}
      );
      const localCompletedIds = Object.entries(localProgress)
        .filter(([, done]) => Boolean(done))
        .map(([lid]) => lid);

      let mergedProgress: Record<string, boolean> = { ...localProgress };
      try {
        const progRes = await fetch(
          `/api/courses/progress?userId=${encodeURIComponent(user.id)}`,
          { cache: 'no-store' }
        );
        if (progRes.ok) {
          const progData = await progRes.json();
          const serverIds: string[] = Array.isArray(
            progData?.progressByCourse?.[courseId]?.completedLessonIds
          )
            ? progData.progressByCourse[courseId].completedLessonIds
            : [];
          for (const lid of serverIds) {
            mergedProgress[lid] = true;
          }
          const serverSet = new Set(serverIds);
          const missingOnServer = localCompletedIds.filter((lid) => !serverSet.has(lid));
          if (missingOnServer.length > 0) {
            fetch(`/api/courses/${encodeURIComponent(courseId)}/progress`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                userId: user.id,
                completedLessonIds: missingOnServer,
              }),
            }).catch(() => {});
          }
          safeSetLocal(`progress_${user.id}_${courseId}`, mergedProgress);
        }
      } catch {
        // retain local progress on network failure
      }
      setProgress(mergedProgress);

      const serverSubjects: Subject[] = Array.isArray(currData.subjects)
        ? currData.subjects
        : [];
      const serverChapters: Chapter[] = Array.isArray(currData.chapters)
        ? currData.chapters
        : [];
      const serverLessons: any[] = Array.isArray(currData.lessons) ? currData.lessons : [];
      const serverMaterials: CourseMaterial[] = Array.isArray(currData.materials)
        ? currData.materials
        : [];

      setSubjects(
        serverSubjects
          .filter((s) => s.course_id === courseId)
          .sort((a, b) => (a.order_index || 0) - (b.order_index || 0))
      );

      const courseChapters = serverChapters
        .filter((c: any) => c.course_id === courseId)
        .sort((a: any, b: any) => (a.order_index || 0) - (b.order_index || 0));
      setChapters(courseChapters);

      const courseLessons: Lesson[] = serverLessons
        .filter((l: any) => l.course_id === courseId)
        .sort((a: any, b: any) => (a.order_index || 0) - (b.order_index || 0))
        .map((l: any, idx: number) => ({
          ...l,
          order_index:
            typeof l.order_index === 'number' && l.order_index > 0
              ? l.order_index
              : idx + 1,
          videoUrl: l.streamUrl || l.video_url || l.videoUrl || l.videoFile || '',
          video_source: l.video_source,
          mimeType: l.mimeType,
          duration: l.duration || '15:00',
        }));

      setLessons(courseLessons);
      setMaterials(serverMaterials);

      const savedLessonId = courseId
        ? localStorage.getItem(`last_lesson_${courseId}`)
        : null;
      const initialLesson =
        (savedLessonId ? courseLessons.find((l) => l.id === savedLessonId) : null) ||
        courseLessons.find((l) => l.fileExists !== false) ||
        courseLessons[0] ||
        null;
      setCurrentLesson(initialLesson);

      const explicitSubIds = new Set(
        serverSubjects.filter((s) => s.course_id === courseId).map((s) => s.id)
      );
      const explicitChIds = new Set(courseChapters.map((c: any) => c.id));
      const initialChObj = initialLesson?.chapter_id
        ? courseChapters.find((c: any) => c.id === initialLesson.chapter_id)
        : null;
      const initialSubKey = initialLesson
        ? initialLesson.subject_id && explicitSubIds.has(initialLesson.subject_id)
          ? initialLesson.subject_id
          : initialChObj?.subject_id && explicitSubIds.has(initialChObj.subject_id)
          ? initialChObj.subject_id
          : GENERAL_SUBJECT_ID
        : serverSubjects[0]?.id || GENERAL_SUBJECT_ID;
      const initialChKey = initialLesson
        ? initialLesson.chapter_id && explicitChIds.has(initialLesson.chapter_id)
          ? initialLesson.chapter_id
          : `${initialSubKey}::${GENERAL_CHAPTER_ID}`
        : courseChapters[0]?.id || `${initialSubKey}::${GENERAL_CHAPTER_ID}`;

      setExpandedSubjects({ [initialSubKey]: true });
      setExpandedChapters({ [initialChKey]: true });

      const serverExtras: ExtraItem[] = Array.isArray(currData.extras)
        ? currData.extras
        : [];
      setExtras(serverExtras);
      const firstExtraVideo = serverExtras.find((ex) => ex.type === 'video') || null;
      setSelectedExtraVideo(firstExtraVideo);
    } catch (error) {
      console.error('Error fetching course classroom data:', error);
    }
    setLoading(false);
  }, [courseId, user]);

  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const examIdParam = searchParams.get('examId');
  const resolvedSectionFromUrl: 'CLASSES' | 'EXAMS' | 'EXTRA' | 'PERFORMANCE' =
    tabParam === 'exams'
      ? 'EXAMS'
      : tabParam === 'performance'
      ? 'PERFORMANCE'
      : tabParam === 'extra'
      ? 'EXTRA'
      : 'CLASSES';

  useEffect(() => {
    if (!authLoading && courseId) {
      // Reset state when changing courses, honoring URL ?tab= deep links (e.g. from live exam notifications)
      setActiveSection(resolvedSectionFromUrl);
      setSubjectFilterId('ALL');
      setClassSearchQuery('');
      setExpandedSubjects({});
      setExpandedChapters({});
      setCurrentLesson(null);
      setSelectedExtraVideo(null);
      checkEnrollmentAndFetchData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, courseId, checkEnrollmentAndFetchData]);

  useEffect(() => {
    if (tabParam) {
      setActiveSection(resolvedSectionFromUrl);
    }
  }, [tabParam, resolvedSectionFromUrl]);

  // Build navigable Subject cards (explicit Subjects + fallback General Subject if uncategorized items exist)
  const displaySubjects = useMemo(() => {
    const explicitIds = new Set(subjects.map((s) => s.id));
    const hasUncategorizedChapters = chapters.some(
      (c) => !c.subject_id || !explicitIds.has(c.subject_id)
    );
    const hasUncategorizedLessons = lessons.some(
      (l) => !l.subject_id || !explicitIds.has(l.subject_id)
    );

    const list: Subject[] = [...subjects];
    if (hasUncategorizedChapters || hasUncategorizedLessons) {
      list.push({
        id: GENERAL_SUBJECT_ID,
        course_id: courseId || '',
        title:
          subjects.length === 0
            ? course?.title || 'মূল বিষয় (General Subject)'
            : 'অন্যান্য বিষয় (General)',
        description: 'এই বিষয়ের অন্তর্ভুক্ত অধ্যায় ও ক্লাসসমূহ দেখুন',
        order_index: list.length,
      });
    }
    return list;
  }, [subjects, chapters, lessons, courseId, course?.title]);

  const subjectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    displaySubjects.forEach((s) => map.set(s.id, s.title));
    return map;
  }, [displaySubjects]);

  // Build hierarchical Physics Hunters tree: Subject -> Chapter -> Class
  const structuredSubjects = useMemo(() => {
    const explicitSubIds = new Set(subjects.map((s) => s.id));
    const explicitChIds = new Set(chapters.map((c) => c.id));

    return displaySubjects.map((sub) => {
      const subChapters = chapters.filter((ch) =>
        sub.id === GENERAL_SUBJECT_ID
          ? !ch.subject_id || !explicitSubIds.has(ch.subject_id)
          : ch.subject_id === sub.id
      );

      const chapterBlocks = subChapters.map((ch) => ({
        chapter: ch,
        lessons: lessons.filter((l) => l.chapter_id === ch.id),
      }));

      const looseLessons = lessons.filter((l) => {
        const hasValidChapter = Boolean(l.chapter_id && explicitChIds.has(l.chapter_id));
        if (hasValidChapter) return false;
        return sub.id === GENERAL_SUBJECT_ID
          ? !l.subject_id || !explicitSubIds.has(l.subject_id)
          : l.subject_id === sub.id;
      });

      if (looseLessons.length > 0) {
        chapterBlocks.push({
          chapter: {
            id: `${sub.id}::${GENERAL_CHAPTER_ID}`,
            course_id: courseId,
            subject_id: sub.id,
            title:
              subChapters.length === 0
                ? 'লেকচার ক্লাসসমূহ (Lectures)'
                : 'অন্যান্য ক্লাস (General)',
            order_index: subChapters.length,
          },
          lessons: looseLessons,
        });
      }

      const allSubLessons = chapterBlocks.flatMap((blk) => blk.lessons);
      const lessonIdSet = new Set(allSubLessons.map((l) => l.id));
      const pdfCount = materials.filter(
        (m) => m.lesson_id && lessonIdSet.has(m.lesson_id)
      ).length;

      return {
        subject: sub,
        chapters: chapterBlocks,
        lessonCount: allSubLessons.length,
        completedCount: allSubLessons.filter((l) => Boolean(progress[l.id])).length,
        pdfCount,
      };
    });
  }, [displaySubjects, subjects, chapters, lessons, materials, progress, courseId]);

  const orderedCourseLessons = useMemo(() => {
    const flat: Array<{ lesson: Lesson; subject: Subject; chapter: Chapter }> = [];
    structuredSubjects.forEach((subBlk) => {
      subBlk.chapters.forEach((chBlk) => {
        chBlk.lessons.forEach((lesson) => {
          flat.push({
            lesson,
            subject: subBlk.subject,
            chapter: chBlk.chapter,
          });
        });
      });
    });
    return flat;
  }, [structuredSubjects]);

  const lessonLocationMap = useMemo(() => {
    const map = new Map<string, { subject: Subject; chapter: Chapter }>();
    orderedCourseLessons.forEach((entry) => {
      map.set(entry.lesson.id, { subject: entry.subject, chapter: entry.chapter });
    });
    return map;
  }, [orderedCourseLessons]);

  const handleSelectLesson = useCallback(
    (lesson: Lesson) => {
      setCurrentLesson(lesson);
      if (courseId) {
        try {
          localStorage.setItem(`last_lesson_${courseId}`, lesson.id);
        } catch {
          // ignore storage quota errors
        }
      }
      const loc = lessonLocationMap.get(lesson.id);
      if (loc) {
        setExpandedSubjects((prev) => ({ ...prev, [loc.subject.id]: true }));
        setExpandedChapters((prev) => ({ ...prev, [loc.chapter.id]: true }));
      }
    },
    [courseId, lessonLocationMap]
  );

  const handleSelectSubjectFilter = useCallback(
    (subId: string) => {
      setSubjectFilterId(subId);
      if (subId === 'ALL') return;
      const targetSub = structuredSubjects.find((s) => s.subject.id === subId);
      if (targetSub) {
        setExpandedSubjects((prev) => ({ ...prev, [subId]: true }));
        const firstCh = targetSub.chapters[0];
        if (firstCh) {
          setExpandedChapters((prev) => ({ ...prev, [firstCh.chapter.id]: true }));
        }
      }
    },
    [structuredSubjects]
  );

  const handleEnroll = async () => {
    if (!course) return;
    if (!user) {
      setIsAuthOpen(true);
      return;
    }

    const normalizedPrice = (course.price || '').replace(/[০-৯]/g, (d) =>
      String('০১২৩৪৫৬৭৮৯'.indexOf(d))
    );
    const priceValue = normalizedPrice
      ? normalizedPrice.toLowerCase() === 'free'
        ? 0
        : parseInt(normalizedPrice.replace(/[^0-9]/g, ''), 10) || 0
      : 0;

    if (priceValue > 0) {
      setIsPaymentModalOpen(true);
      return;
    }

    setEnrolling(true);
    try {
      await fetch('/api/payments/enroll-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId,
          mode: 'AUTO',
          courseTitle: course.title,
          priceBdt: 0,
        }),
      });
    } catch {
      // ignore
    }

    await checkEnrollmentAndFetchData();
    setEnrolling(false);
  };

  const markLessonCompleted = useCallback(
    (lessonId: string, completed = true) => {
      if (!user || !courseId) return;
      setProgress((prev) => {
        const next = { ...prev, [lessonId]: completed };
        safeSetLocal(`progress_${user.id}_${courseId}`, next);
        return next;
      });
      fetch(`/api/courses/${encodeURIComponent(courseId)}/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          lessonId,
          completed,
        }),
      }).catch(() => {});
    },
    [user, courseId]
  );

  const toggleLessonCompletion = (lessonId: string) => {
    markLessonCompleted(lessonId, !progress[lessonId]);
  };

  const handleQuickClassPdfUpload = async (file: File | undefined) => {
    if (!file || !courseId || !currentLesson) return;
    setQuickPdfUploading(true);
    setQuickPdfFeedback(null);
    try {
      const upRes = await fetch('/api/courses/upload-material', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/pdf',
          'x-file-name': encodeURIComponent(file.name),
        },
        body: file,
      });
      const upData = await upRes.json().catch(() => ({}));
      if (!upRes.ok || !upData.fileUrl) {
        throw new Error(upData.error || 'PDF আপলোড ব্যর্থ হয়েছে।');
      }

      const currRes = await fetch(
        `/api/courses/${encodeURIComponent(courseId)}/admin-curriculum`
      );
      const currData = await currRes.json();
      const nextMat = {
        id: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        course_id: courseId,
        lesson_id: currentLesson.id,
        title:
          quickPdfTitle.trim() ||
          file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '),
        file_url: upData.fileUrl,
        source: 'upload' as const,
        mime_type: 'application/pdf',
        created_at: new Date().toISOString(),
      };

      const saveRes = await fetch(
        `/api/courses/${encodeURIComponent(courseId)}/curriculum`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subjects: currData.subjects || [],
            chapters: currData.chapters || [],
            lessons: currData.lessons || [],
            materials: [...(currData.materials || []), nextMat],
          }),
        }
      );
      if (!saveRes.ok) throw new Error('কারিকুলামে PDF সংরক্ষণ করা যায়নি।');

      setQuickPdfTitle('');
      setShowQuickPdfUpload(false);
      setQuickPdfFeedback(`"${nextMat.title}" ক্লাস নোট PDF যোগ করা হয়েছে!`);
      setTimeout(() => setQuickPdfFeedback(null), 3500);
      await checkEnrollmentAndFetchData();
    } catch (err: any) {
      setQuickPdfFeedback(err?.message || 'PDF আপলোড করা যায়নি।');
    } finally {
      setQuickPdfUploading(false);
    }
  };

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
      </div>
    );
  }

  // Strict Locked Course View (Hides videos, PDFs, exams & merit on EXPIRED / REFUNDED / REVOKED / NOT_ENROLLED)
  if (!isEnrolled) {
    const isExpired = accessMeta.status === 'EXPIRED';
    const isRefunded = accessMeta.status === 'REFUNDED';
    const isRevoked = accessMeta.status === 'REVOKED';

    const lockHeading = isExpired
      ? 'এই কোর্সটির মেয়াদ শেষ হয়েছে'
      : isRefunded
      ? 'এই কোর্সটির পেমেন্ট রিফান্ড করা হয়েছে'
      : isRevoked
      ? 'এই কোর্সের অ্যাক্সেস বাতিল করা হয়েছে'
      : 'কোর্সটিতে এনরোল করুন';

    const lockBadgeText = isExpired
      ? 'মেয়াদোত্তীর্ণ · Access Expired'
      : isRefunded
      ? 'রিফান্ডকৃত · Order Refunded'
      : isRevoked
      ? 'অ্যাক্সেস বাতিল · Access Revoked'
      : 'Enrolled Students Only';

    const lockDescription = isExpired
      ? `"${course?.title}" কোর্সটির নির্ধারিত অ্যাক্সেস সময়সীমা${
          accessMeta.expiresAt ? ` (${formatBengaliDate(accessMeta.expiresAt)})` : ''
        } শেষ হয়ে গেছে। ভিডিও লেকচার ও লেকচার PDF দেখতে পুনরায় এনরোল করুন।`
      : isRefunded
      ? `"${course?.title}" কোর্সটির পেমেন্ট রিফান্ড হওয়ায় ভিডিও ক্লাস, পরীক্ষা এবং লেকচার PDF অ্যাক্সেস স্বয়ংক্রিয়ভাবে বন্ধ করা হয়েছে।${
          accessMeta.revocationReason ? ` কারণ: ${accessMeta.revocationReason}` : ''
        }`
      : isRevoked
      ? `"${course?.title}" কোর্সটিতে আপনার অ্যাক্সেস বাতিল করা হয়েছে।${
          accessMeta.revocationReason ? ` কারণ: ${accessMeta.revocationReason}` : ''
        }`
      : `"${course?.title}" কোর্সের সকল ক্লাস, লেকচার PDF এবং লাইভ পরীক্ষা পেতে bKash, Nagad, ATM বা Bank-এর মাধ্যমে পেমেন্ট সম্পন্ন করুন (সাথে সাথে অটো আনলক হবে)।`;

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
        <Navbar />
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-xl w-full bg-white dark:bg-slate-900 p-10 md:p-12 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-800 text-center">
            <div
              className={`w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-6 text-white ${
                isRefunded || isRevoked
                  ? 'bg-red-600'
                  : isExpired
                  ? 'bg-amber-600'
                  : 'bg-slate-900 dark:bg-blue-600'
              }`}
            >
              {isRefunded || isRevoked ? (
                <ShieldAlert className="w-9 h-9 text-white" />
              ) : isExpired ? (
                <Clock className="w-9 h-9 text-white" />
              ) : (
                <Lock className="w-9 h-9 text-blue-400 dark:text-white" />
              )}
            </div>

            <p
              className={`text-xs font-bold mb-3 ${
                isRefunded || isRevoked
                  ? 'text-red-600 dark:text-red-400'
                  : isExpired
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-blue-600 dark:text-blue-400'
              }`}
            >
              {lockBadgeText}
            </p>

            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mb-3">
              {lockHeading}
            </h2>

            <p className="text-slate-600 dark:text-slate-300 text-sm md:text-base max-w-md mx-auto leading-relaxed mb-5">
              {lockDescription}
            </p>

            {course && parseCoursePriceValue(course.price) > 0 && (
              <div className="mb-6">
                <CoursePriceDisplay
                  price={course.price}
                  originalPrice={course.originalPrice}
                  discountPercent={course.discountPercent}
                  courseType={course.courseType}
                  variant="detail"
                />
              </div>
            )}

            {lockedClassCount > 0 && (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-7 flex items-center justify-center gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                {lockedClassCount} টি প্রাইভেট ক্লাস ও লেকচার শিট লক করা আছে
              </p>
            )}

            <div className="space-y-3">
              <button
                onClick={handleEnroll}
                disabled={enrolling}
                className="w-full bg-blue-600 text-white py-4 px-6 rounded-xl font-bold text-sm hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {enrolling ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isExpired || isRefunded || isRevoked ? (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>পুনরায় এনরোল করুন / Re-enroll</span>
                  </>
                ) : (
                  <>
                    <span>
                      {user ? 'পেমেন্ট ও এনরোল করুন (bKash / Nagad / ATM / Bank)' : 'Sign In & Enroll Now'}
                    </span>
                    <ChevronRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                onClick={() => navigate('/dashboard/courses')}
                className="w-full bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 py-3.5 px-6 rounded-xl font-semibold text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors border border-slate-200 dark:border-slate-700"
              >
                আমার কোর্সসমূহ (My Courses)
              </button>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-2 text-slate-500 dark:text-slate-400 text-xs font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>অটোমেটিক অ্যাক্সেস কন্ট্রোল · অ্যাডমিন অনুমোদনের প্রয়োজন নেই</span>
            </div>
          </div>
        </main>
        <Footer />
        <StudentAuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />
        {course && (
          <PaymentModal
            isOpen={isPaymentModalOpen}
            onClose={() => setIsPaymentModalOpen(false)}
            course={{
              id: course.id,
              title: course.title,
              price: course.price || '0',
              accessDurationDays: course.accessDurationDays,
            }}
            onSuccess={async () => {
              setIsPaymentModalOpen(false);
              await checkEnrollmentAndFetchData();
            }}
          />
        )}
      </div>
    );
  }

  const completedCount = Object.values(progress).filter(Boolean).length;
  const completionPct =
    lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;

  const currentIdxInCourse = currentLesson
    ? orderedCourseLessons.findIndex((entry) => entry.lesson.id === currentLesson.id)
    : -1;
  const prevLessonInCourse =
    currentIdxInCourse > 0 ? orderedCourseLessons[currentIdxInCourse - 1].lesson : null;
  const nextLessonInCourse =
    currentIdxInCourse >= 0 && currentIdxInCourse + 1 < orderedCourseLessons.length
      ? orderedCourseLessons[currentIdxInCourse + 1].lesson
      : null;
  const currentLessonLocation = currentLesson
    ? lessonLocationMap.get(currentLesson.id) || null
    : null;

  const currentLessonPdfs = currentLesson
    ? materials.filter((m) => m.lesson_id === currentLesson.id)
    : [];
  const generalCoursePdfs = materials.filter((m) => !m.lesson_id);

  const normalizedQuery = classSearchQuery.trim().toLowerCase();
  const visibleStructuredSubjects = structuredSubjects
    .filter((subBlk) => subjectFilterId === 'ALL' || subBlk.subject.id === subjectFilterId)
    .map((subBlk) => {
      if (!normalizedQuery) return subBlk;
      const subTitleMatch = subBlk.subject.title.toLowerCase().includes(normalizedQuery);
      if (subTitleMatch) return subBlk;
      const filteredChapters = subBlk.chapters
        .map((chBlk) => {
          const chMatch = chBlk.chapter.title.toLowerCase().includes(normalizedQuery);
          if (chMatch) return chBlk;
          const matchedLessons = chBlk.lessons.filter((l) =>
            l.title.toLowerCase().includes(normalizedQuery)
          );
          return { ...chBlk, lessons: matchedLessons };
        })
        .filter((chBlk) => chBlk.lessons.length > 0);
      return { ...subBlk, chapters: filteredChapters };
    })
    .filter((subBlk) => subBlk.chapters.length > 0);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Course Header & Progress Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => navigate('/dashboard/courses')}
              className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0"
              aria-label="Back to my courses"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                  {course?.title}
                </h1>
                {accessMeta.expiresAt && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 whitespace-nowrap">
                    মেয়াদ: {formatBengaliDate(accessMeta.expiresAt)}
                  </span>
                )}
              </div>
              <p className="text-slate-500 dark:text-slate-400 text-xs font-medium mt-0.5 tabular-nums">
                {displaySubjects.length} বিষয় · {lessons.length} টি ক্লাস · অগ্রগতি{' '}
                {completionPct}%
              </p>
            </div>
          </div>

          {/* Separate Section Switcher: Class Section | Exam Section | EXTRA | Performance & Merit */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl self-start md:self-auto">
            <button
              type="button"
              onClick={() => setActiveSection('CLASSES')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === 'CLASSES'
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Video className="w-4 h-4" />
              <span>ক্লাস সেকশন</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('EXAMS')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === 'EXAMS'
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>পরীক্ষা সেকশন</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('EXTRA')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeSection === 'EXTRA'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              <span>EXTRA ({extras.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('PERFORMANCE')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeSection === 'PERFORMANCE'
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>পারফরম্যান্স ও মেরিট</span>
            </button>
          </div>
        </div>

        {/* Dedicated Course Entrance Portal Cards: Subject -> Chapter -> Class | Exam Portal | EXTRA Folder */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setActiveSection('CLASSES')}
            className={`text-left p-5 rounded-2xl border transition-all flex items-center justify-between gap-4 ${
              activeSection === 'CLASSES'
                ? 'bg-gradient-to-r from-blue-600 to-indigo-700 border-blue-500 text-white shadow-lg shadow-blue-500/20'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white hover:border-blue-500'
            }`}
          >
            <div className="flex items-center gap-4 min-w-0">
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                  activeSection === 'CLASSES'
                    ? 'bg-white/15 text-white'
                    : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                }`}
              >
                <BookMarked className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-[10px] font-black uppercase tracking-widest ${
                    activeSection === 'CLASSES' ? 'text-blue-100' : 'text-blue-600 dark:text-blue-400'
                  }`}
                >
                  Subject → Chapter → Class
                </p>
                <h2 className="text-base sm:text-lg font-extrabold truncate">
                  বিষয়, অধ্যায় ও ক্লাস রুম
                </h2>
                <p
                  className={`text-xs mt-0.5 truncate tabular-nums ${
                    activeSection === 'CLASSES' ? 'text-blue-100/90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {displaySubjects.length} বিষয় · {chapters.length} অধ্যায় · {lessons.length} ক্লাস
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('EXAMS')}
            className={`text-left p-5 rounded-2xl border transition-all flex items-center justify-between gap-4 ${
              activeSection === 'EXAMS'
                ? 'bg-gradient-to-r from-indigo-600 to-violet-700 border-indigo-500 text-white shadow-lg shadow-indigo-500/20'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white hover:border-indigo-500'
            }`}
          >
            <div className="flex items-center gap-4 min-w-0">
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                  activeSection === 'EXAMS'
                    ? 'bg-white/15 text-white'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                }`}
              >
                <ClipboardCheck className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-[10px] font-black uppercase tracking-widest ${
                    activeSection === 'EXAMS' ? 'text-indigo-100' : 'text-indigo-600 dark:text-indigo-400'
                  }`}
                >
                  Dedicated Exam Portal
                </p>
                <h2 className="text-base sm:text-lg font-extrabold truncate">
                  লাইভ ও প্র্যাকটিস পরীক্ষা
                </h2>
                <p
                  className={`text-xs mt-0.5 truncate ${
                    activeSection === 'EXAMS' ? 'text-indigo-100/90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  ২০০+ MCQ পরীক্ষা ও তাৎক্ষণিক ফলাফল
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('EXTRA')}
            className={`text-left p-5 rounded-2xl border transition-all flex items-center justify-between gap-4 ${
              activeSection === 'EXTRA'
                ? 'bg-gradient-to-r from-amber-500 to-orange-600 border-amber-500 text-white shadow-lg shadow-amber-500/20'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white hover:border-amber-500'
            }`}
          >
            <div className="flex items-center gap-4 min-w-0">
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                  activeSection === 'EXTRA'
                    ? 'bg-white/15 text-white'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                }`}
              >
                <FolderOpen className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-[10px] font-black uppercase tracking-widest ${
                    activeSection === 'EXTRA' ? 'text-amber-100' : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  Course Folder
                </p>
                <h2 className="text-base sm:text-lg font-extrabold truncate">
                  EXTRA
                </h2>
                <p
                  className={`text-xs mt-0.5 truncate tabular-nums ${
                    activeSection === 'EXTRA' ? 'text-amber-100/90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {extras.length} টি অতিরিক্ত কনটেন্ট ও রিসোর্স
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 shrink-0" />
          </button>
        </div>

        {/* Private Course Group Link & Auto-Generated OTP Panel */}
        {groupAccess && user && (
          <div className="rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGroupPanel((prev) => !prev)}
              className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    প্রাইভেট FB / Telegram গ্রুপ ও ভেরিফিকেশন OTP
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    আপনার OTP: <span className="font-mono font-extrabold text-blue-600 dark:text-blue-400">{groupAccess.groupJoinCode || '------'}</span> · স্ট্যাটাস:{' '}
                    {groupAccess.groupVerificationStatus === 'APPROVED'
                      ? 'অনুমোদিত (Verified)'
                      : groupAccess.groupVerificationStatus === 'SUBMITTED'
                      ? 'যাচাইয়ের অপেক্ষায়'
                      : 'ভেরিফিকেশন বাকি'}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 shrink-0">
                <span>{showGroupPanel ? 'বন্ধ করুন' : 'গ্রুপ ও OTP খুলুন'}</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${showGroupPanel ? 'rotate-180' : ''}`}
                />
              </span>
            </button>

            {showGroupPanel && (
              <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <CourseGroupAccessCard
                  userId={user.id}
                  compact
                  access={groupAccess}
                  onUpdated={(patch) =>
                    setGroupAccess((prev) => (prev ? { ...prev, ...patch } : prev))
                  }
                />
              </div>
            )}
          </div>
        )}

        {/* ============================================================
            SECTION 1: PHYSICS HUNTERS STYLE CLASS SECTION
            (Subject Pills + Instant Player + Searchable Subject -> Chapter -> Class Accordion)
           ============================================================ */}
        {activeSection === 'CLASSES' && (
          <div className="space-y-5">
            {/* Subject Filter Pills + Overall Progress Strip */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectSubjectFilter('ALL')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                      subjectFilterId === 'ALL'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    সব বিষয় ({lessons.length})
                  </button>

                  {structuredSubjects.map((subBlk) => (
                    <button
                      key={subBlk.subject.id}
                      type="button"
                      onClick={() => handleSelectSubjectFilter(subBlk.subject.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                        subjectFilterId === subBlk.subject.id
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {subBlk.subject.title} ({subBlk.lessonCount})
                    </button>
                  ))}

                  {extras.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveSection('EXTRA')}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap tabular-nums inline-flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      EXTRA ({extras.length})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3 min-w-[190px]">
                  <div className="flex-1 bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${completionPct}%` }}
                    />
                  </div>
                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                    {completedCount}/{lessons.length} ({completionPct}%)
                  </span>
                </div>
              </div>
            </div>

            {lessons.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-14 text-center space-y-2.5">
                <BookOpen className="w-11 h-11 text-slate-300 dark:text-slate-600 mx-auto" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  এই কোর্সে এখনো কোনো ক্লাস যুক্ত করা হয়নি
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  অ্যাডমিন প্যানেল থেকে বিষয়, অধ্যায় ও লেকচার ক্লাস আপলোড করার সাথে সাথেই এখানে প্লেয়ার ও প্লেলিস্ট দেখা যাবে।
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* LEFT COLUMN: Video Player + Class Controls + Class Note PDFs */}
                <div className="lg:col-span-8 space-y-5">
                  <CourseVideoPlayer
                    lesson={currentLesson}
                    userId={user?.id}
                    nextLesson={nextLessonInCourse}
                    isCompleted={
                      currentLesson ? Boolean(progress[currentLesson.id]) : false
                    }
                    onSelectNextLesson={() => {
                      if (nextLessonInCourse) handleSelectLesson(nextLessonInCourse);
                    }}
                    onAutoComplete={(lessonId) => markLessonCompleted(lessonId, true)}
                  />

                  {/* Active Class Header & Navigation Card */}
                  <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {currentLessonLocation && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 text-[11px] font-extrabold">
                            <span>{currentLessonLocation.subject.title}</span>
                            <span aria-hidden="true">·</span>
                            <span>{currentLessonLocation.chapter.title}</span>
                          </span>
                        )}
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold tabular-nums">
                          Class {currentIdxInCourse >= 0 ? currentIdxInCourse + 1 : 1} /{' '}
                          {orderedCourseLessons.length}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          <Clock className="w-3.5 h-3.5" />
                          {currentLesson?.duration || '15:00'}
                        </span>
                      </div>

                      {currentLesson && (
                        <button
                          type="button"
                          onClick={() => toggleLessonCompletion(currentLesson.id)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-xs transition-colors whitespace-nowrap ${
                            progress[currentLesson.id]
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800'
                          }`}
                        >
                          {progress[currentLesson.id] ? (
                            <>
                              <CheckCircle className="w-4 h-4" /> Completed
                            </>
                          ) : (
                            <>
                              <Plus className="w-4 h-4" /> Mark as Complete
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                      <div className="min-w-0">
                        <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                          {currentLesson?.title || 'একটি ক্লাস নির্বাচন করুন'}
                        </h2>
                        {currentLesson?.notes && (
                          <div className="mt-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 flex items-start gap-2.5">
                            <StickyNote className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                              {currentLesson.notes}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={!prevLessonInCourse}
                          onClick={() =>
                            prevLessonInCourse && handleSelectLesson(prevLessonInCourse)
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          <ChevronLeft className="w-4 h-4" />
                          পূর্ববর্তী
                        </button>
                        <button
                          type="button"
                          disabled={!nextLessonInCourse}
                          onClick={() =>
                            nextLessonInCourse && handleSelectLesson(nextLessonInCourse)
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          পরবর্তী ক্লাস
                          <SkipForward className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Class Note PDFs & Course Lecture Sheets */}
                  <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        ক্লাস নোট ও লেকচার PDF ({currentLessonPdfs.length + generalCoursePdfs.length})
                      </h3>

                      {isAdmin && currentLesson && (
                        <button
                          type="button"
                          onClick={() => setShowQuickPdfUpload((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          ক্লাস নোট PDF আপলোড করুন
                        </button>
                      )}
                    </div>

                    {quickPdfFeedback && (
                      <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        {quickPdfFeedback}
                      </p>
                    )}

                    {isAdmin && showQuickPdfUpload && currentLesson && (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
                        <input
                          type="text"
                          value={quickPdfTitle}
                          onChange={(e) => setQuickPdfTitle(e.target.value)}
                          placeholder="ক্লাস নোট PDF এর শিরোনাম..."
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-xs font-semibold outline-none"
                        />
                        <label className="flex items-center justify-center gap-2 border-2 border-dashed border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 rounded-lg py-2.5 px-4 cursor-pointer text-xs font-bold text-blue-600 dark:text-blue-400">
                          {quickPdfUploading ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>আপলোড হচ্ছে...</span>
                            </>
                          ) : (
                            <>
                              <Upload className="w-4 h-4" />
                              <span>এই ক্লাসের জন্য PDF ফাইল সিলেক্ট করুন (.pdf)</span>
                            </>
                          )}
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            className="hidden"
                            disabled={quickPdfUploading}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              handleQuickClassPdfUpload(f);
                            }}
                          />
                        </label>
                      </div>
                    )}

                    {currentLessonPdfs.length === 0 && generalCoursePdfs.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        এই ক্লাসের সাথে এখনো কোনো PDF নোট যুক্ত করা হয়নি।
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {[...currentLessonPdfs, ...generalCoursePdfs].map((mat) => (
                          <a
                            key={mat.id}
                            href={mat.downloadUrl || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 bg-slate-50/70 dark:bg-slate-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {mat.title}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {mat.lesson_id === currentLesson?.id
                                    ? 'এই ক্লাসের নোট PDF'
                                    : 'কোর্স লেকচার শিট'}
                                </p>
                              </div>
                            </div>
                            <Download className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* RIGHT SIDEBAR: Physics Hunters Searchable Subject -> Chapter -> Class Accordion */}
                <aside className="lg:col-span-4 lg:sticky lg:top-24">
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[720px] shadow-xs">
                    {/* Sidebar Header & Search */}
                    <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-900">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <BookMarked className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <h3 className="font-extrabold text-slate-900 dark:text-white text-sm truncate">
                            ক্লাস প্লেলিস্ট (Playlist)
                          </h3>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 text-[11px] font-extrabold tabular-nums shrink-0">
                          {completedCount}/{lessons.length}
                        </span>
                      </div>

                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={classSearchQuery}
                          onChange={(e) => setClassSearchQuery(e.target.value)}
                          placeholder="অধ্যায় বা ক্লাস খুঁজুন..."
                          className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-500 transition-colors"
                        />
                      </div>
                    </div>

                    {/* Accordion Tree */}
                    <div className="flex-1 overflow-y-auto p-3 space-y-3">
                      {visibleStructuredSubjects.length === 0 ? (
                        <div className="text-center py-10 px-4 space-y-1.5">
                          <Search className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            "{classSearchQuery}" এর সাথে মিলে এমন কোনো ক্লাস পাওয়া যায়নি।
                          </p>
                        </div>
                      ) : (
                        visibleStructuredSubjects.map((subBlk, subIdx) => {
                          const showSubjectHeader =
                            structuredSubjects.length > 1 ||
                            subBlk.subject.id !== GENERAL_SUBJECT_ID;
                          const isSubExpanded =
                            Boolean(normalizedQuery) ||
                            !showSubjectHeader ||
                            expandedSubjects[subBlk.subject.id] !== false;

                          return (
                            <div
                              key={subBlk.subject.id}
                              className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 overflow-hidden"
                            >
                              {showSubjectHeader && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSubjects((prev) => ({
                                      ...prev,
                                      [subBlk.subject.id]: !(
                                        prev[subBlk.subject.id] !== false
                                      ),
                                    }))
                                  }
                                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-left transition-colors"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="w-6 h-6 rounded-md bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 tabular-nums">
                                      {String(subIdx + 1).padStart(2, '0')}
                                    </span>
                                    <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                      {subBlk.subject.title}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                      {subBlk.completedCount}/{subBlk.lessonCount}
                                    </span>
                                    <ChevronDown
                                      className={`w-4 h-4 text-slate-500 transition-transform ${
                                        isSubExpanded ? 'rotate-180' : ''
                                      }`}
                                    />
                                  </div>
                                </button>
                              )}

                              {isSubExpanded && (
                                <div className="p-2 space-y-2">
                                  {subBlk.chapters.map((chBlk, chIdx) => {
                                    const chDone = chBlk.lessons.filter((l) =>
                                      Boolean(progress[l.id])
                                    ).length;
                                    const chHasActive = chBlk.lessons.some(
                                      (l) => l.id === currentLesson?.id
                                    );
                                    const isChExpanded =
                                      Boolean(normalizedQuery) ||
                                      chHasActive ||
                                      Boolean(expandedChapters[chBlk.chapter.id]);

                                    return (
                                      <div
                                        key={chBlk.chapter.id}
                                        className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedChapters((prev) => ({
                                              ...prev,
                                              [chBlk.chapter.id]: !isChExpanded,
                                            }))
                                          }
                                          className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                                            chHasActive
                                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                          }`}
                                        >
                                          <div className="min-w-0 flex-1">
                                            <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 tabular-nums">
                                              অধ্যায় {chIdx + 1}
                                            </p>
                                            <h4 className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                              {chBlk.chapter.title}
                                            </h4>
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                                              {chDone}/{chBlk.lessons.length}
                                            </span>
                                            <ChevronDown
                                              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                                                isChExpanded ? 'rotate-180' : ''
                                              }`}
                                            />
                                          </div>
                                        </button>

                                        {isChExpanded && (
                                          <div className="px-2 pb-2 pt-1 space-y-1.5 border-t border-slate-100 dark:border-slate-800">
                                            {chBlk.lessons.length === 0 ? (
                                              <p className="text-[11px] text-slate-400 text-center py-3">
                                                এই অধ্যায়ে এখনো কোনো ক্লাস নেই
                                              </p>
                                            ) : (
                                              chBlk.lessons.map((lesson, lIdx) => {
                                                const active =
                                                  currentLesson?.id === lesson.id;
                                                const isMissing =
                                                  lesson.fileExists === false;
                                                const hasPdf = materials.some(
                                                  (m) => m.lesson_id === lesson.id
                                                );

                                                return (
                                                  <button
                                                    key={lesson.id}
                                                    type="button"
                                                    onClick={() =>
                                                      handleSelectLesson(lesson)
                                                    }
                                                    className={`w-full flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-colors border ${
                                                      active
                                                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                                                        : 'bg-slate-50/70 dark:bg-slate-800/50 border-transparent hover:border-slate-200 dark:hover:border-slate-700 text-slate-800 dark:text-slate-100'
                                                    }`}
                                                  >
                                                    <span
                                                      className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-extrabold shrink-0 tabular-nums ${
                                                        active
                                                          ? 'bg-white/20 text-white'
                                                          : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'
                                                      }`}
                                                    >
                                                      {String(lIdx + 1).padStart(2, '0')}
                                                    </span>

                                                    <div className="flex-1 min-w-0">
                                                      <p className="text-xs font-bold leading-snug truncate">
                                                        {lesson.title}
                                                      </p>
                                                      <div
                                                        className={`flex items-center gap-1.5 text-[10px] mt-0.5 tabular-nums ${
                                                          active
                                                            ? 'text-white/85'
                                                            : 'text-slate-500 dark:text-slate-400'
                                                        }`}
                                                      >
                                                        <span>{lesson.duration}</span>
                                                        {hasPdf && (
                                                          <span
                                                            className={`px-1.5 py-0.2 rounded font-bold ${
                                                              active
                                                                ? 'bg-white/20 text-white'
                                                                : 'bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300'
                                                            }`}
                                                          >
                                                            PDF
                                                          </span>
                                                        )}
                                                        {isMissing && (
                                                          <span className="text-amber-500 font-bold">
                                                            Missing
                                                          </span>
                                                        )}
                                                      </div>
                                                    </div>

                                                    <div
                                                      className={`shrink-0 ${
                                                        active
                                                          ? 'text-white'
                                                          : isMissing
                                                          ? 'text-amber-500'
                                                          : progress[lesson.id]
                                                          ? 'text-emerald-600 dark:text-emerald-400'
                                                          : 'text-slate-400 dark:text-slate-500'
                                                      }`}
                                                    >
                                                      {isMissing ? (
                                                        <AlertTriangle className="w-4 h-4" />
                                                      ) : progress[lesson.id] ? (
                                                        <CheckCircle2 className="w-4 h-4" />
                                                      ) : (
                                                        <PlayCircle className="w-4 h-4" />
                                                      )}
                                                    </div>
                                                  </button>
                                                );
                                              })
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </aside>
              </div>
            )}
          </div>
        )}

        {/* ============================================================
            SECTION 2: EXAM SECTION (Live & Practice)
           ============================================================ */}
        {activeSection === 'EXAMS' && user && courseId && (
          <CourseExamSection
            courseId={courseId}
            user={user}
            subjectMap={subjectNameMap}
            initialExamId={examIdParam}
            onOpenMeritBoard={() => setActiveSection('PERFORMANCE')}
          />
        )}

        {/* ============================================================
            SECTION 2.5: EXTRA FOLDER (Inside Every Course)
           ============================================================ */}
        {activeSection === 'EXTRA' && (() => {
          const extraVideos = extras.filter((item) => item.type === 'video');
          const extraPdfs = extras.filter((item) => item.type === 'pdf');
          const extraLinks = extras.filter((item) => item.type === 'link');
          const extraNotes = extras.filter((item) => item.type === 'note');
          const activeVideoItem =
            selectedExtraVideo && extraVideos.some((v) => v.id === selectedExtraVideo.id)
              ? selectedExtraVideo
              : extraVideos[0] || null;
          const activePlayerLesson: PlayerLesson | null = activeVideoItem
            ? {
                id: activeVideoItem.id,
                title: activeVideoItem.title,
                videoUrl: activeVideoItem.streamUrl || activeVideoItem.url || '',
                video_source: activeVideoItem.video_source,
                mimeType: activeVideoItem.mimeType || activeVideoItem.mime_type,
                duration: activeVideoItem.duration || '10:00',
                notes: activeVideoItem.description,
                order_index: 1,
                fileExists: activeVideoItem.fileExists,
              }
            : null;

          return (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <FolderOpen className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                      EXTRA ফোল্ডার — {course?.title}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {extraVideos.length} ভিডিও · {extraPdfs.length} PDF · {extraLinks.length} লিংক ·{' '}
                      {extraNotes.length} নোট
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('CLASSES')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold self-start sm:self-auto whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  ক্লাস সেকশনে ফিরুন
                </button>
              </div>

              {extras.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-14 text-center space-y-2">
                  <FolderOpen className="w-12 h-12 text-amber-400/70 mx-auto" />
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    EXTRA ফোল্ডারটি বর্তমানে খালি আছে
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    এই কোর্সের জন্য অতিরিক্ত ক্লাস ভিডিও, সাজেশন PDF, গুরুত্বপূর্ণ লিংক বা নোট যুক্ত করা হলে এখানেই দেখতে পাবেন।
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Extra Videos */}
                  {extraVideos.length > 0 && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                      <div className="lg:col-span-2 space-y-4">
                        <CourseVideoPlayer
                          lesson={activePlayerLesson}
                          userId={user?.id}
                        />
                        {activeVideoItem && (
                          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
                            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                              {activeVideoItem.title}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                              EXTRA Video · {activeVideoItem.duration || '10:00'}
                            </p>
                            {activeVideoItem.description && (
                              <p className="text-sm text-slate-600 dark:text-slate-300 mt-3 leading-relaxed">
                                {activeVideoItem.description}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Film className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                            অতিরিক্ত ভিডিও ({extraVideos.length})
                          </h3>
                        </div>
                        <div className="p-3 space-y-2 max-h-[500px] overflow-y-auto">
                          {extraVideos.map((vid, idx) => {
                            const isActive = activeVideoItem?.id === vid.id;
                            return (
                              <button
                                key={vid.id}
                                type="button"
                                onClick={() => setSelectedExtraVideo(vid)}
                                className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-colors ${
                                  isActive
                                    ? 'bg-amber-600 border-amber-600 text-white'
                                    : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-100 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-amber-400'
                                }`}
                              >
                                <span
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 tabular-nums ${
                                    isActive
                                      ? 'bg-white/20 text-white'
                                      : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-200'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-bold truncate">{vid.title}</p>
                                  <p
                                    className={`text-xs mt-0.5 tabular-nums ${
                                      isActive ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {vid.duration || '10:00'}
                                  </p>
                                </div>
                                <PlayCircle className="w-4 h-4 shrink-0" />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Extra PDFs */}
                  {extraPdfs.length > 0 && (
                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        EXTRA PDF ও সাজেশন শিট ({extraPdfs.length} টি)
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {extraPdfs.map((pdf) => (
                          <a
                            key={pdf.id}
                            href={pdf.downloadUrl || pdf.url || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 bg-slate-50/50 dark:bg-slate-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {pdf.title}
                                </p>
                                {pdf.description && (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {pdf.description}
                                  </p>
                                )}
                              </div>
                            </div>
                            <Download className="w-4 h-4 text-slate-400 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Extra Links */}
                  {extraLinks.length > 0 && (
                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <ExternalLink className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        গুরুত্বপূর্ণ লিংক ({extraLinks.length} টি)
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {extraLinks.map((lnk) => (
                          <a
                            key={lnk.id}
                            href={lnk.url || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 bg-slate-50/50 dark:bg-slate-800/50 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {lnk.title}
                              </p>
                              {lnk.description && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {lnk.description}
                                </p>
                              )}
                            </div>
                            <ExternalLink className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Extra Notes */}
                  {extraNotes.length > 0 && (
                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <StickyNote className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        বিশেষ নোট ও নির্দেশনা ({extraNotes.length} টি)
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {extraNotes.map((note) => (
                          <div
                            key={note.id}
                            className="p-5 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-2"
                          >
                            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                              {note.title}
                            </h4>
                            {note.description && (
                              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                                {note.description}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* ============================================================
            SECTION 3: PERFORMANCE & AUTOMATIC LIVE MERIT BOARD
           ============================================================ */}
        {activeSection === 'PERFORMANCE' && user && courseId && (
          <CoursePerformanceSection
            courseId={courseId}
            userId={user.id}
            subjectMap={subjectNameMap}
          />
        )}
      </main>

      <Footer />

      {course && (
        <PaymentModal
          isOpen={isPaymentModalOpen}
          onClose={() => setIsPaymentModalOpen(false)}
          course={{
            id: course.id,
            title: course.title,
            price: course.price || '0',
            accessDurationDays: course.accessDurationDays,
          }}
          onSuccess={async () => {
            setIsPaymentModalOpen(false);
            await checkEnrollmentAndFetchData();
          }}
        />
      )}
    </div>
  );
}
