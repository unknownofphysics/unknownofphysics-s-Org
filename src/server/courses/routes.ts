import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import express, { type Request, type Response } from 'express';
import {
  signMediaAccessToken,
  verifyCourseAccess,
  verifyMediaAccessToken,
} from '../access/accessGuard.ts';
import { broadcastNotification } from '../notifications/store.ts';
import { listAllEnrollments } from '../payments/store.ts';
import {
  getDataDir,
  notifyDataFileChanged,
  notifyDataFileDeleted,
  registerDataCacheReset,
} from '../storage/dataDir.ts';

const execFileAsync = promisify(execFile);

export interface SubjectRecord {
  id: string;
  course_id: string;
  title: string;
  description?: string;
  order_index: number;
}

export interface ChapterRecord {
  id: string;
  course_id: string;
  subject_id?: string;
  title: string;
  order_index: number;
}

export interface LessonRecord {
  id: string;
  course_id: string;
  subject_id?: string;
  chapter_id?: string;
  title: string;
  video_url: string;
  streamUrl?: string;
  video_source?: 'url' | 'upload';
  mimeType?: string;
  duration: string;
  notes?: string;
  order_index: number;
  fileExists?: boolean;
}

export interface CourseMaterialRecord {
  id: string;
  course_id: string;
  lesson_id?: string;
  title: string;
  file_url: string;
  downloadUrl?: string;
  source: 'upload' | 'url';
  mime_type: string;
  created_at: string;
  fileExists?: boolean;
}

export interface ExtraItemRecord {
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
  created_at: string;
  fileExists?: boolean;
  streamUrl?: string;
  downloadUrl?: string;
}

import { requireFullAdminAuth } from '../admin/authRoutes.ts';
import { getCourseFromCatalog } from '../payments/store.ts';

export interface CourseCatalogItem {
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
  accessExpiresAt?: string | null;
  fbGroupUrl?: string;
  telegramGroupUrl?: string;
  isRecentAnnounced?: boolean;
}

export interface MentorCatalogItem {
  id: string;
  name: string;
  role: string;
  bio: string;
  imageUrl?: string;
  specialties: string[];
  affiliation?: string;
}

export interface GalleryImageItem {
  id: string;
  url: string;
  caption?: string;
  createdAt?: string;
}

export interface FooterSlideItem {
  id: string;
  imageUrl: string;
  title?: string;
  subtitle?: string;
  linkUrl?: string;
  createdAt?: string;
}

export interface SiteSettingsRecord {
  ownerName: string;
  ownerTitle: string;
  ownerImage: string;
  developerName: string;
  developerTitle: string;
  developerImage: string;
  facebookUrl: string;
  youtubeUrl: string;
  bkashNumber: string;
  nagadNumber: string;
  rocketNumber: string;
  ownerOrganization: string;
  freeFolderLogoUrl?: string;
  paidFolderLogoUrl?: string;
  categoryLogos?: Record<string, string>;
  galleryImages?: GalleryImageItem[];
  footerSlides?: FooterSlideItem[];
  footerCarouselIntervalMs?: number;
  officialFbGroupUrl?: string;
  officialTelegramGroupUrl?: string;
  officialWhatsappNumber?: string;
}

interface CurriculumState {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  lessons: LessonRecord[];
  materials: CourseMaterialRecord[];
  extras: ExtraItemRecord[];
}

interface SiteCatalogState {
  courses: CourseCatalogItem[] | null;
  mentors: MentorCatalogItem[] | null;
  settings: SiteSettingsRecord | null;
}

interface PendingUploadSession {
  uploadId: string;
  tempPath: string;
  finalFilename: string;
  ext: string;
  mimeType: string;
  totalSize: number;
  chunkSize: number;
  bytesWritten: number;
  receivedChunks: Map<number, number>;
  createdAt: number;
}

const DATA_DIR = getDataDir();
const CURRICULUM_FILE = path.join(DATA_DIR, 'curriculum-db.json');
const SITE_DB_FILE = path.join(DATA_DIR, 'site-db.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'progress-db.json');
const VIDEOS_DIR = path.join(DATA_DIR, 'videos');
const CHUNK_TMP_DIR = path.join(VIDEOS_DIR, '_chunks');
const RENDITIONS_DIR = path.join(VIDEOS_DIR, '_renditions');
const MATERIALS_DIR = path.join(DATA_DIR, 'materials');
const GALLERY_DIR = path.join(DATA_DIR, 'gallery');

// Cap open-ended Range: bytes=start- chunks at 4 MB so large (1GB+) MP4s stream & seek reliably through reverse proxies
const STREAM_CHUNK_BYTES = 4 * 1024 * 1024;
const SAFE_VIDEO_FILENAME_RE = /^vid_[a-zA-Z0-9-]+\.(mp4|webm|mov|m4v|ogg|ogv|mkv|3gp|avi)$/;
const SAFE_MATERIAL_FILENAME_RE = /^mat_[a-zA-Z0-9-]+\.pdf$/;
const SAFE_GALLERY_FILENAME_RE = /^gal_[a-zA-Z0-9-]+\.(png|jpg|jpeg|webp|gif)$/;

const GALLERY_EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const ALLOWED_VIDEO_EXTS: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.ogg': 'video/ogg',
  '.ogv': 'video/ogg',
  '.mkv': 'video/x-matroska',
  '.3gp': 'video/3gpp',
  '.avi': 'video/x-msvideo',
};

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/mp4v-es': '.m4v',
  'video/ogg': '.ogg',
  'video/x-matroska': '.mkv',
  'video/3gpp': '.3gp',
  'video/x-msvideo': '.avi',
  'video/avi': '.avi',
};

interface ProgressDbState {
  records: Record<string, string[]>;
}

let memoryCurriculum: CurriculumState | null = null;
let memorySiteCatalog: SiteCatalogState | null = null;
let memoryProgressState: ProgressDbState | null = null;
const pendingUploads = new Map<string, PendingUploadSession>();

registerDataCacheReset(() => {
  memoryCurriculum = null;
  memorySiteCatalog = null;
  memoryProgressState = null;
});

function ensureVideosDir(): void {
  if (!fs.existsSync(VIDEOS_DIR)) {
    fs.mkdirSync(VIDEOS_DIR, { recursive: true });
  }
  if (!fs.existsSync(CHUNK_TMP_DIR)) {
    fs.mkdirSync(CHUNK_TMP_DIR, { recursive: true });
  }
  if (!fs.existsSync(RENDITIONS_DIR)) {
    fs.mkdirSync(RENDITIONS_DIR, { recursive: true });
  }
}

function ensureMaterialsDir(): void {
  if (!fs.existsSync(MATERIALS_DIR)) {
    fs.mkdirSync(MATERIALS_DIR, { recursive: true });
  }
}

function ensureGalleryDir(): void {
  if (!fs.existsSync(GALLERY_DIR)) {
    fs.mkdirSync(GALLERY_DIR, { recursive: true });
  }
}

function detectGalleryImageExt(filename: string, mime: string, buf: Buffer): string | null {
  const lowerName = filename.toLowerCase();
  const lowerMime = mime.toLowerCase();
  if (lowerName.endsWith('.png') || lowerMime.includes('png')) return '.png';
  if (lowerName.endsWith('.webp') || lowerMime.includes('webp')) return '.webp';
  if (lowerName.endsWith('.gif') || lowerMime.includes('gif')) return '.gif';
  if (
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerMime.includes('jpeg') ||
    lowerMime.includes('jpg')
  ) {
    return '.jpg';
  }
  // Check magic bytes for PNG / JPEG / GIF / WEBP
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return '.png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg';
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return '.gif';
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return '.webp';
  }
  return null;
}

function getRenditionPath(filename: string, quality: '720p' | '480p'): string {
  return path.resolve(RENDITIONS_DIR, `${filename}.${quality}.mp4`);
}

async function generateQualityRenditions(masterPath: string, filename: string): Promise<void> {
  ensureVideosDir();
  const presets: Array<{ label: '720p' | '480p'; height: number; crf: string }> = [
    { label: '720p', height: 720, crf: '24' },
    { label: '480p', height: 480, crf: '26' },
  ];

  for (const preset of presets) {
    const outPath = getRenditionPath(filename, preset.label);
    const tmpPath = `${outPath}.part.mp4`;
    if (fs.existsSync(outPath)) continue;
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-v',
          'error',
          '-i',
          masterPath,
          '-vf',
          `scale=-2:min(ih\\,${preset.height})`,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          preset.crf,
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
          tmpPath,
        ],
        { timeout: 600000 }
      );
      if (fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 0) {
        fs.renameSync(tmpPath, outPath);
      }
    } catch {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
  }
}

async function optimizeMp4Faststart(filePath: string, ext: string): Promise<void> {
  if (!['.mp4', '.m4v', '.mov'].includes(ext.toLowerCase())) return;
  const tmpFastPath = `${filePath}.faststart${ext}`;
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-v', 'error', '-i', filePath, '-c', 'copy', '-movflags', '+faststart', tmpFastPath],
      { timeout: 120000 }
    );
    if (fs.existsSync(tmpFastPath) && fs.statSync(tmpFastPath).size > 0) {
      fs.renameSync(tmpFastPath, filePath);
      const base = path.basename(filePath);
      if (SAFE_VIDEO_FILENAME_RE.test(base)) {
        notifyDataFileChanged(`videos/${base}`);
      }
    }
  } catch {
    try {
      if (fs.existsSync(tmpFastPath)) fs.unlinkSync(tmpFastPath);
    } catch {
      // ignore
    }
  }
  const filename = path.basename(filePath);
  if (SAFE_VIDEO_FILENAME_RE.test(filename)) {
    generateQualityRenditions(filePath, filename).catch(() => undefined);
  }
}

function resolveVideoExtension(rawName: string, rawMime: string): string {
  let decodedName = rawName;
  try {
    decodedName = decodeURIComponent(rawName);
  } catch {
    decodedName = rawName;
  }
  const contentType = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const rawExt = path.extname(decodedName).toLowerCase();
  if (ALLOWED_VIDEO_EXTS[rawExt]) return rawExt;
  if (MIME_TO_EXT[contentType]) return MIME_TO_EXT[contentType];
  if (contentType.startsWith('video/')) return '.mp4';
  return '';
}

function extractUploadedVideoFilename(rawUrl: string): string | null {
  const clean = (rawUrl || '').trim().split('?')[0];
  if (!clean.startsWith('/api/courses/videos/')) return null;
  const filename = clean.slice('/api/courses/videos/'.length);
  return SAFE_VIDEO_FILENAME_RE.test(filename) ? filename : null;
}

function extractUploadedMaterialFilename(rawUrl: string): string | null {
  const clean = (rawUrl || '').trim().split('?')[0];
  if (SAFE_MATERIAL_FILENAME_RE.test(clean)) return clean;
  const prefix = '/api/courses/materials/stored/';
  if (clean.startsWith(prefix)) {
    const filename = clean.slice(prefix.length);
    return SAFE_MATERIAL_FILENAME_RE.test(filename) ? filename : null;
  }
  return null;
}

function checkLessonFileExists(lesson: LessonRecord): boolean {
  const url = (lesson.video_url || '').trim();
  const filename = extractUploadedVideoFilename(url);
  if (!filename) return Boolean(url);
  const resolved = path.resolve(VIDEOS_DIR, filename);
  return resolved.startsWith(VIDEOS_DIR + path.sep) && fs.existsSync(resolved);
}

function checkMaterialFileExists(material: CourseMaterialRecord): boolean {
  const filename = extractUploadedMaterialFilename(material.file_url);
  if (!filename) return Boolean((material.file_url || '').trim());
  const resolved = path.resolve(MATERIALS_DIR, filename);
  return resolved.startsWith(MATERIALS_DIR + path.sep) && fs.existsSync(resolved);
}

function annotateLessons(lessons: LessonRecord[]): LessonRecord[] {
  return lessons.map((l) => {
    const cleanUrl = (l.video_url || '').trim().split('?')[0];
    const ext = path.extname(cleanUrl).toLowerCase();
    return {
      ...l,
      fileExists: checkLessonFileExists(l),
      mimeType: ALLOWED_VIDEO_EXTS[ext] || l.mimeType,
    };
  });
}

function annotateMaterials(materials: CourseMaterialRecord[]): CourseMaterialRecord[] {
  return materials.map((m) => ({
    ...m,
    fileExists: checkMaterialFileExists(m),
  }));
}

function annotateExtras(extras: ExtraItemRecord[]): ExtraItemRecord[] {
  return extras.map((ex) => {
    const cleanUrl = (ex.url || '').trim().split('?')[0];
    if (ex.type === 'video') {
      const fn = extractUploadedVideoFilename(cleanUrl);
      const ext = path.extname(cleanUrl).toLowerCase();
      const exists = fn
        ? path.resolve(VIDEOS_DIR, fn).startsWith(VIDEOS_DIR + path.sep) &&
          fs.existsSync(path.resolve(VIDEOS_DIR, fn))
        : Boolean(cleanUrl);
      return {
        ...ex,
        fileExists: exists,
        mimeType: ALLOWED_VIDEO_EXTS[ext] || ex.mimeType,
      };
    }
    if (ex.type === 'pdf') {
      const fn = extractUploadedMaterialFilename(cleanUrl);
      const exists = fn
        ? path.resolve(MATERIALS_DIR, fn).startsWith(MATERIALS_DIR + path.sep) &&
          fs.existsSync(path.resolve(MATERIALS_DIR, fn))
        : Boolean(cleanUrl);
      return {
        ...ex,
        fileExists: exists,
      };
    }
    return {
      ...ex,
      fileExists: true,
    };
  });
}

function deleteUnreferencedVideoFiles(
  removedUrls: string[],
  remainingLessons: LessonRecord[],
  remainingExtras: ExtraItemRecord[] = []
): void {
  const activeFilenames = new Set<string>();
  for (const lesson of remainingLessons) {
    const fn = extractUploadedVideoFilename(lesson.video_url);
    if (fn) activeFilenames.add(fn);
  }
  for (const ex of remainingExtras) {
    if (ex.type === 'video' && ex.url) {
      const fn = extractUploadedVideoFilename(ex.url);
      if (fn) activeFilenames.add(fn);
    }
  }

  for (const url of removedUrls) {
    const fn = extractUploadedVideoFilename(url);
    if (!fn || activeFilenames.has(fn)) continue;
    const resolved = path.resolve(VIDEOS_DIR, fn);
    if (resolved.startsWith(VIDEOS_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
        notifyDataFileDeleted(`videos/${fn}`);
      } catch {
        // best effort cleanup
      }
    }
  }
}

function deleteUnreferencedMaterialFiles(
  removedUrls: string[],
  remainingMaterials: CourseMaterialRecord[],
  remainingExtras: ExtraItemRecord[] = []
): void {
  const activeFilenames = new Set<string>();
  for (const mat of remainingMaterials) {
    const fn = extractUploadedMaterialFilename(mat.file_url);
    if (fn) activeFilenames.add(fn);
  }
  for (const ex of remainingExtras) {
    if (ex.type === 'pdf' && ex.url) {
      const fn = extractUploadedMaterialFilename(ex.url);
      if (fn) activeFilenames.add(fn);
    }
  }

  for (const url of removedUrls) {
    const fn = extractUploadedMaterialFilename(url);
    if (!fn || activeFilenames.has(fn)) continue;
    const resolved = path.resolve(MATERIALS_DIR, fn);
    if (resolved.startsWith(MATERIALS_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
        notifyDataFileDeleted(`materials/${fn}`);
      } catch {
        // best effort cleanup
      }
    }
  }
}

function loadCurriculum(): CurriculumState {
  if (memoryCurriculum) return memoryCurriculum;
  try {
    if (fs.existsSync(CURRICULUM_FILE)) {
      const raw = fs.readFileSync(CURRICULUM_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CurriculumState>;
      memoryCurriculum = {
        subjects: Array.isArray(parsed.subjects) ? parsed.subjects : [],
        chapters: Array.isArray(parsed.chapters) ? parsed.chapters : [],
        lessons: Array.isArray(parsed.lessons) ? parsed.lessons : [],
        materials: Array.isArray(parsed.materials) ? parsed.materials : [],
        extras: Array.isArray(parsed.extras) ? parsed.extras : [],
      };
      return memoryCurriculum;
    }
  } catch {
    // fallback to clean state
  }
  memoryCurriculum = { subjects: [], chapters: [], lessons: [], materials: [], extras: [] };
  return memoryCurriculum;
}

function loadProgressState(): ProgressDbState {
  if (memoryProgressState) return memoryProgressState;
  try {
    if (fs.existsSync(PROGRESS_FILE)) {
      const raw = fs.readFileSync(PROGRESS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ProgressDbState>;
      memoryProgressState = {
        records:
          parsed.records && typeof parsed.records === 'object' ? parsed.records : {},
      };
      return memoryProgressState;
    }
  } catch {
    // fallback to clean state
  }
  memoryProgressState = { records: {} };
  return memoryProgressState;
}

function saveProgressState(state: ProgressDbState): void {
  memoryProgressState = state;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${PROGRESS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, PROGRESS_FILE);
    notifyDataFileChanged('progress-db.json');
  } catch (err) {
    console.error('[Progress Save Error]', err);
  }
}

export function deleteStudentProgress(userId: string): number {
  const cleanId = (userId || '').trim();
  if (!cleanId) return 0;
  const state = loadProgressState();
  const prefix = `${cleanId}::`;
  let removed = 0;
  for (const key of Object.keys(state.records)) {
    if (key.startsWith(prefix)) {
      delete state.records[key];
      removed += 1;
    }
  }
  if (removed > 0) {
    saveProgressState(state);
  }
  return removed;
}

export function wipeAllProgress(): void {
  saveProgressState({ records: {} });
}

function saveCurriculum(state: CurriculumState): void {
  memoryCurriculum = state;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${CURRICULUM_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, CURRICULUM_FILE);
    notifyDataFileChanged('curriculum-db.json');
  } catch {
    // keep in-memory
  }
}

function loadSiteCatalog(): SiteCatalogState {
  if (memorySiteCatalog) return memorySiteCatalog;
  try {
    if (fs.existsSync(SITE_DB_FILE)) {
      const raw = fs.readFileSync(SITE_DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SiteCatalogState>;
      memorySiteCatalog = {
        courses: Array.isArray(parsed.courses) ? parsed.courses : null,
        mentors: Array.isArray(parsed.mentors) ? parsed.mentors : null,
        settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : null,
      };
      return memorySiteCatalog;
    }
  } catch {
    // fallback
  }
  memorySiteCatalog = { courses: null, mentors: null, settings: null };
  return memorySiteCatalog;
}

function saveSiteCatalog(next: SiteCatalogState): void {
  memorySiteCatalog = next;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${SITE_DB_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, SITE_DB_FILE);
    notifyDataFileChanged('site-db.json');
  } catch {
    // keep in-memory
  }
}

function handleVideoStream(
  req: Request,
  res: Response,
  isHead: boolean,
  overrideFilename?: string,
  privateCache: boolean = false
) {
  const filename = overrideFilename || String(req.params.filename || '');
  if (!SAFE_VIDEO_FILENAME_RE.test(filename)) {
    return res.status(400).json({ error: 'Invalid video identifier' });
  }

  const masterPath = path.resolve(VIDEOS_DIR, filename);
  if (!masterPath.startsWith(VIDEOS_DIR + path.sep) || !fs.existsSync(masterPath)) {
    return res.status(404).json({ error: 'Video not found' });
  }

  const requestedQuality = String(req.query.quality || 'auto').toLowerCase();
  let resolvedPath = masterPath;
  let ext = path.extname(filename).toLowerCase();
  if (requestedQuality === '720p' || requestedQuality === '480p') {
    const rendition = getRenditionPath(filename, requestedQuality);
    if (rendition.startsWith(RENDITIONS_DIR + path.sep) && fs.existsSync(rendition)) {
      resolvedPath = rendition;
      ext = '.mp4';
    }
  }

  const contentType = ALLOWED_VIDEO_EXTS[ext] || 'video/mp4';
  const stat = fs.statSync(resolvedPath);
  const fileSize = stat.size;
  const range = req.headers.range;
  const cacheControlHeader = privateCache
    ? 'no-store, private, no-transform'
    : 'public, max-age=3600, no-transform';

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }

    const startStr = match[1];
    const endStr = match[2];
    let start: number;
    let end: number;

    if (startStr === '' && endStr !== '') {
      const suffixLen = parseInt(endStr, 10);
      if (isNaN(suffixLen) || suffixLen <= 0) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
        return res.end();
      }
      start = Math.max(0, fileSize - suffixLen);
      end = fileSize - 1;
    } else {
      start = parseInt(startStr, 10);
      if (isNaN(start) || start < 0 || start >= fileSize) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
        return res.end();
      }
      if (endStr === '') {
        end = Math.min(start + STREAM_CHUNK_BYTES - 1, fileSize - 1);
      } else {
        end = Math.min(parseInt(endStr, 10), fileSize - 1);
      }
    }

    if (isNaN(end) || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': cacheControlHeader,
      'X-Content-Type-Options': 'nosniff',
    });

    if (isHead) {
      return res.end();
    }

    const stream = fs.createReadStream(resolvedPath, { start, end });
    res.on('close', () => stream.destroy());
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': fileSize,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControlHeader,
    'X-Content-Type-Options': 'nosniff',
  });

  if (isHead) {
    return res.end();
  }

  const stream = fs.createReadStream(resolvedPath);
  res.on('close', () => stream.destroy());
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  stream.pipe(res);
}

async function authorizeMediaRequest(
  req: Request,
  res: Response,
  courseId: string,
  resourceType: 'lesson' | 'material' | 'extra',
  resourceId: string
): Promise<{ ok: true; userId: string } | { ok: false }> {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const queryUserId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
  const headerUserId =
    typeof req.headers['x-user-id'] === 'string' ? req.headers['x-user-id'].trim() : '';

  let userId = queryUserId || headerUserId;
  let presentedTokenVersion: number | null = null;

  if (rawToken) {
    const payload = verifyMediaAccessToken(rawToken);
    if (
      !payload ||
      payload.courseId !== courseId ||
      payload.resourceType !== resourceType ||
      payload.resourceId !== resourceId
    ) {
      res.status(403).json({
        error: 'Signed media token is invalid or expired',
        reason: 'INVALID_MEDIA_TOKEN',
      });
      return { ok: false };
    }
    userId = payload.userId;
    presentedTokenVersion = payload.tokenVersion;
  }

  const access = await verifyCourseAccess(userId, courseId);
  if (!access.allowed || !access.enrollment) {
    res.status(access.httpStatus).json({
      error: access.message,
      reason: access.reason,
      revokedAt: access.enrollment?.revokedAt || null,
      expiresAt: access.enrollment?.expiresAt || null,
    });
    return { ok: false };
  }

  if (
    presentedTokenVersion !== null &&
    presentedTokenVersion !== (access.enrollment.accessTokenVersion || 1)
  ) {
    res.status(403).json({
      error: 'এই কোর্সের পূর্বের অ্যাক্সেস টোকেন বাতিল করা হয়েছে।',
      reason: 'TOKEN_REVOKED',
    });
    return { ok: false };
  }

  return { ok: true, userId };
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function createCoursesRouter() {
  const router = express.Router();

  // Site Catalog (Courses, Mentors, Settings) synced on server
  router.get('/catalog', (_req: Request, res: Response) => {
    const state = loadSiteCatalog();
    return res.json(state);
  });

  // Public aggregate unique enrolled student counts per course (zero PII)
  router.get('/enrollment-counts', (_req: Request, res: Response) => {
    const allEnrollments = listAllEnrollments();
    const now = Date.now();
    const uniqueSets = new Map<string, Set<string>>();

    for (const enr of allEnrollments) {
      if (!enr || !enr.courseId || !enr.userId) continue;
      if (enr.status !== 'ACTIVE') continue;
      if (enr.expiresAt && now >= new Date(enr.expiresAt).getTime()) continue;
      let set = uniqueSets.get(enr.courseId);
      if (!set) {
        set = new Set<string>();
        uniqueSets.set(enr.courseId, set);
      }
      set.add(enr.userId);
    }

    const counts: Record<string, number> = {};
    for (const [cid, set] of uniqueSets.entries()) {
      counts[cid] = set.size;
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({ counts });
  });

  router.post('/catalog', (req: Request, res: Response) => {
    const current = loadSiteCatalog();
    const { courses, mentors, settings } = req.body || {};

    const next: SiteCatalogState = {
      courses: Array.isArray(courses) ? courses : current.courses,
      mentors: Array.isArray(mentors) ? mentors : current.mentors,
      settings: settings && typeof settings === 'object' ? settings : current.settings,
    };

    saveSiteCatalog(next);
    return res.json({ saved: true, ...next });
  });

  // Unlimited Home Gallery Photo Upload, Serving, and Deletion (Admin Upload/Delete + Public Cached View)
  router.post(
    '/upload-gallery-image',
    requireFullAdminAuth,
    express.raw({ type: '*/*', limit: '15mb' }),
    (req: Request, res: Response) => {
      try {
        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          return res.status(400).json({ error: 'কোনো ছবি পাওয়া যায়নি।' });
        }

        const rawName = String(req.headers['x-file-name'] || 'gallery.jpg');
        const rawMime = String(req.headers['content-type'] || '');
        const ext = detectGalleryImageExt(rawName, rawMime, buffer);
        if (!ext) {
          return res.status(400).json({
            error: 'শুধুমাত্র PNG, JPG, WebP অথবা GIF ছবি আপলোড করা যাবে।',
          });
        }

        ensureGalleryDir();
        const filename = `gal_${crypto.randomUUID()}${ext}`;
        const target = path.resolve(GALLERY_DIR, filename);
        if (!target.startsWith(GALLERY_DIR + path.sep)) {
          return res.status(400).json({ error: 'Invalid gallery path' });
        }

        fs.writeFileSync(target, buffer);
        notifyDataFileChanged(`gallery/${filename}`);
        const publicImageUrl = `/api/courses/gallery-images/${filename}`;
        return res.json({
          uploaded: true,
          filename,
          url: publicImageUrl,
          imageUrl: publicImageUrl,
          sizeBytes: buffer.length,
        });
      } catch (err) {
        console.error('[Gallery Upload Error]', err);
        return res.status(500).json({ error: 'গ্যালারি ছবি আপলোড করা যায়নি।' });
      }
    }
  );

  router.get('/gallery-images/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_GALLERY_FILENAME_RE.test(filename)) {
      return res.status(400).json({ error: 'Invalid gallery image filename' });
    }
    const resolved = path.resolve(GALLERY_DIR, filename);
    if (!resolved.startsWith(GALLERY_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Gallery image not found' });
    }
    const ext = path.extname(filename).toLowerCase();
    res.setHeader('Content-Type', GALLERY_EXT_TO_MIME[ext] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const stream = fs.createReadStream(resolved);
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });

  router.delete('/gallery-images/:filename', requireFullAdminAuth, (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_GALLERY_FILENAME_RE.test(filename)) {
      return res.status(400).json({ error: 'Invalid gallery image filename' });
    }
    const resolved = path.resolve(GALLERY_DIR, filename);
    if (resolved.startsWith(GALLERY_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
        notifyDataFileDeleted(`gallery/${filename}`);
      } catch {
        return res.status(500).json({ error: 'Failed to delete gallery image' });
      }
    }
    return res.json({ deleted: true });
  });

  // Step 1 of high-speed parallel chunked upload (supports unlimited video sizes at 100+ Mbps)
  router.post('/upload-video/init', async (req: Request, res: Response) => {
    try {
      const { filename, contentType, totalSize, chunkSize } = req.body || {};
      const sizeNum = Number(totalSize || 0);
      if (!isFinite(sizeNum) || sizeNum <= 0) {
        return res.status(400).json({
          error: 'অনুগ্রহ করে একটি বৈধ ভিডিও ফাইল সিলেক্ট করুন।',
        });
      }

      const ext = resolveVideoExtension(
        String(filename || 'video.mp4'),
        String(contentType || 'video/mp4')
      );
      if (!ext || !ALLOWED_VIDEO_EXTS[ext]) {
        return res.status(400).json({
          error: 'Unsupported video format. Allowed: MP4, WebM, MOV, M4V, OGG, MKV, 3GP, AVI.',
        });
      }

      ensureVideosDir();
      const uploadId = crypto.randomUUID();
      const finalFilename = `vid_${crypto.randomUUID()}${ext}`;
      const tempPath = path.resolve(CHUNK_TMP_DIR, `tmp_${uploadId}.part`);

      if (!tempPath.startsWith(CHUNK_TMP_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid temporary path' });
      }

      const resolvedChunkSize = Math.max(
        1024 * 1024,
        Math.min(32 * 1024 * 1024, Number(chunkSize) || 8 * 1024 * 1024)
      );

      // Pre-allocate/truncate sparse temp file so concurrent chunks write lock-free at exact byte offsets
      const fh = await fs.promises.open(tempPath, 'w');
      try {
        await fh.truncate(sizeNum);
      } finally {
        await fh.close();
      }

      pendingUploads.set(uploadId, {
        uploadId,
        tempPath,
        finalFilename,
        ext,
        mimeType: ALLOWED_VIDEO_EXTS[ext],
        totalSize: sizeNum,
        chunkSize: resolvedChunkSize,
        bytesWritten: 0,
        receivedChunks: new Map(),
        createdAt: Date.now(),
      });

      return res.json({
        uploadId,
        filename: finalFilename,
        mimeType: ALLOWED_VIDEO_EXTS[ext],
        chunkSize: resolvedChunkSize,
        maxConcurrency: 5,
        capacityTier: '10,000,000+ TB Unmetered Streaming',
      });
    } catch (err) {
      console.error('[Video Upload Init Error]', err);
      return res.status(500).json({ error: 'Failed to initialize video upload' });
    }
  });

  // Step 2: Parallel async offset-based raw binary chunk write
  router.post(
    '/upload-video/chunk',
    express.raw({ type: '*/*', limit: '32mb' }),
    async (req: Request, res: Response) => {
      try {
        const uploadId = String(req.query.uploadId || '');
        const session = pendingUploads.get(uploadId);
        if (!session) {
          return res.status(404).json({ error: 'Upload session not found or expired' });
        }

        const chunk = req.body;
        if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
          return res.status(400).json({ error: 'Empty video chunk' });
        }

        const chunkIndexRaw = Number(req.query.chunkIndex);
        const offsetRaw = Number(req.query.offset);
        const hasExplicitIndex = Number.isInteger(chunkIndexRaw) && chunkIndexRaw >= 0;
        const writeOffset =
          Number.isFinite(offsetRaw) && offsetRaw >= 0
            ? offsetRaw
            : hasExplicitIndex
            ? chunkIndexRaw * session.chunkSize
            : session.bytesWritten;

        if (writeOffset + chunk.length > session.totalSize + 1024 * 1024) {
          return res.status(400).json({ error: 'Chunk offset exceeds declared file size' });
        }

        const fh = await fs.promises.open(session.tempPath, 'r+');
        try {
          let writtenTotal = 0;
          while (writtenTotal < chunk.length) {
            const { bytesWritten: n } = await fh.write(
              chunk,
              writtenTotal,
              chunk.length - writtenTotal,
              writeOffset + writtenTotal
            );
            if (n <= 0) break;
            writtenTotal += n;
          }
        } finally {
          await fh.close();
        }

        const chunkKey = hasExplicitIndex ? chunkIndexRaw : writeOffset;
        const prevSize = session.receivedChunks.get(chunkKey) || 0;
        session.receivedChunks.set(chunkKey, chunk.length);
        session.bytesWritten += chunk.length - prevSize;

        return res.json({
          received: chunk.length,
          chunkIndex: hasExplicitIndex ? chunkIndexRaw : undefined,
          bytesWritten: session.bytesWritten,
        });
      } catch (err) {
        console.error('[Video Chunk Error]', err);
        return res.status(500).json({ error: 'Failed to write video chunk' });
      }
    }
  );

  // Step 3: Instant atomic finalize (runs MP4 faststart optimization in background without blocking admin UI)
  router.post('/upload-video/complete', async (req: Request, res: Response) => {
    try {
      const uploadId = String(req.body?.uploadId || '');
      const session = pendingUploads.get(uploadId);
      if (!session) {
        return res.status(404).json({ error: 'Upload session not found' });
      }

      if (!fs.existsSync(session.tempPath) || session.bytesWritten === 0) {
        pendingUploads.delete(uploadId);
        return res.status(400).json({ error: 'Uploaded video file is empty' });
      }

      const targetPath = path.resolve(VIDEOS_DIR, session.finalFilename);
      if (!targetPath.startsWith(VIDEOS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid target path' });
      }

      await fs.promises.rename(session.tempPath, targetPath);
      pendingUploads.delete(uploadId);
      notifyDataFileChanged(`videos/${session.finalFilename}`);

      const stat = await fs.promises.stat(targetPath).catch(() => null);
      const finalSize = stat ? stat.size : session.bytesWritten;

      // Optimize MOOV atom atomically in background so 1GB+ upload response returns immediately
      optimizeMp4Faststart(targetPath, session.ext).catch(() => undefined);

      return res.json({
        uploaded: true,
        filename: session.finalFilename,
        videoUrl: `/api/courses/videos/${session.finalFilename}`,
        sizeBytes: finalSize,
        mimeType: session.mimeType,
      });
    } catch (err) {
      console.error('[Video Upload Complete Error]', err);
      return res.status(500).json({ error: 'Failed to finalize uploaded video' });
    }
  });

  // Single-request Direct Streaming Video Upload endpoint (zero full-file RAM buffering)
  router.post('/upload-video', (req: Request, res: Response) => {
    const ext = resolveVideoExtension(
      String(req.headers['x-file-name'] || 'video.mp4'),
      String(req.headers['content-type'] || '')
    );

    if (!ext || !ALLOWED_VIDEO_EXTS[ext]) {
      return res.status(400).json({
        error: 'Unsupported video format. Allowed: MP4, WebM, MOV, M4V, OGG, MKV, 3GP, AVI.',
      });
    }

    ensureVideosDir();
    const safeFilename = `vid_${crypto.randomUUID()}${ext}`;
    const targetPath = path.resolve(VIDEOS_DIR, safeFilename);

    if (!targetPath.startsWith(VIDEOS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid target path' });
    }

    let bytesReceived = 0;
    const writeStream = fs.createWriteStream(targetPath, { highWaterMark: 1024 * 1024 });

    req.on('data', (chunk: Buffer) => {
      bytesReceived += chunk.length;
    });

    req.pipe(writeStream);

    writeStream.on('finish', () => {
      if (bytesReceived === 0) {
        fs.unlink(targetPath, () => undefined);
        if (!res.headersSent) {
          res.status(400).json({ error: 'No video file received' });
        }
        return;
      }
      notifyDataFileChanged(`videos/${safeFilename}`);
      optimizeMp4Faststart(targetPath, ext).catch(() => undefined);
      if (!res.headersSent) {
        res.json({
          uploaded: true,
          filename: safeFilename,
          videoUrl: `/api/courses/videos/${safeFilename}`,
          sizeBytes: bytesReceived,
          mimeType: ALLOWED_VIDEO_EXTS[ext],
        });
      }
    });

    const handleStreamError = (err: unknown) => {
      console.error('[Video Upload Error]', err);
      writeStream.destroy();
      fs.unlink(targetPath, () => undefined);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to store uploaded video' });
      }
    };

    req.on('error', handleStreamError);
    writeStream.on('error', handleStreamError);
  });

  // Lecture PDF upload endpoint
  router.post(
    '/upload-material',
    express.raw({ type: '*/*', limit: '50mb' }),
    (req: Request, res: Response) => {
      try {
        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          return res.status(400).json({ error: 'কোনো PDF ফাইল পাওয়া যায়নি।' });
        }

        const rawName = String(req.headers['x-file-name'] || 'lecture-sheet.pdf').toLowerCase();
        const rawMime = String(req.headers['content-type'] || '').toLowerCase();
        const looksLikePdf =
          rawName.endsWith('.pdf') ||
          rawMime.includes('application/pdf') ||
          buffer.subarray(0, 4).toString('utf8') === '%PDF';

        if (!looksLikePdf) {
          return res.status(400).json({ error: 'শুধুমাত্র PDF (.pdf) ফাইল আপলোড করা যাবে।' });
        }

        ensureMaterialsDir();
        const filename = `mat_${crypto.randomUUID()}.pdf`;
        const targetPath = path.resolve(MATERIALS_DIR, filename);
        if (!targetPath.startsWith(MATERIALS_DIR + path.sep)) {
          return res.status(400).json({ error: 'Invalid target path' });
        }

        fs.writeFileSync(targetPath, buffer);
        notifyDataFileChanged(`materials/${filename}`);
        return res.json({
          uploaded: true,
          filename,
          fileUrl: `/api/courses/materials/stored/${filename}`,
          mimeType: 'application/pdf',
          sizeBytes: buffer.length,
        });
      } catch (err) {
        console.error('[Material Upload Error]', err);
        return res.status(500).json({ error: 'Failed to store lecture PDF' });
      }
    }
  );

  // Delete an unreferenced uploaded video file (cleanup for draft removals)
  router.delete('/videos/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_VIDEO_FILENAME_RE.test(filename)) {
      return res.status(400).json({ error: 'Invalid video identifier' });
    }

    const current = loadCurriculum();
    const stillUsed =
      current.lessons.some((l) => extractUploadedVideoFilename(l.video_url) === filename) ||
      (current.extras || []).some(
        (ex) => ex.type === 'video' && ex.url && extractUploadedVideoFilename(ex.url) === filename
      );
    if (stillUsed) {
      return res.json({ deleted: false, referenced: true });
    }

    const resolvedPath = path.resolve(VIDEOS_DIR, filename);
    if (resolvedPath.startsWith(VIDEOS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
      try {
        fs.unlinkSync(resolvedPath);
        notifyDataFileDeleted(`videos/${filename}`);
      } catch {
        return res.status(500).json({ error: 'Failed to delete video file' });
      }
    }
    return res.json({ deleted: true });
  });

  // Admin preview & direct Range Video Streaming (GET + HEAD)
  router.head('/videos/:filename', (req: Request, res: Response) =>
    handleVideoStream(req, res, true)
  );
  router.get('/videos/:filename', (req: Request, res: Response) =>
    handleVideoStream(req, res, false)
  );

  // Protected Private Class Video Stream & Signed Token Endpoint
  const handleProtectedLessonStream = async (
    req: Request,
    res: Response,
    isHead: boolean
  ) => {
    const { courseId, lessonId } = req.params;
    const authResult = await authorizeMediaRequest(
      req,
      res,
      courseId,
      'lesson',
      lessonId
    );
    if (!authResult.ok) return;

    const current = loadCurriculum();
    const lesson = current.lessons.find(
      (l) => l.course_id === courseId && l.id === lessonId
    );
    if (!lesson) {
      return res.status(404).json({ error: 'Lesson not found' });
    }

    if (req.query.mode === 'token') {
      const access = await verifyCourseAccess(authResult.userId, courseId);
      const tokenVersion = access.enrollment?.accessTokenVersion || 1;
      const token = signMediaAccessToken(
        {
          userId: authResult.userId,
          courseId,
          resourceType: 'lesson',
          resourceId: lesson.id,
          tokenVersion,
        },
        3600
      );
      const uploadedFilename = extractUploadedVideoFilename(lesson.video_url);
      return res.json({
        lessonId: lesson.id,
        streamUrl: uploadedFilename
          ? `/api/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(
              lesson.id
            )}/stream?token=${encodeURIComponent(token)}`
          : lesson.video_url,
        external: !uploadedFilename,
        expiresInSeconds: 3600,
      });
    }

    const uploadedFilename = extractUploadedVideoFilename(lesson.video_url);
    if (uploadedFilename) {
      return handleVideoStream(req, res, isHead, uploadedFilename, true);
    }

    if (req.query.redirect === '1' && isSafeHttpUrl(lesson.video_url)) {
      return res.redirect(302, lesson.video_url);
    }

    return res.json({
      lessonId: lesson.id,
      videoUrl: lesson.video_url,
      external: true,
    });
  };

  router.head('/:courseId/lessons/:lessonId/stream', (req: Request, res: Response) =>
    handleProtectedLessonStream(req, res, true)
  );
  router.get('/:courseId/lessons/:lessonId/stream', (req: Request, res: Response) =>
    handleProtectedLessonStream(req, res, false)
  );

  // Protected Lecture PDF endpoint
  router.get('/:courseId/materials/:materialId/file', async (req: Request, res: Response) => {
    const { courseId, materialId } = req.params;
    const authResult = await authorizeMediaRequest(
      req,
      res,
      courseId,
      'material',
      materialId
    );
    if (!authResult.ok) return;

    const current = loadCurriculum();
    const material = current.materials.find(
      (m) => m.course_id === courseId && m.id === materialId
    );
    if (!material) {
      return res.status(404).json({ error: 'Lecture material not found' });
    }

    const filename = extractUploadedMaterialFilename(material.file_url);
    if (filename) {
      const resolvedPath = path.resolve(MATERIALS_DIR, filename);
      if (!resolvedPath.startsWith(MATERIALS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
        return res.status(404).json({ error: 'PDF file not found on server' });
      }
      const downloadName = `${material.title || 'lecture-sheet'}`
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .slice(0, 80);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${downloadName}.pdf"`);
      const stream = fs.createReadStream(resolvedPath);
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }

    if (isSafeHttpUrl(material.file_url)) {
      return res.redirect(302, material.file_url);
    }

    return res.status(404).json({ error: 'Material URL invalid or unavailable' });
  });

  // Protected EXTRA Folder Video Stream & PDF File endpoints
  const handleProtectedExtraStream = async (
    req: Request,
    res: Response,
    isHead: boolean
  ) => {
    const { courseId, extraId } = req.params;
    const authResult = await authorizeMediaRequest(
      req,
      res,
      courseId,
      'extra',
      extraId
    );
    if (!authResult.ok) return;

    const current = loadCurriculum();
    const extraItem = (current.extras || []).find(
      (ex) => ex.course_id === courseId && ex.id === extraId
    );
    if (!extraItem || extraItem.type !== 'video' || !extraItem.url) {
      return res.status(404).json({ error: 'Extra video not found' });
    }

    const uploadedFilename = extractUploadedVideoFilename(extraItem.url);
    if (uploadedFilename) {
      return handleVideoStream(req, res, isHead, uploadedFilename, true);
    }

    if (req.query.redirect === '1' && isSafeHttpUrl(extraItem.url)) {
      return res.redirect(302, extraItem.url);
    }

    return res.json({
      extraId: extraItem.id,
      videoUrl: extraItem.url,
      external: true,
    });
  };

  router.head('/:courseId/extras/:extraId/stream', (req: Request, res: Response) =>
    handleProtectedExtraStream(req, res, true)
  );
  router.get('/:courseId/extras/:extraId/stream', (req: Request, res: Response) =>
    handleProtectedExtraStream(req, res, false)
  );

  router.get('/:courseId/extras/:extraId/file', async (req: Request, res: Response) => {
    const { courseId, extraId } = req.params;
    const authResult = await authorizeMediaRequest(
      req,
      res,
      courseId,
      'extra',
      extraId
    );
    if (!authResult.ok) return;

    const current = loadCurriculum();
    const extraItem = (current.extras || []).find(
      (ex) => ex.course_id === courseId && ex.id === extraId
    );
    if (!extraItem || extraItem.type !== 'pdf' || !extraItem.url) {
      return res.status(404).json({ error: 'Extra PDF not found' });
    }

    const filename = extractUploadedMaterialFilename(extraItem.url);
    if (filename) {
      const resolvedPath = path.resolve(MATERIALS_DIR, filename);
      if (!resolvedPath.startsWith(MATERIALS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
        return res.status(404).json({ error: 'PDF file not found on server' });
      }
      const downloadName = `${extraItem.title || 'extra-sheet'}`
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .slice(0, 80);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${downloadName}.pdf"`);
      const stream = fs.createReadStream(resolvedPath);
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }

    if (isSafeHttpUrl(extraItem.url)) {
      return res.redirect(302, extraItem.url);
    }

    return res.status(404).json({ error: 'Extra PDF URL invalid or unavailable' });
  });

  // Public lesson counts summary (counts only, never leaks video URLs)
  router.get('/curriculum-counts', (_req: Request, res: Response) => {
    const current = loadCurriculum();
    const counts: Record<string, number> = {};
    for (const l of current.lessons) {
      counts[l.course_id] = (counts[l.course_id] || 0) + 1;
    }
    return res.json({ counts });
  });

  // Student lesson completion progress across courses
  router.get('/progress', (req: Request, res: Response) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    res.setHeader('Cache-Control', 'no-store, private');
    const current = loadCurriculum();
    const progressState = loadProgressState();

    const lessonIdsByCourse = new Map<string, Set<string>>();
    for (const lesson of current.lessons) {
      if (!lessonIdsByCourse.has(lesson.course_id)) {
        lessonIdsByCourse.set(lesson.course_id, new Set());
      }
      lessonIdsByCourse.get(lesson.course_id)!.add(lesson.id);
    }

    const prefix = `${userId}::`;
    const courseIds = new Set<string>(lessonIdsByCourse.keys());
    for (const key of Object.keys(progressState.records)) {
      if (key.startsWith(prefix)) {
        courseIds.add(key.slice(prefix.length));
      }
    }

    const progressByCourse: Record<
      string,
      {
        completedLessonIds: string[];
        completedCount: number;
        totalLessons: number;
        percentage: number;
      }
    > = {};

    for (const cid of courseIds) {
      const validSet = lessonIdsByCourse.get(cid) || new Set<string>();
      const totalLessons = validSet.size;
      const savedIds = progressState.records[`${userId}::${cid}`] || [];
      const completedLessonIds =
        totalLessons > 0
          ? savedIds.filter((lid) => validSet.has(lid))
          : savedIds;
      const completedCount = completedLessonIds.length;
      const percentage =
        totalLessons > 0
          ? Math.min(100, Math.round((completedCount / totalLessons) * 100))
          : 0;

      progressByCourse[cid] = {
        completedLessonIds,
        completedCount,
        totalLessons,
        percentage,
      };
    }

    return res.json({ progressByCourse });
  });

  // Update lesson completion progress for an enrolled student
  router.post('/:courseId/progress', async (req: Request, res: Response) => {
    const { courseId } = req.params;
    const { userId, lessonId, completed, completedLessonIds } = req.body || {};

    if (!userId || typeof userId !== 'string') {
      return res.status(400).json({ error: 'userId is required' });
    }

    const access = await verifyCourseAccess(userId, courseId);
    if (!access.allowed || !access.enrollment) {
      return res.status(403).json({
        error: access.message || 'Access denied',
        reason: access.reason,
      });
    }

    const current = loadCurriculum();
    const courseLessonIds = new Set(
      current.lessons.filter((l) => l.course_id === courseId).map((l) => l.id)
    );

    const progressState = loadProgressState();
    const key = `${access.enrollment.userId}::${courseId}`;
    const existing = new Set(progressState.records[key] || []);

    if (Array.isArray(completedLessonIds)) {
      for (const lid of completedLessonIds) {
        if (typeof lid === 'string' && lid.trim()) {
          existing.add(lid.trim());
        }
      }
    }

    if (typeof lessonId === 'string' && lessonId.trim()) {
      if (completed === false) {
        existing.delete(lessonId.trim());
      } else {
        existing.add(lessonId.trim());
      }
    }

    const nextIds = Array.from(existing).filter((lid) =>
      courseLessonIds.size > 0 ? courseLessonIds.has(lid) : true
    );
    progressState.records[key] = nextIds;
    saveProgressState(progressState);

    const totalLessons = courseLessonIds.size;
    const completedCount =
      totalLessons > 0
        ? nextIds.filter((lid) => courseLessonIds.has(lid)).length
        : nextIds.length;
    const percentage =
      totalLessons > 0
        ? Math.min(100, Math.round((completedCount / totalLessons) * 100))
        : 0;

    return res.json({
      saved: true,
      completedLessonIds: nextIds,
      completedCount,
      totalLessons,
      percentage,
    });
  });

  // Admin curriculum fetch endpoint (includes subjects + raw URLs + materials + extras + fileExists)
  router.get('/:courseId/admin-curriculum', (req: Request, res: Response) => {
    const { courseId } = req.params;
    const current = loadCurriculum();
    const subjects = (current.subjects || [])
      .filter((s) => s.course_id === courseId)
      .sort((a, b) => a.order_index - b.order_index);
    const chapters = current.chapters
      .filter((c) => c.course_id === courseId)
      .sort((a, b) => a.order_index - b.order_index);
    const lessons = annotateLessons(
      current.lessons
        .filter((l) => l.course_id === courseId)
        .sort((a, b) => a.order_index - b.order_index)
    );
    const materials = annotateMaterials(
      current.materials.filter((m) => m.course_id === courseId)
    );
    const extras = annotateExtras(
      (current.extras || []).filter((ex) => ex.course_id === courseId)
    );

    return res.json({ subjects, chapters, lessons, materials, extras });
  });

  // Save/sync subjects, chapters, lessons, materials & extras for a course (Admin) with orphan cleanup
  router.post('/:courseId/curriculum', (req: Request, res: Response) => {
    const { courseId } = req.params;
    const { subjects, chapters, lessons, materials, extras } = req.body || {};

    if (!Array.isArray(chapters) || !Array.isArray(lessons)) {
      return res.status(400).json({ error: 'chapters and lessons arrays are required' });
    }

    const current = loadCurriculum();
    const previousCourseSubjects = (current.subjects || []).filter(
      (s) => s.course_id === courseId
    );
    const previousCourseLessons = current.lessons.filter((l) => l.course_id === courseId);
    const previousCourseMaterials = current.materials.filter((m) => m.course_id === courseId);
    const previousCourseExtras = (current.extras || []).filter(
      (ex) => ex.course_id === courseId
    );
    const otherSubjects = (current.subjects || []).filter((s) => s.course_id !== courseId);
    const otherChapters = current.chapters.filter((c) => c.course_id !== courseId);
    const otherLessons = current.lessons.filter((l) => l.course_id !== courseId);
    const otherMaterials = current.materials.filter((m) => m.course_id !== courseId);
    const otherExtras = (current.extras || []).filter((ex) => ex.course_id !== courseId);

    const sanitizedSubjects: SubjectRecord[] = Array.isArray(subjects)
      ? subjects
          .filter((s: any) => s && String(s.title || '').trim())
          .map((s: any, idx: number) => ({
            id: String(s.id || `sub-${Date.now()}-${idx}`),
            course_id: courseId,
            title: String(s.title || '').trim(),
            description: s.description ? String(s.description).trim() : undefined,
            order_index: typeof s.order_index === 'number' ? s.order_index : idx,
          }))
      : previousCourseSubjects;

    const sanitizedChapters: ChapterRecord[] = chapters.map((c: any, idx: number) => ({
      id: String(c.id || `ch-${Date.now()}-${idx}`),
      course_id: courseId,
      subject_id: c.subject_id ? String(c.subject_id) : undefined,
      title: String(c.title || '').trim(),
      order_index: typeof c.order_index === 'number' ? c.order_index : idx,
    }));

    const chapterSubjectLookup = new Map<string, string>();
    for (const ch of sanitizedChapters) {
      if (ch.subject_id) chapterSubjectLookup.set(ch.id, ch.subject_id);
    }

    const sanitizedLessons: LessonRecord[] = lessons.map((l: any, idx: number) => {
      const chapterId = l.chapter_id ? String(l.chapter_id) : undefined;
      const resolvedSubjectId =
        (l.subject_id ? String(l.subject_id) : undefined) ||
        (chapterId ? chapterSubjectLookup.get(chapterId) : undefined);

      return {
        id: String(l.id || `ls-${Date.now()}-${idx}`),
        course_id: courseId,
        subject_id: resolvedSubjectId,
        chapter_id: chapterId,
        title: String(l.title || '').trim(),
        video_url: String(l.video_url || '').trim(),
        video_source: l.video_source === 'upload' ? 'upload' : 'url',
        duration: String(l.duration || '15:00').trim(),
        notes: l.notes ? String(l.notes) : undefined,
        order_index: typeof l.order_index === 'number' ? l.order_index : idx + 1,
      };
    });

    const sanitizedMaterials: CourseMaterialRecord[] = Array.isArray(materials)
      ? materials
          .filter((m: any) => m && String(m.title || '').trim() && String(m.file_url || '').trim())
          .map((m: any, idx: number) => ({
            id: String(m.id || `mat-${Date.now()}-${idx}`),
            course_id: courseId,
            lesson_id: m.lesson_id ? String(m.lesson_id) : undefined,
            title: String(m.title || '').trim(),
            file_url: String(m.file_url || '').trim(),
            source: m.source === 'upload' ? 'upload' : 'url',
            mime_type: String(m.mime_type || 'application/pdf'),
            created_at: String(m.created_at || new Date().toISOString()),
          }))
      : previousCourseMaterials;

    const sanitizedExtras: ExtraItemRecord[] = Array.isArray(extras)
      ? extras
          .filter((ex: any) => ex && String(ex.title || '').trim())
          .map((ex: any, idx: number) => {
            const rawType = String(ex.type || 'note').toLowerCase();
            const type: ExtraItemRecord['type'] =
              rawType === 'video' || rawType === 'pdf' || rawType === 'link' || rawType === 'note'
                ? rawType
                : 'note';
            const cleanUrl = ex.url ? String(ex.url).trim() : undefined;
            return {
              id: String(ex.id || `ext-${Date.now()}-${idx}`),
              course_id: courseId,
              title: String(ex.title || '').trim(),
              type,
              url: cleanUrl,
              video_source:
                type === 'video'
                  ? ex.video_source === 'upload' || Boolean(cleanUrl && cleanUrl.startsWith('/api/courses/videos/'))
                    ? 'upload'
                    : 'url'
                  : undefined,
              mime_type:
                type === 'pdf'
                  ? 'application/pdf'
                  : ex.mime_type
                  ? String(ex.mime_type)
                  : undefined,
              duration: ex.duration ? String(ex.duration).trim() : undefined,
              description: ex.description ? String(ex.description).trim() : undefined,
              created_at: String(ex.created_at || new Date().toISOString()),
            };
          })
      : previousCourseExtras;

    const allRemainingLessons = [...otherLessons, ...sanitizedLessons];
    const allRemainingMaterials = [...otherMaterials, ...sanitizedMaterials];
    const allRemainingExtras = [...otherExtras, ...sanitizedExtras];

    saveCurriculum({
      subjects: [...otherSubjects, ...sanitizedSubjects],
      chapters: [...otherChapters, ...sanitizedChapters],
      lessons: allRemainingLessons,
      materials: allRemainingMaterials,
      extras: allRemainingExtras,
    });

    // Clean up orphaned disk files if videos or PDFs were deleted/replaced
    const nextVideoSet = new Set([
      ...sanitizedLessons.map((l) => l.video_url),
      ...sanitizedExtras.filter((ex) => ex.type === 'video' && ex.url).map((ex) => ex.url!),
    ]);
    const removedVideoUrls = [
      ...previousCourseLessons.map((l) => l.video_url),
      ...previousCourseExtras.filter((ex) => ex.type === 'video' && ex.url).map((ex) => ex.url!),
    ].filter((url) => !nextVideoSet.has(url));
    deleteUnreferencedVideoFiles(removedVideoUrls, allRemainingLessons, allRemainingExtras);

    const nextMatSet = new Set([
      ...sanitizedMaterials.map((m) => m.file_url),
      ...sanitizedExtras.filter((ex) => ex.type === 'pdf' && ex.url).map((ex) => ex.url!),
    ]);
    const removedMatUrls = [
      ...previousCourseMaterials.map((m) => m.file_url),
      ...previousCourseExtras.filter((ex) => ex.type === 'pdf' && ex.url).map((ex) => ex.url!),
    ].filter((url) => !nextMatSet.has(url));
    deleteUnreferencedMaterialFiles(removedMatUrls, allRemainingMaterials, allRemainingExtras);

    // Broadcast notification automatically when new classes/lessons or EXTRA items are added
    const prevLessonIds = new Set(previousCourseLessons.map((l) => l.id));
    const addedLessons = sanitizedLessons.filter((l) => !prevLessonIds.has(l.id));
    if (addedLessons.length > 0) {
      const catalog = loadSiteCatalog();
      const matchedCourse = catalog.courses?.find((c) => c.id === courseId);
      const courseTitle = matchedCourse?.title || courseId;
      const latestLesson = addedLessons[addedLessons.length - 1];
      broadcastNotification({
        type: 'NEW_CLASS',
        title:
          addedLessons.length === 1
            ? `নতুন ক্লাস আপলোড: ${latestLesson.title}`
            : `${addedLessons.length} টি নতুন ক্লাস আপলোড হয়েছে`,
        message: `${courseTitle} কোর্সে "${latestLesson.title}" যুক্ত করা হয়েছে।`,
        courseId,
        courseTitle,
        link: `/course/${encodeURIComponent(courseId)}`,
        dedupeKey: `class:${courseId}:${latestLesson.id}`,
      });
    }

    const prevExtraIds = new Set(previousCourseExtras.map((ex) => ex.id));
    const addedExtras = sanitizedExtras.filter((ex) => !prevExtraIds.has(ex.id));
    if (addedExtras.length > 0) {
      const catalog = loadSiteCatalog();
      const matchedCourse = catalog.courses?.find((c) => c.id === courseId);
      const courseTitle = matchedCourse?.title || courseId;
      const latestExtra = addedExtras[addedExtras.length - 1];
      broadcastNotification({
        type: 'NEW_CLASS',
        title: `EXTRA ফোল্ডারে নতুন আপডেট: ${latestExtra.title}`,
        message: `${courseTitle} কোর্সের EXTRA ফোল্ডারে "${latestExtra.title}" যুক্ত করা হয়েছে।`,
        courseId,
        courseTitle,
        link: `/course/${encodeURIComponent(courseId)}`,
        dedupeKey: `extra:${courseId}:${latestExtra.id}`,
      });
    }

    return res.json({
      saved: true,
      subjects: sanitizedSubjects,
      chapters: sanitizedChapters,
      lessons: annotateLessons(sanitizedLessons),
      materials: annotateMaterials(sanitizedMaterials),
      extras: annotateExtras(sanitizedExtras),
      subjectCount: sanitizedSubjects.length,
      chapterCount: sanitizedChapters.length,
      lessonCount: sanitizedLessons.length,
      extraCount: sanitizedExtras.length,
    });
  });

  // Enrollment-gated curriculum endpoint using Single Source of Truth verifyCourseAccess
  router.get('/:courseId/curriculum', async (req: Request, res: Response) => {
    const { courseId } = req.params;
    const userId = typeof req.query.userId === 'string' ? req.query.userId : '';

    res.setHeader('Cache-Control', 'no-store, private');

    const current = loadCurriculum();
    const courseSubjects = (current.subjects || [])
      .filter((s) => s.course_id === courseId)
      .sort((a, b) => a.order_index - b.order_index);
    const courseChapters = current.chapters
      .filter((c) => c.course_id === courseId)
      .sort((a, b) => a.order_index - b.order_index);
    const courseLessons = current.lessons
      .filter((l) => l.course_id === courseId)
      .sort((a, b) => a.order_index - b.order_index);
    const courseMaterials = current.materials.filter((m) => m.course_id === courseId);
    const courseExtras = (current.extras || []).filter((ex) => ex.course_id === courseId);

    const access = await verifyCourseAccess(userId, courseId);
    if (!access.allowed || !access.enrollment) {
      return res.json({
        enrolled: false,
        accessStatus: access.reason,
        message: access.message,
        expiresAt: access.enrollment?.expiresAt || null,
        revokedAt: access.enrollment?.revokedAt || null,
        revocationReason: access.enrollment?.revocationReason || null,
        subjectCount: courseSubjects.length,
        chapterCount: courseChapters.length,
        lessonCount: courseLessons.length,
        extraCount: courseExtras.length,
        subjects: [],
        chapters: [],
        lessons: [],
        materials: [],
        extras: [],
      });
    }

    const tokenVersion = access.enrollment.accessTokenVersion || 1;
    const signedLessons = annotateLessons(courseLessons).map((lesson) => {
      const uploadedFilename = extractUploadedVideoFilename(lesson.video_url);
      if (!uploadedFilename) {
        return lesson;
      }
      const token = signMediaAccessToken(
        {
          userId: access.enrollment!.userId,
          courseId,
          resourceType: 'lesson',
          resourceId: lesson.id,
          tokenVersion,
        },
        3600
      );
      const protectedStreamUrl = `/api/courses/${encodeURIComponent(
        courseId
      )}/lessons/${encodeURIComponent(lesson.id)}/stream?token=${encodeURIComponent(token)}`;

      return {
        ...lesson,
        video_url: protectedStreamUrl,
        streamUrl: protectedStreamUrl,
      };
    });

    const signedMaterials = annotateMaterials(courseMaterials).map((mat) => {
      const token = signMediaAccessToken(
        {
          userId: access.enrollment!.userId,
          courseId,
          resourceType: 'material',
          resourceId: mat.id,
          tokenVersion,
        },
        3600
      );
      return {
        ...mat,
        downloadUrl: `/api/courses/${encodeURIComponent(
          courseId
        )}/materials/${encodeURIComponent(mat.id)}/file?token=${encodeURIComponent(token)}`,
      };
    });

    const signedExtras = annotateExtras(courseExtras).map((ex) => {
      if (ex.type === 'video' && ex.url) {
        const uploadedFilename = extractUploadedVideoFilename(ex.url);
        if (uploadedFilename) {
          const token = signMediaAccessToken(
            {
              userId: access.enrollment!.userId,
              courseId,
              resourceType: 'extra',
              resourceId: ex.id,
              tokenVersion,
            },
            3600
          );
          const protectedStreamUrl = `/api/courses/${encodeURIComponent(
            courseId
          )}/extras/${encodeURIComponent(ex.id)}/stream?token=${encodeURIComponent(token)}`;
          return {
            ...ex,
            url: protectedStreamUrl,
            streamUrl: protectedStreamUrl,
          };
        }
        return { ...ex, streamUrl: ex.url };
      }

      if (ex.type === 'pdf' && ex.url) {
        const token = signMediaAccessToken(
          {
            userId: access.enrollment!.userId,
            courseId,
            resourceType: 'extra',
            resourceId: ex.id,
            tokenVersion,
          },
          3600
        );
        return {
          ...ex,
          downloadUrl: `/api/courses/${encodeURIComponent(
            courseId
          )}/extras/${encodeURIComponent(ex.id)}/file?token=${encodeURIComponent(token)}`,
        };
      }

      return ex;
    });

    const courseMeta = getCourseFromCatalog(courseId);

    return res.json({
      enrolled: true,
      accessStatus: 'ACTIVE',
      expiresAt: access.enrollment.expiresAt,
      groupAccess: {
        enrollmentId: access.enrollment.id,
        groupJoinCode: access.enrollment.groupJoinCode || '',
        groupVerificationStatus: access.enrollment.groupVerificationStatus || 'PENDING',
        groupMemberHandle: access.enrollment.groupMemberHandle || '',
        groupPlatformSubmitted: access.enrollment.groupPlatformSubmitted || 'BOTH',
        groupSubmittedAt: access.enrollment.groupSubmittedAt || null,
        groupReviewedAt: access.enrollment.groupReviewedAt || null,
        groupReviewNote: access.enrollment.groupReviewNote || '',
        fbGroupUrl: courseMeta?.fbGroupUrl || '',
        telegramGroupUrl: courseMeta?.telegramGroupUrl || '',
      },
      subjectCount: courseSubjects.length,
      chapterCount: courseChapters.length,
      lessonCount: courseLessons.length,
      extraCount: courseExtras.length,
      subjects: courseSubjects,
      chapters: courseChapters,
      lessons: signedLessons,
      materials: signedMaterials,
      extras: signedExtras,
    });
  });

  return router;
}
