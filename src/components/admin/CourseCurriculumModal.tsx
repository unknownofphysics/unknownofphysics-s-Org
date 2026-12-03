import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Edit,
  ExternalLink,
  FileText,
  Film,
  FolderOpen,
  FolderPlus,
  Layers,
  Link as LinkIcon,
  ListPlus,
  Loader2,
  Lock,
  PlayCircle,
  StickyNote,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { MOCK_CHAPTERS, MOCK_LESSONS } from '../../data/mockData';

export interface SubjectItem {
  id: string;
  course_id: string;
  title: string;
  description?: string;
  order_index: number;
}

export interface ChapterItem {
  id: string;
  course_id: string;
  subject_id?: string;
  title: string;
  order_index: number;
}

export interface LessonItem {
  id: string;
  course_id: string;
  subject_id?: string;
  chapter_id?: string;
  title: string;
  video_url: string;
  video_source?: 'url' | 'upload';
  duration: string;
  notes?: string;
  order_index: number;
  fileExists?: boolean;
}

export interface CourseMaterialItem {
  id: string;
  course_id: string;
  lesson_id?: string;
  title: string;
  file_url: string;
  source: 'upload' | 'url';
  mime_type: string;
  created_at: string;
  fileExists?: boolean;
}

export interface ExtraItem {
  id: string;
  course_id: string;
  title: string;
  type: 'video' | 'pdf' | 'link' | 'note';
  url?: string;
  video_source?: 'url' | 'upload';
  mime_type?: string;
  duration?: string;
  description?: string;
  created_at: string;
  fileExists?: boolean;
}

interface CourseCurriculumModalProps {
  course: {
    id: string;
    title: string;
    category?: string;
  };
  onClose: () => void;
  onUpdated?: () => void;
}

const CHUNK_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB chunks for high-throughput multi-stream uploads
const CONCURRENT_UPLOAD_WORKERS = 5;

function safeReadArray<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteArray<T>(key: string, data: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors — backend .data/curriculum-db.json remains authoritative
  }
}

function formatDurationSeconds(totalSeconds: number): string {
  if (!isFinite(totalSeconds) || totalSeconds <= 0) return '15:00';
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function uploadBinaryChunkWithProgress(
  uploadId: string,
  chunkIndex: number,
  offset: number,
  chunk: Blob,
  onChunkProgress: (loadedInChunk: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      `/api/courses/upload-video/chunk?uploadId=${encodeURIComponent(uploadId)}&chunkIndex=${chunkIndex}&offset=${offset}`,
      true
    );
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onChunkProgress(Math.min(ev.loaded, chunk.size));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onChunkProgress(chunk.size);
        resolve();
      } else {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          reject(new Error(parsed.error || `Chunk upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Chunk upload failed (${xhr.status})`));
        }
      }
    };

    xhr.onerror = () => reject(new Error('নেটওয়ার্ক ত্রুটির কারণে ভিডিও আপলোড ব্যর্থ হয়েছে।'));
    xhr.send(chunk);
  });
}

async function uploadChunkWithRetry(
  uploadId: string,
  chunkIndex: number,
  offset: number,
  chunk: Blob,
  onChunkProgress: (loadedInChunk: number) => void,
  maxRetries = 3
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      await uploadBinaryChunkWithProgress(uploadId, chunkIndex, offset, chunk, onChunkProgress);
      return;
    } catch (err) {
      lastError = err;
      onChunkProgress(0);
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('ভিডিও চাংক আপলোড ব্যর্থ হয়েছে।');
}

export default function CourseCurriculumModal({
  course,
  onClose,
  onUpdated,
}: CourseCurriculumModalProps) {
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [lessons, setLessons] = useState<LessonItem[]>([]);
  const [materials, setMaterials] = useState<CourseMaterialItem[]>([]);
  const [extras, setExtras] = useState<ExtraItem[]>([]);
  const [activeModalTab, setActiveModalTab] = useState<'CURRICULUM' | 'EXTRA'>('CURRICULUM');
  const [saving, setSaving] = useState(false);

  // Inline 2-step delete confirmations
  const [confirmDeleteSubjectId, setConfirmDeleteSubjectId] = useState<string | null>(null);
  const [confirmDeleteChapterId, setConfirmDeleteChapterId] = useState<string | null>(null);
  const [confirmDeleteLessonId, setConfirmDeleteLessonId] = useState<string | null>(null);
  const [confirmDeleteMaterialId, setConfirmDeleteMaterialId] = useState<string | null>(null);
  const [confirmDeleteExtraId, setConfirmDeleteExtraId] = useState<string | null>(null);

  // EXTRA Folder Form State
  const [editingExtraId, setEditingExtraId] = useState<string | null>(null);
  const [extraTitle, setExtraTitle] = useState('');
  const [extraType, setExtraType] = useState<'video' | 'pdf' | 'link' | 'note'>('video');
  const [extraVideoSource, setExtraVideoSource] = useState<'upload' | 'url'>('upload');
  const [extraUrl, setExtraUrl] = useState('');
  const [extraDuration, setExtraDuration] = useState('10:00');
  const [extraDescription, setExtraDescription] = useState('');
  const [uploadingExtraVideo, setUploadingExtraVideo] = useState(false);
  const [extraUploadProgress, setExtraUploadProgress] = useState(0);
  const [extraUploadedBytesLabel, setExtraUploadedBytesLabel] = useState('');
  const [extraUploadedFileName, setExtraUploadedFileName] = useState('');
  const [uploadingExtraPdf, setUploadingExtraPdf] = useState(false);
  const [extraFormError, setExtraFormError] = useState<string | null>(null);

  // Subject creation
  const [newSubjectTitle, setNewSubjectTitle] = useState('');

  // Chapter creation
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [newChapterSubjectId, setNewChapterSubjectId] = useState('');

  // Single class form
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonSubjectId, setLessonSubjectId] = useState('');
  const [lessonChapterId, setLessonChapterId] = useState('');
  const [videoSource, setVideoSource] = useState<'upload' | 'url'>('upload');
  const [lessonVideoUrl, setLessonVideoUrl] = useState('');
  const [lessonDuration, setLessonDuration] = useState('15:00');
  const [lessonNotes, setLessonNotes] = useState('');

  // Inline Class Note PDF (attached directly to the class being added/edited)
  const [classPdfTitle, setClassPdfTitle] = useState('');
  const [classPdfUrl, setClassPdfUrl] = useState('');
  const [classPdfSource, setClassPdfSource] = useState<'upload' | 'url'>('upload');
  const [uploadingClassPdf, setUploadingClassPdf] = useState(false);

  // Direct video upload states
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedBytesLabel, setUploadedBytesLabel] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Standalone Lecture PDF Material form (can also be assigned to a specific class or course-wide)
  const [materialTitle, setMaterialTitle] = useState('');
  const [materialLessonId, setMaterialLessonId] = useState('');
  const [materialSource, setMaterialSource] = useState<'upload' | 'url'>('upload');
  const [materialUrl, setMaterialUrl] = useState('');
  const [uploadingMaterial, setUploadingMaterial] = useState(false);
  const [materialError, setMaterialError] = useState<string | null>(null);

  // Bulk add mode
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkSubjectId, setBulkSubjectId] = useState('');
  const [bulkChapterId, setBulkChapterId] = useState('');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadInitial = async () => {
      const localChapters = safeReadArray<ChapterItem>('restored_chapters', MOCK_CHAPTERS)
        .filter((c) => c.course_id === course.id)
        .sort((a, b) => a.order_index - b.order_index);

      const localLessons = safeReadArray<LessonItem>('restored_lessons', MOCK_LESSONS)
        .filter((l) => l.course_id === course.id)
        .sort((a, b) => a.order_index - b.order_index);

      if (active) {
        setChapters(localChapters);
        setLessons(localLessons);
      }

      try {
        const res = await fetch(
          `/api/courses/${encodeURIComponent(course.id)}/admin-curriculum`
        );
        if (res.ok && active) {
          const data = await res.json();
          const srvSubjects: SubjectItem[] = Array.isArray(data.subjects) ? data.subjects : [];
          const srvChapters: ChapterItem[] = Array.isArray(data.chapters) ? data.chapters : [];
          const srvLessons: LessonItem[] = Array.isArray(data.lessons) ? data.lessons : [];
          const srvMaterials: CourseMaterialItem[] = Array.isArray(data.materials)
            ? data.materials
            : [];
          const srvExtras: ExtraItem[] = Array.isArray(data.extras) ? data.extras : [];

          setSubjects(srvSubjects);
          setMaterials(srvMaterials);
          setExtras(srvExtras);
          if (srvSubjects.length > 0) {
            setNewChapterSubjectId((prev) => prev || srvSubjects[0].id);
            setLessonSubjectId((prev) => prev || srvSubjects[0].id);
          }

          if (srvChapters.length > 0 || srvLessons.length > 0) {
            setChapters(srvChapters);
            setLessons(srvLessons);

            const allCh = safeReadArray<ChapterItem>('restored_chapters', MOCK_CHAPTERS);
            const allLs = safeReadArray<LessonItem>('restored_lessons', MOCK_LESSONS);
            safeWriteArray('restored_chapters', [
              ...allCh.filter((c) => c.course_id !== course.id),
              ...srvChapters,
            ]);
            safeWriteArray('restored_lessons', [
              ...allLs.filter((l) => l.course_id !== course.id),
              ...srvLessons,
            ]);
          }
        }
      } catch {
        // Use localStorage fallback silently
      }
    };

    loadInitial();
    return () => {
      active = false;
    };
  }, [course.id]);

  const persistCurriculum = async (
    nextCourseSubjects: SubjectItem[],
    nextCourseChapters: ChapterItem[],
    nextCourseLessons: LessonItem[],
    nextCourseMaterials: CourseMaterialItem[] = materials,
    nextCourseExtras: ExtraItem[] = extras
  ): Promise<boolean> => {
    setSaving(true);
    setFormError(null);

    setSubjects(nextCourseSubjects);
    setChapters(nextCourseChapters);
    setLessons(nextCourseLessons);
    setMaterials(nextCourseMaterials);
    setExtras(nextCourseExtras);

    const allChapters = safeReadArray<ChapterItem>('restored_chapters', MOCK_CHAPTERS);
    const allLessons = safeReadArray<LessonItem>('restored_lessons', MOCK_LESSONS);
    safeWriteArray('restored_chapters', [
      ...allChapters.filter((c) => c.course_id !== course.id),
      ...nextCourseChapters,
    ]);
    safeWriteArray('restored_lessons', [
      ...allLessons.filter((l) => l.course_id !== course.id),
      ...nextCourseLessons,
    ]);

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(course.id)}/curriculum`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjects: nextCourseSubjects,
          chapters: nextCourseChapters,
          lessons: nextCourseLessons,
          materials: nextCourseMaterials,
          extras: nextCourseExtras,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setFormError(errData.error || 'সার্ভারে কারিকুলাম সেভ করতে সমস্যা হয়েছে।');
        setSaving(false);
        return false;
      }
    } catch {
      setFormError('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।');
      setSaving(false);
      return false;
    }

    setSaving(false);
    onUpdated?.();
    return true;
  };

  const showSuccess = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(null), 3500);
  };

  const detectVideoDuration = (file: File) => {
    try {
      const objectUrl = URL.createObjectURL(file);
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () => {
        if (vid.duration && isFinite(vid.duration)) {
          setLessonDuration(formatDurationSeconds(vid.duration));
        }
        URL.revokeObjectURL(objectUrl);
      };
      vid.onerror = () => URL.revokeObjectURL(objectUrl);
      vid.src = objectUrl;
    } catch {
      // Ignore metadata extraction failure
    }
  };

  const handleDirectVideoFileSelect = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setFormError(null);

    if (file.size <= 0) {
      setUploadError('ফাইলটি খালি বা নষ্ট। অনুগ্রহ করে সঠিক ভিডিও ফাইল দিন।');
      return;
    }

    if (!lessonTitle.trim()) {
      const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      setLessonTitle(baseName);
    }

    detectVideoDuration(file);
    setUploadingVideo(true);
    setUploadProgress(0);
    setUploadedBytesLabel(`0 MB / ${formatBytes(file.size)}`);
    setUploadedFileName(file.name);

    try {
      const initRes = await fetch('/api/courses/upload-video/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type || 'video/mp4',
          totalSize: file.size,
          chunkSize: CHUNK_SIZE_BYTES,
        }),
      });
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.uploadId) {
        throw new Error(initData.error || 'ভিডিও আপলোড শুরু করা যায়নি।');
      }

      const uploadId: string = initData.uploadId;
      const chunkSize: number = Number(initData.chunkSize) || CHUNK_SIZE_BYTES;
      const totalChunks = Math.ceil(file.size / chunkSize);
      const chunkLoadedBytes = new Float64Array(totalChunks);
      const uploadStartedAt = performance.now();
      let nextChunkIndex = 0;

      const updateOverallProgress = () => {
        let loadedTotal = 0;
        for (let i = 0; i < totalChunks; i++) {
          loadedTotal += chunkLoadedBytes[i];
        }
        loadedTotal = Math.min(loadedTotal, file.size);
        const pct = Math.round((loadedTotal / file.size) * 100);
        const elapsedSec = Math.max(0.25, (performance.now() - uploadStartedAt) / 1000);
        const bytesPerSec = loadedTotal / elapsedSec;
        const mbps = (bytesPerSec * 8) / (1024 * 1024);
        const etaSec = bytesPerSec > 0 ? Math.max(0, Math.round((file.size - loadedTotal) / bytesPerSec)) : 0;

        setUploadProgress(pct);
        setUploadedBytesLabel(
          `${formatBytes(loadedTotal)} / ${formatBytes(file.size)} · ${mbps.toFixed(1)} Mbps${
            etaSec > 0 && pct < 100 ? ` · ~${etaSec}s` : ''
          }`
        );
      };

      const runWorker = async () => {
        while (true) {
          const idx = nextChunkIndex++;
          if (idx >= totalChunks) return;
          const offset = idx * chunkSize;
          const end = Math.min(offset + chunkSize, file.size);
          const chunk = file.slice(offset, end);

          await uploadChunkWithRetry(uploadId, idx, offset, chunk, (loadedInChunk) => {
            chunkLoadedBytes[idx] = loadedInChunk;
            updateOverallProgress();
          });
        }
      };

      const workerCount = Math.min(CONCURRENT_UPLOAD_WORKERS, Math.max(1, totalChunks));
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      const completeRes = await fetch('/api/courses/upload-video/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      });
      const completeData = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok || !completeData.videoUrl) {
        throw new Error(completeData.error || 'ভিডিও সেভ করতে সমস্যা হয়েছে।');
      }

      const totalElapsedSec = Math.max(0.1, (performance.now() - uploadStartedAt) / 1000);
      const avgMbps = ((file.size * 8) / totalElapsedSec / (1024 * 1024)).toFixed(1);

      setLessonVideoUrl(completeData.videoUrl);
      setUploadProgress(100);
      setUploadedBytesLabel(`${formatBytes(file.size)} / ${formatBytes(file.size)} · ${avgMbps} Mbps avg`);
      showSuccess(`ভিডিও "${file.name}" (${avgMbps} Mbps) আপলোড সম্পন্ন! এবার "ক্লাস যোগ করুন" বাটনে ক্লিক করুন।`);
    } catch (err: any) {
      setUploadError(err?.message || 'ভিডিও আপলোড ব্যর্থ হয়েছে।');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleRemoveDraftVideo = async () => {
    const currentUrl = lessonVideoUrl.trim();
    if (currentUrl.startsWith('/api/courses/videos/')) {
      const filename = currentUrl.slice('/api/courses/videos/'.length).split('?')[0];
      if (filename) {
        fetch(`/api/courses/videos/${encodeURIComponent(filename)}`, {
          method: 'DELETE',
        }).catch(() => undefined);
      }
    }
    setLessonVideoUrl('');
    setUploadedFileName('');
    setUploadedBytesLabel('');
    setUploadProgress(0);
    setUploadError(null);
    showSuccess('ফর্ম থেকে ভিডিওটি সরানো হয়েছে।');
  };

  const uploadPdfFile = async (file: File): Promise<string> => {
    const res = await fetch('/api/courses/upload-material', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/pdf',
        'x-file-name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.fileUrl) {
      throw new Error(data.error || 'PDF আপলোড ব্যর্থ হয়েছে।');
    }
    return data.fileUrl;
  };

  const handleInlineClassPdfUpload = async (file: File | undefined) => {
    if (!file) return;
    setFormError(null);
    if (!classPdfTitle.trim()) {
      setClassPdfTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
    }
    setUploadingClassPdf(true);
    try {
      const url = await uploadPdfFile(file);
      setClassPdfUrl(url);
      setClassPdfSource('upload');
      showSuccess(`ক্লাস নোট PDF "${file.name}" প্রস্তুত!`);
    } catch (err: any) {
      setFormError(err?.message || 'ক্লাস নোট PDF আপলোড করা যায়নি।');
    } finally {
      setUploadingClassPdf(false);
    }
  };

  const handleMaterialPdfUpload = async (file: File | undefined) => {
    if (!file) return;
    setMaterialError(null);
    if (!materialTitle.trim()) {
      setMaterialTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
    }
    setUploadingMaterial(true);
    try {
      const url = await uploadPdfFile(file);
      setMaterialUrl(url);
      showSuccess(`PDF "${file.name}" আপলোড সম্পন্ন! এবার "PDF যোগ করুন" এ ক্লিক করুন।`);
    } catch (err: any) {
      setMaterialError(err?.message || 'PDF আপলোড করা যায়নি।');
    } finally {
      setUploadingMaterial(false);
    }
  };

  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setMaterialError(null);
    if (!materialTitle.trim()) {
      setMaterialError('অনুগ্রহ করে লেকচার শিটের শিরোনাম লিখুন।');
      return;
    }
    if (!materialUrl.trim()) {
      setMaterialError('অনুগ্রহ করে PDF আপলোড করুন অথবা PDF লিংক দিন।');
      return;
    }

    const newMaterial: CourseMaterialItem = {
      id: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      course_id: course.id,
      lesson_id: materialLessonId || undefined,
      title: materialTitle.trim(),
      file_url: materialUrl.trim(),
      source: materialSource,
      mime_type: 'application/pdf',
      created_at: new Date().toISOString(),
    };

    const nextMaterials = [...materials, newMaterial];
    const ok = await persistCurriculum(subjects, chapters, lessons, nextMaterials);
    if (ok) {
      setMaterialTitle('');
      setMaterialUrl('');
      setMaterialLessonId('');
      showSuccess(`লেকচার PDF "${newMaterial.title}" যোগ করা হয়েছে!`);
    }
  };

  const handleDeleteMaterial = async (materialId: string) => {
    setConfirmDeleteMaterialId(null);
    const nextMaterials = materials.filter((m) => m.id !== materialId);
    const ok = await persistCurriculum(subjects, chapters, lessons, nextMaterials, extras);
    if (ok) {
      showSuccess('লেকচার PDF মুছে ফেলা হয়েছে।');
    }
  };

  // EXTRA Folder CRUD
  const resetExtraForm = () => {
    setEditingExtraId(null);
    setExtraTitle('');
    setExtraUrl('');
    setExtraDuration('10:00');
    setExtraDescription('');
    setExtraUploadProgress(0);
    setExtraUploadedBytesLabel('');
    setExtraUploadedFileName('');
    setExtraFormError(null);
  };

  const handleExtraVideoFileSelect = async (file: File | undefined) => {
    if (!file) return;
    setExtraFormError(null);
    if (file.size <= 0) {
      setExtraFormError('ফাইলটি খালি বা নষ্ট। অনুগ্রহ করে সঠিক ভিডিও ফাইল দিন।');
      return;
    }
    if (!extraTitle.trim()) {
      setExtraTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '));
    }

    try {
      const objUrl = URL.createObjectURL(file);
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () => {
        if (vid.duration && isFinite(vid.duration)) {
          setExtraDuration(formatDurationSeconds(vid.duration));
        }
        URL.revokeObjectURL(objUrl);
      };
      vid.onerror = () => URL.revokeObjectURL(objUrl);
      vid.src = objUrl;
    } catch {
      // ignore metadata read error
    }

    setUploadingExtraVideo(true);
    setExtraUploadProgress(0);
    setExtraUploadedBytesLabel(`0 MB / ${formatBytes(file.size)}`);
    setExtraUploadedFileName(file.name);

    try {
      const initRes = await fetch('/api/courses/upload-video/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type || 'video/mp4',
          totalSize: file.size,
          chunkSize: CHUNK_SIZE_BYTES,
        }),
      });
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.uploadId) {
        throw new Error(initData.error || 'ভিডিও আপলোড শুরু করা যায়নি।');
      }

      const uploadId: string = initData.uploadId;
      const chunkSize: number = Number(initData.chunkSize) || CHUNK_SIZE_BYTES;
      const totalChunks = Math.ceil(file.size / chunkSize);
      const chunkLoadedBytes = new Float64Array(totalChunks);
      const uploadStartedAt = performance.now();
      let nextChunkIndex = 0;

      const updateOverallProgress = () => {
        let loadedTotal = 0;
        for (let i = 0; i < totalChunks; i++) {
          loadedTotal += chunkLoadedBytes[i];
        }
        loadedTotal = Math.min(loadedTotal, file.size);
        const pct = Math.round((loadedTotal / file.size) * 100);
        const elapsedSec = Math.max(0.25, (performance.now() - uploadStartedAt) / 1000);
        const bytesPerSec = loadedTotal / elapsedSec;
        const mbps = (bytesPerSec * 8) / (1024 * 1024);
        setExtraUploadProgress(pct);
        setExtraUploadedBytesLabel(
          `${formatBytes(loadedTotal)} / ${formatBytes(file.size)} · ${mbps.toFixed(1)} Mbps`
        );
      };

      const runWorker = async () => {
        while (true) {
          const idx = nextChunkIndex++;
          if (idx >= totalChunks) return;
          const offset = idx * chunkSize;
          const end = Math.min(offset + chunkSize, file.size);
          const chunk = file.slice(offset, end);
          await uploadChunkWithRetry(uploadId, idx, offset, chunk, (loadedInChunk) => {
            chunkLoadedBytes[idx] = loadedInChunk;
            updateOverallProgress();
          });
        }
      };

      const workerCount = Math.min(CONCURRENT_UPLOAD_WORKERS, Math.max(1, totalChunks));
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      const completeRes = await fetch('/api/courses/upload-video/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      });
      const completeData = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok || !completeData.videoUrl) {
        throw new Error(completeData.error || 'ভিডিও সেভ করতে সমস্যা হয়েছে।');
      }

      setExtraUrl(completeData.videoUrl);
      setExtraVideoSource('upload');
      setExtraUploadProgress(100);
      showSuccess(`EXTRA ভিডিও "${file.name}" আপলোড সম্পন্ন! এবার সেভ বাটনে ক্লিক করুন।`);
    } catch (err: any) {
      setExtraFormError(err?.message || 'EXTRA ভিডিও আপলোড ব্যর্থ হয়েছে।');
    } finally {
      setUploadingExtraVideo(false);
    }
  };

  const handleExtraPdfUpload = async (file: File | undefined) => {
    if (!file) return;
    setExtraFormError(null);
    if (!extraTitle.trim()) {
      setExtraTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
    }
    setUploadingExtraPdf(true);
    try {
      const url = await uploadPdfFile(file);
      setExtraUrl(url);
      setExtraVideoSource('upload');
      showSuccess(`EXTRA PDF "${file.name}" প্রস্তুত! এবার যোগ করুন।`);
    } catch (err: any) {
      setExtraFormError(err?.message || 'EXTRA PDF আপলোড করা যায়নি।');
    } finally {
      setUploadingExtraPdf(false);
    }
  };

  const handleSaveExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    setExtraFormError(null);

    if (uploadingExtraVideo || uploadingExtraPdf) {
      setExtraFormError('ফাইল আপলোড এখনো চলছে। অনুগ্রহ করে অপেক্ষা করুন।');
      return;
    }
    if (!extraTitle.trim()) {
      setExtraFormError('অনুগ্রহ করে শিরোনাম (Title) লিখুন।');
      return;
    }
    if ((extraType === 'video' || extraType === 'pdf' || extraType === 'link') && !extraUrl.trim()) {
      setExtraFormError(
        extraType === 'video'
          ? 'ভিডিও আপলোড করুন অথবা ভিডিও লিংক দিন।'
          : extraType === 'pdf'
          ? 'PDF আপলোড করুন অথবা PDF লিংক দিন।'
          : 'অনুগ্রহ করে রিসোর্স লিংক (URL) দিন।'
      );
      return;
    }
    if (extraType === 'note' && !extraDescription.trim()) {
      setExtraFormError('নোটের বিস্তারিত বিবরণ লিখুন।');
      return;
    }

    const isUpload =
      extraType === 'video'
        ? extraVideoSource === 'upload' || extraUrl.startsWith('/api/courses/videos/')
        : extraType === 'pdf'
        ? extraVideoSource === 'upload' || extraUrl.includes('/materials/stored/')
        : false;

    const existing = editingExtraId ? extras.find((item) => item.id === editingExtraId) : null;

    const record: ExtraItem = {
      id: editingExtraId || `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      course_id: course.id,
      title: extraTitle.trim(),
      type: extraType,
      url: extraUrl.trim() || undefined,
      video_source: extraType === 'video' || extraType === 'pdf' ? (isUpload ? 'upload' : 'url') : undefined,
      mime_type: extraType === 'pdf' ? 'application/pdf' : undefined,
      duration: extraType === 'video' ? extraDuration.trim() || '10:00' : undefined,
      description: extraDescription.trim() || undefined,
      created_at: existing?.created_at || new Date().toISOString(),
    };

    const nextExtras = editingExtraId
      ? extras.map((item) => (item.id === editingExtraId ? record : item))
      : [...extras, record];

    const ok = await persistCurriculum(subjects, chapters, lessons, materials, nextExtras);
    if (ok) {
      showSuccess(editingExtraId ? 'EXTRA আইটেম আপডেট করা হয়েছে!' : `EXTRA ফোল্ডারে "${record.title}" যোগ করা হয়েছে!`);
      resetExtraForm();
    }
  };

  const handleStartEditExtra = (item: ExtraItem) => {
    setEditingExtraId(item.id);
    setExtraTitle(item.title);
    setExtraType(item.type);
    const isUploaded =
      item.video_source === 'upload' ||
      Boolean(item.url?.startsWith('/api/courses/videos/')) ||
      Boolean(item.url?.includes('/materials/stored/'));
    setExtraVideoSource(isUploaded ? 'upload' : 'url');
    setExtraUrl(item.url || '');
    setExtraUploadedFileName(isUploaded && item.url ? item.url.split('/').pop() || 'Uploaded File' : '');
    setExtraUploadProgress(isUploaded ? 100 : 0);
    setExtraDuration(item.duration || '10:00');
    setExtraDescription(item.description || '');
    setExtraFormError(null);
  };

  const handleDeleteExtra = async (extraId: string) => {
    setConfirmDeleteExtraId(null);
    if (editingExtraId === extraId) {
      resetExtraForm();
    }
    const nextExtras = extras.filter((item) => item.id !== extraId);
    const ok = await persistCurriculum(subjects, chapters, lessons, materials, nextExtras);
    if (ok) {
      showSuccess('EXTRA ফোল্ডার থেকে আইটেম মুছে ফেলা হয়েছে।');
    }
  };

  // Subjects CRUD
  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newSubjectTitle.trim();
    if (!title) return;

    const newSub: SubjectItem = {
      id: `sub-${Date.now()}`,
      course_id: course.id,
      title,
      order_index: subjects.length,
    };

    const next = [...subjects, newSub];
    const ok = await persistCurriculum(next, chapters, lessons, materials);
    if (ok) {
      setNewSubjectTitle('');
      setNewChapterSubjectId((prev) => prev || newSub.id);
      setLessonSubjectId((prev) => prev || newSub.id);
      showSuccess(`বিষয় "${title}" যোগ করা হয়েছে`);
    }
  };

  const handleDeleteSubject = async (subjectId: string) => {
    setConfirmDeleteSubjectId(null);
    const nextSubjects = subjects
      .filter((s) => s.id !== subjectId)
      .map((s, idx) => ({ ...s, order_index: idx }));
    const nextChapters = chapters.map((c) =>
      c.subject_id === subjectId ? { ...c, subject_id: undefined } : c
    );
    const nextLessons = lessons.map((l) =>
      l.subject_id === subjectId ? { ...l, subject_id: undefined } : l
    );
    const ok = await persistCurriculum(nextSubjects, nextChapters, nextLessons, materials);
    if (ok) {
      if (newChapterSubjectId === subjectId) setNewChapterSubjectId('');
      if (lessonSubjectId === subjectId) setLessonSubjectId('');
      showSuccess('বিষয় মুছে ফেলা হয়েছে।');
    }
  };

  // Chapters CRUD
  const handleAddChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newChapterTitle.trim();
    if (!title) return;

    const newCh: ChapterItem = {
      id: `ch-${Date.now()}`,
      course_id: course.id,
      subject_id: newChapterSubjectId || undefined,
      title,
      order_index: chapters.length,
    };

    const next = [...chapters, newCh];
    const ok = await persistCurriculum(subjects, next, lessons, materials);
    if (ok) {
      setNewChapterTitle('');
      if (!lessonChapterId) setLessonChapterId(newCh.id);
      if (newCh.subject_id && !lessonSubjectId) setLessonSubjectId(newCh.subject_id);
      showSuccess(`অধ্যায় "${title}" যোগ করা হয়েছে`);
    }
  };

  const handleDeleteChapter = async (chapterId: string) => {
    setConfirmDeleteChapterId(null);
    const nextChapters = chapters
      .filter((c) => c.id !== chapterId)
      .map((c, idx) => ({ ...c, order_index: idx }));
    const nextLessons = lessons.map((l) =>
      l.chapter_id === chapterId ? { ...l, chapter_id: undefined } : l
    );
    const ok = await persistCurriculum(subjects, nextChapters, nextLessons, materials);
    if (ok) {
      showSuccess('অধ্যায় মুছে ফেলা হয়েছে।');
    }
  };

  const resetLessonForm = (keepHierarchy = true) => {
    setEditingLessonId(null);
    setLessonTitle('');
    setLessonVideoUrl('');
    setLessonDuration('15:00');
    setLessonNotes('');
    setClassPdfTitle('');
    setClassPdfUrl('');
    setUploadedFileName('');
    setUploadedBytesLabel('');
    setUploadProgress(0);
    setUploadError(null);
    setFormError(null);
    if (!keepHierarchy) {
      setLessonSubjectId('');
      setLessonChapterId('');
    }
  };

  const handleSaveLesson = async (e: React.FormEvent, addAnother = false) => {
    e.preventDefault();
    setFormError(null);
    setUploadError(null);

    if (uploadingVideo || uploadingClassPdf) {
      setFormError('ফাইল আপলোড এখনো চলছে। আপলোড ১০০% হওয়া পর্যন্ত অপেক্ষা করুন।');
      return;
    }

    if (!lessonTitle.trim()) {
      setFormError('অনুগ্রহ করে ক্লাসের নাম (Class Title) লিখুন।');
      return;
    }

    if (!lessonVideoUrl.trim()) {
      const msg =
        videoSource === 'upload'
          ? 'প্রথমে ডিভাইস থেকে একটি ভিডিও ফাইল আপলোড করুন অথবা Video Link ট্যাব ব্যবহার করুন।'
          : 'অনুগ্রহ করে ভিডিও লিংক দিন।';
      setUploadError(msg);
      setFormError(msg);
      return;
    }

    const selectedChapter = chapters.find((c) => c.id === lessonChapterId);
    const resolvedSubjectId =
      lessonSubjectId || selectedChapter?.subject_id || undefined;

    let targetLessonId = editingLessonId;
    let nextLessons: LessonItem[];
    let successMsg = '';

    if (editingLessonId) {
      nextLessons = lessons.map((l) =>
        l.id === editingLessonId
          ? {
              ...l,
              title: lessonTitle.trim(),
              subject_id: resolvedSubjectId,
              chapter_id: lessonChapterId || undefined,
              video_url: lessonVideoUrl.trim(),
              video_source: videoSource,
              duration: lessonDuration.trim() || '15:00',
              notes: lessonNotes.trim() || undefined,
            }
          : l
      );
      successMsg = 'ক্লাস আপডেট করা হয়েছে!';
    } else {
      const nextOrder =
        lessons.length > 0
          ? Math.max(...lessons.map((l) => l.order_index || 0)) + 1
          : 1;

      targetLessonId = `ls-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newLesson: LessonItem = {
        id: targetLessonId,
        course_id: course.id,
        subject_id: resolvedSubjectId,
        chapter_id: lessonChapterId || undefined,
        title: lessonTitle.trim(),
        video_url: lessonVideoUrl.trim(),
        video_source: videoSource,
        duration: lessonDuration.trim() || '15:00',
        notes: lessonNotes.trim() || undefined,
        order_index: nextOrder,
      };
      nextLessons = [...lessons, newLesson];
      successMsg = `ক্লাস "${newLesson.title}" যোগ করা হয়েছে (মোট: ${nextLessons.length} টি)`;
    }

    // Attach optional Class Note PDF directly to this lesson if provided
    let nextMaterials = materials;
    if (classPdfUrl.trim() && targetLessonId) {
      const newClassPdf: CourseMaterialItem = {
        id: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        course_id: course.id,
        lesson_id: targetLessonId,
        title: classPdfTitle.trim() || `${lessonTitle.trim()} — ক্লাস নোট PDF`,
        file_url: classPdfUrl.trim(),
        source: classPdfSource,
        mime_type: 'application/pdf',
        created_at: new Date().toISOString(),
      };
      nextMaterials = [...materials, newClassPdf];
    }

    const ok = await persistCurriculum(subjects, chapters, nextLessons, nextMaterials);
    if (ok) {
      showSuccess(successMsg);
      resetLessonForm(addAnother);
    }
  };

  const handleBulkAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const lines = bulkText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setFormError('অন্তত ১টি ক্লাসের তথ্য লিখুন (Title | Video URL | Duration)।');
      return;
    }

    const selectedCh = chapters.find((c) => c.id === bulkChapterId);
    const resolvedSub = bulkSubjectId || selectedCh?.subject_id || undefined;

    let currentMaxOrder =
      lessons.length > 0
        ? Math.max(...lessons.map((l) => l.order_index || 0))
        : 0;

    const added: LessonItem[] = [];
    for (const line of lines) {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 2 && parts[0] && parts[1]) {
        currentMaxOrder += 1;
        added.push({
          id: `ls-${Date.now()}-${currentMaxOrder}-${Math.random()
            .toString(36)
            .slice(2, 5)}`,
          course_id: course.id,
          subject_id: resolvedSub,
          chapter_id: bulkChapterId || undefined,
          title: parts[0],
          video_url: parts[1],
          video_source: 'url',
          duration: parts[2] || '15:00',
          order_index: currentMaxOrder,
        });
      }
    }

    if (added.length === 0) {
      setFormError('সঠিক ফরম্যাটে লিখুন: ক্লাসের নাম | ভিডিও লিংক | সময়');
      return;
    }

    const nextLessons = [...lessons, ...added];
    const ok = await persistCurriculum(subjects, chapters, nextLessons, materials);
    if (ok) {
      setBulkText('');
      setBulkMode(false);
      showSuccess(`একসাথে ${added.length} টি ক্লাস যোগ করা হয়েছে!`);
    }
  };

  const handleMoveLesson = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= lessons.length) return;

    const reordered = [...lessons];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    const normalized = reordered.map((l, idx) => ({
      ...l,
      order_index: idx + 1,
    }));

    await persistCurriculum(subjects, chapters, normalized, materials);
  };

  const handleDeleteLesson = async (lessonId: string) => {
    setConfirmDeleteLessonId(null);
    if (editingLessonId === lessonId) {
      resetLessonForm(false);
    }
    const next = lessons
      .filter((l) => l.id !== lessonId)
      .map((l, idx) => ({ ...l, order_index: idx + 1 }));
    const nextMats = materials.map((m) =>
      m.lesson_id === lessonId ? { ...m, lesson_id: undefined } : m
    );
    const ok = await persistCurriculum(subjects, chapters, next, nextMats);
    if (ok) {
      showSuccess('ক্লাস ও ভিডিও সফলভাবে ডিলিট করা হয়েছে!');
    }
  };

  const handleStartEdit = (lesson: LessonItem) => {
    setBulkMode(false);
    setFormError(null);
    setUploadError(null);
    setEditingLessonId(lesson.id);
    setLessonTitle(lesson.title);
    const ch = chapters.find((c) => c.id === lesson.chapter_id);
    setLessonSubjectId(lesson.subject_id || ch?.subject_id || '');
    setLessonChapterId(lesson.chapter_id || '');
    const isUploaded =
      lesson.video_source === 'upload' ||
      lesson.video_url.startsWith('/api/courses/videos/');
    setVideoSource(isUploaded ? 'upload' : 'url');
    setLessonVideoUrl(lesson.video_url);
    setUploadedFileName(isUploaded ? lesson.video_url.split('/').pop() || 'Uploaded Video' : '');
    setUploadProgress(isUploaded ? 100 : 0);
    setLessonDuration(lesson.duration || '15:00');
    setLessonNotes(lesson.notes || '');
    setClassPdfTitle('');
    setClassPdfUrl('');
  };

  const subjectMap = useMemo(() => {
    const map = new Map<string, string>();
    subjects.forEach((s) => map.set(s.id, s.title));
    return map;
  }, [subjects]);

  const chapterMap = useMemo(() => {
    const map = new Map<string, ChapterItem>();
    chapters.forEach((c) => map.set(c.id, c));
    return map;
  }, [chapters]);

  const lessonTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    lessons.forEach((l) => map.set(l.id, l.title));
    return map;
  }, [lessons]);

  const availableChaptersForForm = useMemo(() => {
    if (!lessonSubjectId) return chapters;
    return chapters.filter((c) => !c.subject_id || c.subject_id === lessonSubjectId);
  }, [chapters, lessonSubjectId]);

  return (
    <div className="fixed inset-0 z-[155] flex items-center justify-center p-4 overflow-y-auto">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm"
      />

      <div className="relative bg-white dark:bg-slate-900 w-full max-w-5xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden z-10 my-6 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-slate-900 dark:bg-slate-950 text-white px-6 sm:px-8 py-5 flex items-center justify-between gap-4 shrink-0 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2 text-blue-400 text-[11px] font-bold uppercase tracking-widest">
              <Layers className="w-4 h-4" />
              Subjects, Chapters, Classes &amp; Class Note PDFs
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold mt-1 tracking-tight">
              {course.title}
            </h2>
            <p className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Course → Subject → Chapter → Class &amp; EXTRA •</span>
              <span className="text-white font-bold tabular-nums">
                {subjects.length} বিষয় · {chapters.length} অধ্যায় · {lessons.length} ক্লাস ·{' '}
                {materials.length} PDF · {extras.length} EXTRA
              </span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section Switcher: Curriculum vs EXTRA Folder */}
        <div className="bg-slate-50 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 px-6 sm:px-8 py-3 flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveModalTab('CURRICULUM')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              activeModalTab === 'CURRICULUM'
                ? 'bg-slate-900 dark:bg-blue-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>বিষয়, অধ্যায় ও ক্লাস ({lessons.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModalTab('EXTRA')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              activeModalTab === 'EXTRA'
                ? 'bg-amber-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            <span>EXTRA ফোল্ডার ({extras.length})</span>
          </button>
        </div>

        {statusBanner && (
          <div className="bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 px-8 py-3 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            {statusBanner}
          </div>
        )}

        {/* Body */}
        {activeModalTab === 'EXTRA' ? (
          <div className="flex-1 overflow-y-auto p-5 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-7">
            {/* Left Column: Add / Edit EXTRA Item */}
            <div className="lg:col-span-5">
              <div className="bg-white dark:bg-slate-800/50 rounded-2xl p-5 border-2 border-amber-200 dark:border-amber-800/60 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    {editingExtraId ? 'EXTRA আইটেম এডিট করুন' : 'EXTRA ফোল্ডারে নতুন আইটেম'}
                  </h3>
                </div>

                <form noValidate onSubmit={handleSaveExtra} className="space-y-3.5">
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      আইটেমের ধরন (Type)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
                      {[
                        { id: 'video' as const, label: 'Video' },
                        { id: 'pdf' as const, label: 'PDF' },
                        { id: 'link' as const, label: 'Link' },
                        { id: 'note' as const, label: 'Note' },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setExtraType(t.id);
                            setExtraUrl('');
                            setExtraFormError(null);
                          }}
                          className={`py-2 px-2 rounded-lg text-xs font-bold transition-all ${
                            extraType === t.id
                              ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      শিরোনাম (Title) *
                    </label>
                    <input
                      type="text"
                      value={extraTitle}
                      onChange={(e) => {
                        setExtraTitle(e.target.value);
                        if (extraFormError) setExtraFormError(null);
                      }}
                      placeholder="যেমন: Extra Problem Solving / Final Suggestion PDF"
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none focus:border-amber-500"
                    />
                  </div>

                  {extraType === 'video' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setExtraVideoSource('upload')}
                          className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${
                            extraVideoSource === 'upload'
                              ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Direct Video
                        </button>
                        <button
                          type="button"
                          onClick={() => setExtraVideoSource('url')}
                          className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${
                            extraVideoSource === 'url'
                              ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <LinkIcon className="w-3.5 h-3.5" />
                          Video Link
                        </button>
                      </div>

                      {extraVideoSource === 'upload' ? (
                        <label className="flex flex-col items-center justify-center border-2 border-dashed border-amber-200 dark:border-amber-800 hover:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 rounded-2xl p-4 cursor-pointer text-center">
                          {uploadingExtraVideo ? (
                            <>
                              <Loader2 className="w-6 h-6 text-amber-600 animate-spin mb-1.5" />
                              <span className="text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                                আপলোড হচ্ছে... {extraUploadProgress}%
                              </span>
                              {extraUploadedBytesLabel && (
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                  {extraUploadedBytesLabel}
                                </span>
                              )}
                            </>
                          ) : extraUrl && extraUrl.startsWith('/api/courses/videos/') ? (
                            <>
                              <Film className="w-6 h-6 text-emerald-600 mb-1" />
                              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate max-w-full">
                                ✓ {extraUploadedFileName || 'Video Ready'}
                              </span>
                            </>
                          ) : (
                            <>
                              <Upload className="w-6 h-6 text-amber-600 dark:text-amber-400 mb-1" />
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                EXTRA ভিডিও সিলেক্ট করুন
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                100+ Mbps Parallel Upload
                              </span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.3gp,.avi,.ogg"
                            className="hidden"
                            disabled={uploadingExtraVideo}
                            onChange={(e) => {
                              const picked = e.target.files?.[0];
                              e.target.value = '';
                              handleExtraVideoFileSelect(picked);
                            }}
                          />
                        </label>
                      ) : (
                        <input
                          type="text"
                          value={extraUrl}
                          onChange={(e) => setExtraUrl(e.target.value)}
                          placeholder="YouTube, Google Drive, বা MP4 লিংক..."
                          className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-medium outline-none"
                        />
                      )}

                      <div>
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          সময়কাল (Duration)
                        </label>
                        <input
                          type="text"
                          value={extraDuration}
                          onChange={(e) => setExtraDuration(e.target.value)}
                          placeholder="10:00"
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none tabular-nums"
                        />
                      </div>
                    </div>
                  )}

                  {extraType === 'pdf' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setExtraVideoSource('upload')}
                          className={`py-2 px-3 rounded-lg text-xs font-bold ${
                            extraVideoSource === 'upload'
                              ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          Upload PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => setExtraVideoSource('url')}
                          className={`py-2 px-3 rounded-lg text-xs font-bold ${
                            extraVideoSource === 'url'
                              ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          PDF Link
                        </button>
                      </div>

                      {extraVideoSource === 'upload' ? (
                        <label className="flex items-center justify-center gap-2 border-2 border-dashed border-amber-200 dark:border-amber-800 hover:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 rounded-xl py-3 px-4 cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200">
                          {uploadingExtraPdf ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                              <span>PDF আপলোড হচ্ছে...</span>
                            </>
                          ) : extraUrl && extraUrl.includes('/materials/stored/') ? (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              ✓ EXTRA PDF আপলোড হয়েছে
                            </span>
                          ) : (
                            <>
                              <Upload className="w-4 h-4 text-amber-600" />
                              <span>PDF ফাইল সিলেক্ট করুন (.pdf)</span>
                            </>
                          )}
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            className="hidden"
                            disabled={uploadingExtraPdf}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              handleExtraPdfUpload(f);
                            }}
                          />
                        </label>
                      ) : (
                        <input
                          type="url"
                          value={extraUrl}
                          onChange={(e) => setExtraUrl(e.target.value)}
                          placeholder="https://.../extra-sheet.pdf"
                          className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-medium outline-none"
                        />
                      )}
                    </div>
                  )}

                  {extraType === 'link' && (
                    <div>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        রিসোর্স লিংক (URL) *
                      </label>
                      <input
                        type="url"
                        value={extraUrl}
                        onChange={(e) => setExtraUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-medium outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      {extraType === 'note' ? 'নোটের বিবরণ *' : 'সংক্ষিপ্ত বিবরণ (Optional)'}
                    </label>
                    <textarea
                      rows={3}
                      value={extraDescription}
                      onChange={(e) => setExtraDescription(e.target.value)}
                      placeholder="শিক্ষার্থীদের জন্য নির্দেশনা বা অতিরিক্ত তথ্য লিখুন..."
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-medium outline-none"
                    />
                  </div>

                  {extraFormError && (
                    <div className="flex items-start gap-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-3.5 py-2.5 rounded-xl text-xs font-bold">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{extraFormError}</span>
                    </div>
                  )}

                  <div className="space-y-2 pt-1">
                    <button
                      type="submit"
                      disabled={saving || uploadingExtraVideo || uploadingExtraPdf}
                      className="w-full py-3 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                    >
                      {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      {editingExtraId ? 'EXTRA আইটেম আপডেট করুন' : 'EXTRA ফোল্ডারে যোগ করুন'}
                    </button>
                    {editingExtraId && (
                      <button
                        type="button"
                        onClick={resetExtraForm}
                        className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>
                </form>
              </div>
            </div>

            {/* Right Column: List of EXTRA Items */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  EXTRA ফোল্ডারের আইটেমসমূহ ({extras.length} টি)
                </h3>
              </div>

              {extras.length === 0 ? (
                <div className="bg-slate-50 dark:bg-slate-800/40 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl p-12 text-center">
                  <FolderOpen className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                  <p className="font-bold text-slate-500 dark:text-slate-300 text-sm">
                    এই কোর্সের EXTRA ফোল্ডারে এখনো কোনো কনটেন্ট যোগ করা হয়নি।
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    বাম পাশ থেকে অতিরিক্ত ভিডিও, PDF, লিংক বা নোট যোগ করুন।
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {extras.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`p-4 rounded-2xl border flex items-center justify-between gap-4 ${
                        editingExtraId === item.id
                          ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-amber-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {item.type === 'video' ? (
                            <Video className="w-4 h-4" />
                          ) : item.type === 'pdf' ? (
                            <FileText className="w-4 h-4" />
                          ) : item.type === 'link' ? (
                            <ExternalLink className="w-4 h-4" />
                          ) : (
                            <StickyNote className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 dark:text-white text-sm truncate">
                            {idx + 1}. {item.title}
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {item.type.toUpperCase()}
                            {item.duration ? ` · ${item.duration}` : ''}
                            {item.fileExists === false ? ' · File Missing' : ''}
                            {item.description ? ` · ${item.description.slice(0, 50)}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStartEditExtra(item)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-amber-600"
                          title="Edit Extra Item"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteExtraId === item.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteExtra(item.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                            >
                              ডিলিট করুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteExtraId(null)}
                              className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 text-xs font-bold"
                            >
                              বাতিল
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExtraId(item.id)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-red-500"
                            title="Delete Extra Item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
        <div className="flex-1 overflow-y-auto p-5 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-7">
          {/* Left Column: Subjects -> Chapters -> Add Class + Class PDF -> General PDF */}
          <div className="lg:col-span-5 space-y-5">
            {/* Step 1: Subjects Section */}
            <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <BookMarked className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  ১. বিষয়সমূহ (Subjects)
                </h3>
                <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                  {subjects.length} টি
                </span>
              </div>

              <form onSubmit={handleAddSubject} className="flex gap-2">
                <input
                  type="text"
                  value={newSubjectTitle}
                  onChange={(e) => setNewSubjectTitle(e.target.value)}
                  placeholder="যেমন: Chemistry 1st Paper / জীববিজ্ঞান"
                  className="flex-1 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-colors shrink-0 disabled:opacity-50"
                >
                  + বিষয়
                </button>
              </form>

              {subjects.length > 0 && (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {subjects.map((sub, idx) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      <span className="truncate">
                        {idx + 1}. {sub.title}
                      </span>
                      {confirmDeleteSubjectId === sub.id ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDeleteSubject(sub.id)}
                            className="px-2 py-1 rounded-md bg-red-600 text-white text-[10px] font-bold"
                          >
                            মুছুন
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSubjectId(null)}
                            className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold"
                          >
                            বাতিল
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSubjectId(sub.id)}
                          className="text-slate-400 hover:text-red-500 p-1 shrink-0"
                          title="Delete Subject"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Step 2: Chapters Section */}
            <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FolderPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  ২. অধ্যায়সমূহ (Chapters)
                </h3>
                <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                  {chapters.length} টি
                </span>
              </div>

              <form onSubmit={handleAddChapter} className="space-y-2">
                {subjects.length > 0 && (
                  <select
                    value={newChapterSubjectId}
                    onChange={(e) => setNewChapterSubjectId(e.target.value)}
                    className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-semibold outline-none focus:border-blue-600"
                  >
                    <option value="">সাধারণ বিষয় (Default Subject)</option>
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        বিষয়: {sub.title}
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newChapterTitle}
                    onChange={(e) => setNewChapterTitle(e.target.value)}
                    placeholder="নতুন অধ্যায়ের নাম লিখুন..."
                    className="flex-1 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none focus:border-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-3.5 py-2 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors shrink-0 disabled:opacity-50"
                  >
                    + অধ্যায়
                  </button>
                </div>
              </form>

              {chapters.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {chapters.map((ch, idx) => (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      <div className="min-w-0">
                        <p className="truncate">
                          {idx + 1}. {ch.title}
                        </p>
                        {ch.subject_id && subjectMap.has(ch.subject_id) && (
                          <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold truncate">
                            {subjectMap.get(ch.subject_id)}
                          </p>
                        )}
                      </div>
                      {confirmDeleteChapterId === ch.id ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDeleteChapter(ch.id)}
                            className="px-2 py-1 rounded-md bg-red-600 text-white text-[10px] font-bold hover:bg-red-700"
                          >
                            মুছুন
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteChapterId(null)}
                            className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold"
                          >
                            বাতিল
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteChapterId(ch.id)}
                          className="text-slate-400 hover:text-red-500 p-1 shrink-0"
                          title="Delete Chapter"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Step 3: Add / Edit Class + Class Note PDF Form */}
            <div className="bg-white dark:bg-slate-800/50 rounded-2xl p-5 border-2 border-blue-100 dark:border-blue-900/60 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Video className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  {editingLessonId
                    ? 'ক্লাস এডিট করুন'
                    : bulkMode
                    ? 'একসাথে অনেক ক্লাস'
                    : '৩. নতুন ক্লাস ও নোট PDF'}
                </h3>

                {!editingLessonId && (
                  <button
                    type="button"
                    onClick={() => {
                      setBulkMode(!bulkMode);
                      setFormError(null);
                    }}
                    className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 flex items-center gap-1"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    {bulkMode ? 'Single Mode' : 'Bulk Add'}
                  </button>
                )}
              </div>

              {bulkMode ? (
                <form onSubmit={handleBulkAdd} className="space-y-3">
                  {subjects.length > 0 && (
                    <div>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        বিষয় (Subject)
                      </label>
                      <select
                        value={bulkSubjectId}
                        onChange={(e) => setBulkSubjectId(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none"
                      >
                        <option value="">সাধারণ বিষয় (Default)</option>
                        {subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      অধ্যায় (Chapter - Optional)
                    </label>
                    <select
                      value={bulkChapterId}
                      onChange={(e) => setBulkChapterId(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none"
                    >
                      <option value="">সাধারণ ক্লাস (Default Chapter)</option>
                      {chapters
                        .filter((c) => !bulkSubjectId || !c.subject_id || c.subject_id === bulkSubjectId)
                        .map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.title}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      প্রতি লাইনে ১টি ক্লাস: Title | Video URL | Duration
                    </label>
                    <textarea
                      required
                      rows={5}
                      value={bulkText}
                      onChange={(e) => setBulkText(e.target.value)}
                      placeholder={`লেকচার ০১: ভেক্টর পরিচিতি | https://www.youtube.com/watch?v=... | 25:00`}
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-mono outline-none focus:border-blue-600"
                    />
                  </div>

                  {formError && (
                    <div className="flex items-start gap-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-3.5 py-2.5 rounded-xl text-xs font-bold">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs"
                  >
                    সবগুলো ক্লাস যোগ করুন
                  </button>
                </form>
              ) : (
                <form
                  noValidate
                  onSubmit={(e) => handleSaveLesson(e, false)}
                  className="space-y-3.5"
                >
                  <div>
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                      ক্লাসের নাম (Class Title) *
                    </label>
                    <input
                      type="text"
                      value={lessonTitle}
                      onChange={(e) => {
                        setLessonTitle(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="যেমন: লেকচার ০১ - ভেক্টর ও স্কেলার রাশি"
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {subjects.length > 0 && (
                      <div>
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          বিষয় (Subject)
                        </label>
                        <select
                          value={lessonSubjectId}
                          onChange={(e) => {
                            const nextSub = e.target.value;
                            setLessonSubjectId(nextSub);
                            const chObj = chapters.find((c) => c.id === lessonChapterId);
                            if (chObj && nextSub && chObj.subject_id && chObj.subject_id !== nextSub) {
                              setLessonChapterId('');
                            }
                          }}
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none focus:border-blue-600"
                        >
                          <option value="">সাধারণ বিষয়</option>
                          {subjects.map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {sub.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className={subjects.length > 0 ? '' : 'sm:col-span-2'}>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        অধ্যায় (Chapter)
                      </label>
                      <select
                        value={lessonChapterId}
                        onChange={(e) => {
                          const nextCh = e.target.value;
                          setLessonChapterId(nextCh);
                          const chObj = chapters.find((c) => c.id === nextCh);
                          if (chObj?.subject_id) {
                            setLessonSubjectId(chObj.subject_id);
                          }
                        }}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none focus:border-blue-600"
                      >
                        <option value="">সাধারণ অধ্যায়</option>
                        {availableChaptersForForm.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Video Source Tabs */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">
                      ভিডিও সোর্স (Video Source) *
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setVideoSource('upload');
                          setUploadError(null);
                          setFormError(null);
                        }}
                        className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                          videoSource === 'upload'
                            ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Direct Video
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVideoSource('url');
                          setUploadError(null);
                          setFormError(null);
                        }}
                        className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                          videoSource === 'url'
                            ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <LinkIcon className="w-3.5 h-3.5" />
                        Video Link
                      </button>
                    </div>

                    {videoSource === 'upload' ? (
                      <div className="space-y-2">
                        <label className="flex flex-col items-center justify-center border-2 border-dashed border-blue-200 dark:border-blue-800 hover:border-blue-500 bg-blue-50/40 dark:bg-blue-950/30 rounded-2xl p-4 cursor-pointer transition-colors text-center">
                          {uploadingVideo ? (
                            <>
                              <Loader2 className="w-6 h-6 text-blue-600 animate-spin mb-1.5" />
                              <span className="text-xs font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                                আপলোড হচ্ছে... {uploadProgress}%
                              </span>
                              {uploadedBytesLabel && (
                                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                  {uploadedBytesLabel}
                                </span>
                              )}
                              <div className="w-full bg-blue-100 dark:bg-slate-800 h-2 rounded-full mt-2 overflow-hidden">
                                <div
                                  className="bg-blue-600 h-full transition-all duration-200"
                                  style={{ width: `${uploadProgress}%` }}
                                />
                              </div>
                            </>
                          ) : lessonVideoUrl &&
                            lessonVideoUrl.startsWith('/api/courses/videos/') ? (
                            <>
                              <Film className="w-6 h-6 text-emerald-600 mb-1" />
                              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate max-w-full">
                                ✓ {uploadedFileName || 'Video Ready'}
                              </span>
                            </>
                          ) : (
                            <>
                              <Upload className="w-6 h-6 text-blue-600 dark:text-blue-400 mb-1" />
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                ডিভাইস থেকে ভিডিও সিলেক্ট করুন
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                MP4, WebM, MOV, MKV • 100+ Mbps Parallel Upload · 10,000,000+ TB Capability
                              </span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="video/*,.mp4,.webm,.mov,.m4v,.mkv,.3gp,.avi,.ogg"
                            className="hidden"
                            disabled={uploadingVideo}
                            onChange={(e) => {
                              const picked = e.target.files?.[0];
                              e.target.value = '';
                              handleDirectVideoFileSelect(picked);
                            }}
                          />
                        </label>

                        {lessonVideoUrl &&
                          lessonVideoUrl.startsWith('/api/courses/videos/') && (
                            <div className="space-y-2">
                              <video
                                src={lessonVideoUrl}
                                controls
                                className="w-full rounded-xl max-h-32 bg-black"
                              />
                              <button
                                type="button"
                                onClick={handleRemoveDraftVideo}
                                className="w-full py-2 px-3 rounded-xl bg-red-50 dark:bg-red-950/50 hover:bg-red-100 text-red-600 dark:text-red-400 text-xs font-bold flex items-center justify-center gap-1.5 border border-red-200 dark:border-red-800 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                ভিডিও সরিয়ে দিন
                              </button>
                            </div>
                          )}
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={lessonVideoUrl}
                        onChange={(e) => {
                          setLessonVideoUrl(e.target.value);
                          if (formError) setFormError(null);
                          if (uploadError) setUploadError(null);
                        }}
                        placeholder="YouTube, Google Drive, বা MP4 লিংক..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-medium outline-none focus:border-blue-600"
                      />
                    )}

                    {uploadError && (
                      <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                        {uploadError}
                      </p>
                    )}
                  </div>

                  {/* Duration & Notes */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        সময়কাল (Duration)
                      </label>
                      <input
                        type="text"
                        value={lessonDuration}
                        onChange={(e) => setLessonDuration(e.target.value)}
                        placeholder="25:00"
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        সংক্ষিপ্ত নোট (Optional)
                      </label>
                      <input
                        type="text"
                        value={lessonNotes}
                        onChange={(e) => setLessonNotes(e.target.value)}
                        placeholder="টপিক সারাংশ..."
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-medium outline-none"
                      />
                    </div>
                  </div>

                  {/* Inline Class Note PDF Attach */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        এই ক্লাসের নোট PDF (ঐচ্ছিক)
                      </span>
                      <div className="flex items-center gap-1 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setClassPdfSource('upload')}
                          className={`px-2 py-0.5 rounded ${
                            classPdfSource === 'upload'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-500'
                          }`}
                        >
                          Upload
                        </button>
                        <button
                          type="button"
                          onClick={() => setClassPdfSource('url')}
                          className={`px-2 py-0.5 rounded ${
                            classPdfSource === 'url'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-500'
                          }`}
                        >
                          Link
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={classPdfTitle}
                      onChange={(e) => setClassPdfTitle(e.target.value)}
                      placeholder="PDF নোটের নাম (যেমন: ভেক্টর হ্যান্ডনোট)"
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-xs font-medium outline-none"
                    />

                    {classPdfSource === 'upload' ? (
                      <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-white dark:bg-slate-800 rounded-lg py-2 px-3 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {uploadingClassPdf ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                            <span>PDF আপলোড হচ্ছে...</span>
                          </>
                        ) : classPdfUrl ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            ✓ ক্লাস নোট PDF সংযুক্ত হয়েছে
                          </span>
                        ) : (
                          <>
                            <Upload className="w-3.5 h-3.5 text-blue-600" />
                            <span>ক্লাস নোট PDF আপলোড করুন (.pdf)</span>
                          </>
                        )}
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          className="hidden"
                          disabled={uploadingClassPdf}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            handleInlineClassPdfUpload(f);
                          }}
                        />
                      </label>
                    ) : (
                      <input
                        type="url"
                        value={classPdfUrl}
                        onChange={(e) => setClassPdfUrl(e.target.value)}
                        placeholder="https://.../class-note.pdf"
                        className="w-full px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg text-xs font-medium outline-none"
                      />
                    )}
                  </div>

                  {formError && (
                    <div className="flex items-start gap-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-3.5 py-2.5 rounded-xl text-xs font-bold">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="space-y-2 pt-1">
                    <button
                      type="submit"
                      disabled={saving || uploadingVideo || uploadingClassPdf}
                      className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                    >
                      {saving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      {editingLessonId ? 'ক্লাস আপডেট করুন' : 'ক্লাস যোগ করুন'}
                    </button>

                    {!editingLessonId && (
                      <button
                        type="button"
                        disabled={saving || uploadingVideo || uploadingClassPdf}
                        onClick={(e) => handleSaveLesson(e, true)}
                        className="w-full py-2.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2"
                      >
                        সেভ করে আরেকটি ক্লাস যোগ করুন
                      </button>
                    )}

                    {editingLessonId && (
                      <button
                        type="button"
                        onClick={() => resetLessonForm(false)}
                        className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>

            {/* Standalone Lecture PDFs / Notes Form */}
            <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                লেকচার PDF / ক্লাস শিট যোগ করুন
              </h3>
              <form onSubmit={handleAddMaterial} className="space-y-2.5">
                <input
                  type="text"
                  value={materialTitle}
                  onChange={(e) => setMaterialTitle(e.target.value)}
                  placeholder="শিটের নাম (যেমন: ভেক্টর লেকচার নোট PDF)"
                  className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-semibold outline-none focus:border-blue-600"
                />

                {lessons.length > 0 && (
                  <select
                    value={materialLessonId}
                    onChange={(e) => setMaterialLessonId(e.target.value)}
                    className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-semibold outline-none"
                  >
                    <option value="">সাধারণ কোর্স নোট (সকল ক্লাস)</option>
                    {lessons.map((l, idx) => (
                      <option key={l.id} value={l.id}>
                        ক্লাস {idx + 1}: {l.title}
                      </option>
                    ))}
                  </select>
                )}

                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setMaterialSource('upload')}
                    className={`py-1.5 rounded-lg text-[11px] font-bold ${
                      materialSource === 'upload'
                        ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Upload PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setMaterialSource('url')}
                    className={`py-1.5 rounded-lg text-[11px] font-bold ${
                      materialSource === 'url'
                        ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    PDF Link
                  </button>
                </div>

                {materialSource === 'upload' ? (
                  <label className="flex items-center justify-center gap-2 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-white dark:bg-slate-900 rounded-xl py-3 px-4 cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200">
                    {uploadingMaterial ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                        <span>PDF আপলোড হচ্ছে...</span>
                      </>
                    ) : materialUrl.includes('/materials/stored/') ? (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        ✓ PDF আপলোড হয়েছে
                      </span>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 text-blue-600" />
                        <span>PDF ফাইল সিলেক্ট করুন (.pdf)</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      disabled={uploadingMaterial}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleMaterialPdfUpload(f);
                      }}
                    />
                  </label>
                ) : (
                  <input
                    type="url"
                    value={materialUrl}
                    onChange={(e) => setMaterialUrl(e.target.value)}
                    placeholder="https://.../lecture-note.pdf"
                    className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-xs font-medium outline-none focus:border-blue-600"
                  />
                )}

                {materialError && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                    {materialError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={saving || uploadingMaterial}
                  className="w-full py-2.5 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 text-white rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  + PDF যোগ করুন
                </button>
              </form>
            </div>
          </div>

          {/* Right Column: Class List + PDF List */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                কোর্সের ক্লাস তালিকা ({lessons.length} টি ক্লাস)
              </h3>
              <span className="text-[11px] font-bold px-3 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                Subject → Chapter → Class
              </span>
            </div>

            {lessons.length === 0 ? (
              <div className="bg-slate-50 dark:bg-slate-800/40 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl p-12 text-center">
                <PlayCircle className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <p className="font-bold text-slate-500 dark:text-slate-300 text-sm">
                  এই কোর্সে এখনো কোনো ক্লাস যোগ করা হয়নি।
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  বাম পাশ থেকে বিষয় ও অধ্যায় তৈরি করে নতুন ক্লাস ও নোট PDF যোগ করুন।
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {lessons.map((lesson, idx) => {
                  const isDirectUpload =
                    lesson.video_source === 'upload' ||
                    lesson.video_url.startsWith('/api/courses/videos/');
                  const isConfirmingDelete = confirmDeleteLessonId === lesson.id;
                  const chObj = lesson.chapter_id ? chapterMap.get(lesson.chapter_id) : undefined;
                  const effectiveSubId = lesson.subject_id || chObj?.subject_id;
                  const attachedPdfCount = materials.filter(
                    (m) => m.lesson_id === lesson.id
                  ).length;

                  return (
                    <div
                      key={lesson.id}
                      className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-4 ${
                        editingLessonId === lesson.id
                          ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-700 text-white font-bold text-xs flex items-center justify-center shrink-0 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 dark:text-white text-sm truncate">
                            {lesson.title}
                          </h4>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                            {effectiveSubId && subjectMap.has(effectiveSubId) && (
                              <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold">
                                {subjectMap.get(effectiveSubId)}
                              </span>
                            )}
                            {chObj && (
                              <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold">
                                {chObj.title}
                              </span>
                            )}
                            {isDirectUpload ? (
                              lesson.fileExists === false ? (
                                <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-bold">
                                  File Missing
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold">
                                  Direct Video
                                </span>
                              )
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold">
                                Link
                              </span>
                            )}
                            {attachedPdfCount > 0 && (
                              <span className="px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 font-bold">
                                {attachedPdfCount} PDF Note
                              </span>
                            )}
                            <span className="tabular-nums">{lesson.duration}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveLesson(idx, -1)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === lessons.length - 1}
                          onClick={() => handleMoveLesson(idx, 1)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEdit(lesson)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-blue-600"
                          title="Edit Class"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>

                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteLesson(lesson.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                            >
                              ডিলিট করুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteLessonId(null)}
                              className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 text-xs font-bold"
                            >
                              বাতিল
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteLessonId(lesson.id)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-red-500"
                            title="Delete Class"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Lecture PDFs List */}
            {materials.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-3">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  সংযুক্ত লেকচার PDF ({materials.length} টি)
                </h4>
                <div className="space-y-2">
                  {materials.map((mat) => (
                    <div
                      key={mat.id}
                      className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {mat.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {mat.lesson_id && lessonTitleMap.has(mat.lesson_id)
                              ? `ক্লাস: ${lessonTitleMap.get(mat.lesson_id)}`
                              : 'কোর্স লেকচার শিট'}{' '}
                            · {mat.source === 'upload' ? 'Protected PDF' : 'PDF Link'}
                          </p>
                        </div>
                      </div>
                      {confirmDeleteMaterialId === mat.id ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDeleteMaterial(mat.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                          >
                            ডিলিট
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMaterialId(null)}
                            className="px-2 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                          >
                            বাতিল
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMaterialId(mat.id)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-300 hover:text-red-500 shrink-0"
                          title="Delete PDF"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
