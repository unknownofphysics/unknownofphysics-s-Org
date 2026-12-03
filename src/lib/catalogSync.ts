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

export interface FooterSlideItem {
  id: string;
  imageUrl: string;
  title?: string;
  subtitle?: string;
  linkUrl?: string;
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
  logoUrl: '/logo.png',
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
  ownerName: 'Mehedi Hasan Sweet',
  ownerTitle: 'Founder',
  ownerImage: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Mehedi',
  developerName: 'Mehedi Hasan Sweet',
  developerTitle: 'Strategic Developer',
  developerImage: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Mehedi',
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
  footerSlides: undefined as FooterSlideItem[] | undefined,
  footerCarouselIntervalMs: 4500,
  officialFbGroupUrl: '',
  officialTelegramGroupUrl: '',
  officialWhatsappNumber: '',
};

export async function loadSettingsSynced() {
  const local = safeJsonParse<Record<string, any> | null>(
    localStorage.getItem('restored_settings'),
    null
  );
  const server = await fetchServerCatalog();

  if (server?.settings && typeof server.settings === 'object') {
    const merged = {
      ...DEFAULT_SITE_SETTINGS,
      ...server.settings,
      categoryLogos: {
        ...DEFAULT_SITE_SETTINGS.categoryLogos,
        ...(server.settings.categoryLogos || {}),
      },
    };
    safeSetLocal('restored_settings', merged);
    return merged;
  }

  if (local) {
    const merged = {
      ...DEFAULT_SITE_SETTINGS,
      ...local,
      categoryLogos: {
        ...DEFAULT_SITE_SETTINGS.categoryLogos,
        ...(local.categoryLogos || {}),
      },
    };
    pushServerCatalog({ settings: merged });
    return merged;
  }

  return DEFAULT_SITE_SETTINGS;
}
