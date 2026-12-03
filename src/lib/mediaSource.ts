export type MediaKind = 'youtube' | 'vimeo' | 'gdrive' | 'html5' | 'external' | 'none';

export interface ResolvedMediaSource {
  kind: MediaKind;
  rawUrl: string;
  playbackUrl: string;
  embedUrl?: string;
  externalFallbackUrl?: string;
  isUploadedFile: boolean;
  mimeType?: string;
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|ogg|ogv|mov|m4v|mkv|3gp|avi)(\?.*)?$/i;
const UPLOADED_FILENAME_RE = /^vid_[a-zA-Z0-9-]+\.(mp4|webm|mov|m4v|ogg|ogv|mkv|3gp|avi)$/i;

function parseYouTubeStartSeconds(raw: string): number {
  try {
    const u = new URL(raw);
    const t = u.searchParams.get('t') || u.searchParams.get('start') || '';
    if (!t) return 0;
    if (/^\d+$/.test(t)) return parseInt(t, 10);
    let total = 0;
    const h = t.match(/(\d+)h/i);
    const m = t.match(/(\d+)m/i);
    const s = t.match(/(\d+)s/i);
    if (h) total += parseInt(h[1], 10) * 3600;
    if (m) total += parseInt(m[1], 10) * 60;
    if (s) total += parseInt(s[1], 10);
    return total;
  } catch {
    return 0;
  }
}

export function extractYouTubeId(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  // Bare 11-character YouTube ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  const patterns = [
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|live\/|shorts\/))([a-zA-Z0-9_-]{11})/i,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/i,
  ];

  for (const re of patterns) {
    const match = trimmed.match(re);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function extractVimeoId(url: string): string | null {
  const match = url.match(/(?:vimeo\.com\/(?:video\/)?|player\.vimeo\.com\/video\/)(\d{5,12})/i);
  return match?.[1] || null;
}

export function extractGoogleDriveId(url: string): string | null {
  const fileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch?.[1]) return fileMatch[1];

  const paramMatch = url.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  if (paramMatch?.[1]) return paramMatch[1];

  return null;
}

export function inferVideoMimeType(url: string): string | undefined {
  const clean = url.split('?')[0].toLowerCase();
  if (clean.endsWith('.mp4') || clean.endsWith('.m4v')) return 'video/mp4';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.ogg') || clean.endsWith('.ogv')) return 'video/ogg';
  return undefined;
}

export function normalizeRawVideoUrl(rawUrl: string): string {
  let url = (rawUrl || '').trim().replace(/^["']|["']$/g, '');
  if (!url) return '';

  // Handle bare uploaded filename saved without route prefix
  if (UPLOADED_FILENAME_RE.test(url)) {
    return `/api/courses/videos/${url}`;
  }

  // Convert Dropbox share URLs to direct raw stream URLs
  if (/dropbox\.com/i.test(url)) {
    if (/[?&]dl=0\b/i.test(url)) {
      url = url.replace(/([?&])dl=0\b/i, '$1raw=1');
    } else if (!/[?&](raw=1|dl=1)\b/i.test(url)) {
      url += (url.includes('?') ? '&' : '?') + 'raw=1';
    }
  }

  return url;
}

export function resolveMediaSource(
  rawUrl?: string,
  options?: { videoSource?: 'url' | 'upload'; mimeType?: string }
): ResolvedMediaSource {
  const url = normalizeRawVideoUrl(rawUrl || '');
  if (!url) {
    return {
      kind: 'none',
      rawUrl: '',
      playbackUrl: '',
      isUploadedFile: false,
    };
  }

  const isProtectedStream =
    url.startsWith('/api/courses/') && /\/lessons\/[^/]+\/stream(\?|$)/.test(url);

  const isUploaded =
    options?.videoSource === 'upload' ||
    url.startsWith('/api/courses/videos/') ||
    isProtectedStream;

  // 1. Uploaded local video, protected lesson stream, or blob/data video
  if (
    url.startsWith('/api/courses/videos/') ||
    isProtectedStream ||
    url.startsWith('blob:') ||
    url.startsWith('data:video/')
  ) {
    return {
      kind: 'html5',
      rawUrl: url,
      playbackUrl: url,
      isUploadedFile: url.startsWith('/api/courses/videos/') || isProtectedStream,
      mimeType: options?.mimeType || inferVideoMimeType(url),
    };
  }

  // 2. YouTube (watch, youtu.be, embed, live, shorts)
  const ytId = extractYouTubeId(url);
  if (ytId) {
    const startSec = parseYouTubeStartSeconds(url);
    const startParam = startSec > 0 ? `&start=${startSec}` : '';
    return {
      kind: 'youtube',
      rawUrl: url,
      playbackUrl: `https://www.youtube.com/embed/${ytId}?rel=0&modestbranding=1&playsinline=1${startParam}`,
      embedUrl: `https://www.youtube.com/embed/${ytId}?rel=0&modestbranding=1&playsinline=1${startParam}`,
      externalFallbackUrl: `https://www.youtube.com/watch?v=${ytId}`,
      isUploadedFile: false,
    };
  }

  // 3. Vimeo
  const vimeoId = extractVimeoId(url);
  if (vimeoId) {
    return {
      kind: 'vimeo',
      rawUrl: url,
      playbackUrl: `https://player.vimeo.com/video/${vimeoId}?title=0&byline=0&portrait=0`,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}?title=0&byline=0&portrait=0`,
      externalFallbackUrl: `https://vimeo.com/${vimeoId}`,
      isUploadedFile: false,
    };
  }

  // 4. Google Drive
  const driveId = extractGoogleDriveId(url);
  if (driveId) {
    return {
      kind: 'gdrive',
      rawUrl: url,
      playbackUrl: `https://drive.google.com/file/d/${driveId}/preview`,
      embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
      externalFallbackUrl: `https://drive.google.com/file/d/${driveId}/view`,
      isUploadedFile: false,
    };
  }

  // 5. Direct HTML5 video URLs (extension match, Dropbox raw, Firebase Storage video, or explicit upload source)
  const isFirebaseMedia = /firebasestorage\.googleapis\.com/i.test(url) && /alt=media/i.test(url);
  const isDropboxRaw = /dropbox\.com/i.test(url) && /raw=1|dl=1/i.test(url);
  if (isUploaded || DIRECT_VIDEO_EXT_RE.test(url) || isFirebaseMedia || isDropboxRaw) {
    return {
      kind: 'html5',
      rawUrl: url,
      playbackUrl: url,
      externalFallbackUrl: url,
      isUploadedFile: isUploaded,
      mimeType: options?.mimeType || inferVideoMimeType(url),
    };
  }

  // 6. Unknown external URL
  return {
    kind: 'external',
    rawUrl: url,
    playbackUrl: url,
    externalFallbackUrl: url,
    isUploadedFile: false,
  };
}
