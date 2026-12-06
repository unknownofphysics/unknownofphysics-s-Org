import { MOCK_COURSES, MOCK_MENTORS } from '../data/mockData';

export function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeSetLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore QuotaExceededError — server .data/site-db.json remains authoritative
  }
}

export async function fetchServerCatalog() {
  try {
    const res = await fetch('/api/courses/catalog', { cache: 'no-store' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function loadEnrollmentCountsSynced(): Promise<Record<string, number>> {
  try {
    const res = await fetch('/api/courses/enrollment-counts', { cache: 'no-store' });
    if (!res.ok) return {};
    const data = await res.json();
    return data?.counts && typeof data.counts === 'object' ? data.counts : {};
  } catch {
    return {};
  }
}

export async function pushServerCatalog(payload: {
  courses?: any[];
  mentors?: any[];
  settings?: Record<string, any>;
}) {
  try {
    await fetch('/api/courses/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Best effort server sync
  }
}

export async function loadCoursesSynced() {
  const local = safeJsonParse<any[]>(localStorage.getItem('restored_courses'), []);
  const server = await fetchServerCatalog();

  if (server?.courses && Array.isArray(server.courses) && server.courses.length > 0) {
    safeSetLocal('restored_courses', server.courses);
    return server.courses;
  }

  if (local.length > 0) {
    // Seed server catalog from localStorage if server hasn't received it yet
    pushServerCatalog({ courses: local });
    return local;
  }

  return MOCK_COURSES;
}

export async function loadMentorsSynced() {
  const local = safeJsonParse<any[]>(localStorage.getItem('restored_mentors'), []);
  const server = await fetchServerCatalog();

  if (server?.mentors && Array.isArray(server.mentors) && server.mentors.length > 0) {
    safeSetLocal('restored_mentors', server.mentors);
    return server.mentors;
  }

  if (local.length > 0) {
    pushServerCatalog({ mentors: local });
    return local;
  }

  return MOCK_MENTORS;
}

export interface GalleryImageItem {
  id: string;
  url: string;
  caption?: string;
  createdAt?: string;
}

export interface BranchContactItem {
  id: string;
  branchName?: string;
  location: string;
  phone: string;
}

export function sanitizeExternalUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'tg:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    ) {
      return parsed.toString();
    }
  } catch {
    // Allow plain domain-like URLs without protocol by prepending https://
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
      return `https://${trimmed}`;
    }
  }
  return '';
}

export const DEFAULT_SITE_SETTINGS = {
  logoUrl: '',
  idCardBackLogoUrl: '',
  idCardBackText: '',
  freeFolderLogoUrl: '',
  paidFolderLogoUrl: '',
  categoryLogos: {
    CLASS_6: '',
    CLASS_7: '',
    CLASS_8: '',
    SSC: '',
    HSC_SCIENCE: '',
  } as Record<string, string>,
  ownerName: 'Academic Director',
  ownerTitle: 'Founder & Academic Lead',
  ownerImage: '',
  developerName: 'Platform Engineering Team',
  developerTitle: 'Systems & Architecture',
  developerImage: '',
  facebookUrl: 'https://facebook.com',
  youtubeUrl: 'https://youtube.com',
  bkashNumber: '01XXXXXXXXX',
  nagadNumber: '01XXXXXXXXX',
  rocketNumber: '01XXXXXXXXX',
  ownerOrganization: 'Unknown Of Physics',
  officialEmail: 'contact@unknownofphysics.com',
  officialLocation: 'Dhaka, Bangladesh',
  officialPhone: '+880 1XXX-XXXXXX',
  otherBranches: [] as BranchContactItem[],
  tradeLicense: '',
  galleryImages: [] as GalleryImageItem[],
  officialFbGroupUrl: '',
  officialTelegramGroupUrl: '',
  officialWhatsappNumber: '',
};

function scrubLegacySiteDefaults(raw: Record<string, any>): Record<string, any> {
  const next = { ...raw };
  if (typeof next.logoUrl === 'string' && next.logoUrl.trim() === '/logo.png') {
    next.logoUrl = '';
  }
  if (typeof next.idCardBackLogoUrl === 'string' && next.idCardBackLogoUrl.trim() === '/logo.png') {
    next.idCardBackLogoUrl = '';
  }
  if (typeof next.ownerName === 'string' && /mehedi hasan sweet/i.test(next.ownerName)) {
    next.ownerName = DEFAULT_SITE_SETTINGS.ownerName;
  }
  if (typeof next.ownerImage === 'string' && /seed=Mehedi/i.test(next.ownerImage)) {
    next.ownerImage = '';
  }
  if (typeof next.developerName === 'string' && /mehedi hasan sweet/i.test(next.developerName)) {
    next.developerName = DEFAULT_SITE_SETTINGS.developerName;
  }
  if (typeof next.developerImage === 'string' && /seed=Mehedi/i.test(next.developerImage)) {
    next.developerImage = '';
  }
  delete next.footerSlides;
  delete next.footerCarouselIntervalMs;
  return next;
}

export async function loadSettingsSynced() {
  const local = safeJsonParse<Record<string, any> | null>(
    localStorage.getItem('restored_settings'),
    null
  );
  const server = await fetchServerCatalog();

  if (server?.settings && typeof server.settings === 'object') {
    const cleanServer = scrubLegacySiteDefaults(server.settings);
    const merged = {
      ...DEFAULT_SITE_SETTINGS,
      ...cleanServer,
      categoryLogos: {
        ...DEFAULT_SITE_SETTINGS.categoryLogos,
        ...(cleanServer.categoryLogos || {}),
      },
    };
    safeSetLocal('restored_settings', merged);
    return merged;
  }

  if (local) {
    const cleanLocal = scrubLegacySiteDefaults(local);
    const merged = {
      ...DEFAULT_SITE_SETTINGS,
      ...cleanLocal,
      categoryLogos: {
        ...DEFAULT_SITE_SETTINGS.categoryLogos,
        ...(cleanLocal.categoryLogos || {}),
      },
    };
    pushServerCatalog({ settings: merged });
    return merged;
  }

  return DEFAULT_SITE_SETTINGS;
}
