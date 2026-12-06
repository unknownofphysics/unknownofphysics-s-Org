import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getDataDir,
  notifyDataFileChanged,
  registerDataCacheReset,
} from '../storage/dataDir.ts';
import type {
  AuditLog,
  CouponRule,
  CourseRecord,
  Enrollment,
  PaymentOrder,
  PromoValidationResult,
  ReferralReward,
} from './types.ts';

export interface PaymentDatabaseState {
  paymentOrders: PaymentOrder[];
  enrollments: Enrollment[];
  referralRewards: ReferralReward[];
  auditLogs: AuditLog[];
}

export interface CouponDatabaseState {
  couponsEnabled: boolean;
  coupons: CouponRule[];
}

// Authoritative fallback course catalog (never trust client-sent prices)
const COURSE_CATALOG: CourseRecord[] = [
  {
    id: 'ct-1',
    slug: 'ct-1',
    title: 'HSC Science - First Paper',
    priceBdt: 4000,
    category: 'SCIENCE',
    accessDurationDays: 365,
  },
  {
    id: 'ct-2',
    slug: 'ct-2',
    title: 'HSC Science - Second Paper',
    priceBdt: 4500,
    category: 'SCIENCE',
    accessDurationDays: 365,
  },
  {
    id: 'ct-3',
    slug: 'ct-3',
    title: 'Medical Science Special',
    priceBdt: 3000,
    category: 'ADMISSION',
    accessDurationDays: 180,
  },
];

const DEFAULT_COUPONS_STATE: CouponDatabaseState = {
  couponsEnabled: true,
  coupons: [],
};

const DATA_DIR = getDataDir();
const DB_FILE = path.join(DATA_DIR, 'payments-db.json');
const COUPONS_FILE = path.join(DATA_DIR, 'coupons-db.json');
const SITE_DB_FILE = path.join(DATA_DIR, 'site-db.json');

let memoryState: PaymentDatabaseState | null = null;
let enrollmentByUserCourseIndex = new Map<string, Enrollment>();
let txQueue: Promise<unknown> = Promise.resolve();

// Non-blocking coalesced disk persistence for payment/enrollment state
let paymentFlushTimer: ReturnType<typeof setTimeout> | null = null;
let paymentFlushInFlight: Promise<void> | null = null;
let paymentDirty = false;

// Cached site-db courses lookup keyed by file mtimeMs
let cachedSiteCoursesMtime = -1;
let cachedSiteCoursesMap = new Map<string, CourseRecord>();

// Dynamic coupons state in memory + persisted JSON
let couponsMemory: CouponDatabaseState | null = null;

registerDataCacheReset(() => {
  memoryState = null;
  enrollmentByUserCourseIndex = new Map();
  couponsMemory = null;
  cachedSiteCoursesMtime = -1;
  cachedSiteCoursesMap = new Map();
  paymentDirty = false;
});

function rebuildEnrollmentIndex(state: PaymentDatabaseState): void {
  const map = new Map<string, Enrollment>();
  for (const enr of state.enrollments) {
    map.set(`${enr.userId}::${enr.courseId}`, enr);
  }
  enrollmentByUserCourseIndex = map;
}

function loadCouponsState(): CouponDatabaseState {
  if (couponsMemory) return couponsMemory;
  try {
    if (fs.existsSync(COUPONS_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(COUPONS_FILE, 'utf8')
      ) as Partial<CouponDatabaseState>;
      couponsMemory = {
        couponsEnabled:
          typeof parsed.couponsEnabled === 'boolean' ? parsed.couponsEnabled : true,
        coupons: Array.isArray(parsed.coupons)
          ? parsed.coupons
          : [...DEFAULT_COUPONS_STATE.coupons],
      };
      return couponsMemory;
    }
  } catch {
    // ignore corrupt coupon file and seed defaults
  }
  couponsMemory = structuredClone(DEFAULT_COUPONS_STATE);
  saveCouponsState(couponsMemory);
  return couponsMemory;
}

function saveCouponsState(next: CouponDatabaseState): void {
  couponsMemory = next;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${COUPONS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, COUPONS_FILE);
    notifyDataFileChanged('coupons-db.json');
  } catch (err) {
    console.warn('[PaymentStore] Could not save coupons-db.json:', err);
  }
}

export function getCouponsState(): CouponDatabaseState {
  const state = loadCouponsState();
  return {
    couponsEnabled: state.couponsEnabled,
    coupons: [...state.coupons],
  };
}

export function setCouponsGlobalEnabled(enabled: boolean): CouponDatabaseState {
  const current = loadCouponsState();
  const updated: CouponDatabaseState = {
    ...current,
    couponsEnabled: Boolean(enabled),
  };
  saveCouponsState(updated);
  return updated;
}

function normalizeCourseIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    const clean = String(item || '').trim();
    if (clean) unique.add(clean);
  }
  return Array.from(unique);
}

export function upsertCouponRule(input: {
  id?: string;
  code: string;
  discountType?: 'PERCENT' | 'FIXED';
  discountValue: number;
  maxDiscountBdt?: number | null;
  appliesTo?: 'ALL' | 'COURSES' | 'BOOKS';
  courseIds?: string[];
  bookIds?: string[];
  label?: string;
  isActive?: boolean;
}): CouponRule {
  const current = loadCouponsState();
  const cleanCode = String(input.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');

  if (!cleanCode || cleanCode.length < 2) {
    throw new Error('কুপন কোড কমপক্ষে ২ অক্ষরের হতে হবে (যেমন: EID25)।');
  }

  const discountType = input.discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
  const rawVal = Number(input.discountValue);
  if (!Number.isFinite(rawVal) || rawVal <= 0) {
    throw new Error('ডিসকাউন্টের পরিমাণ ০-এর বেশি হতে হবে।');
  }

  const discountValue =
    discountType === 'PERCENT'
      ? Math.min(100, Math.max(1, Math.round(rawVal * 100) / 100))
      : Math.max(1, Math.round(rawVal));

  const maxCap =
    typeof input.maxDiscountBdt === 'number' && input.maxDiscountBdt > 0
      ? Math.round(input.maxDiscountBdt)
      : null;

  const normalizedCourseIds =
    input.courseIds !== undefined ? normalizeCourseIds(input.courseIds) : undefined;
  const normalizedBookIds =
    input.bookIds !== undefined ? normalizeCourseIds(input.bookIds) : undefined;
  const appliesTo: 'ALL' | 'COURSES' | 'BOOKS' =
    input.appliesTo === 'COURSES' || input.appliesTo === 'BOOKS'
      ? input.appliesTo
      : 'ALL';

  const autoLabel =
    input.label?.trim() ||
    (discountType === 'PERCENT'
      ? `${discountValue}% ছাড়${maxCap ? ` (সর্বোচ্চ ৳${maxCap})` : ''}`
      : `৳${discountValue} ফ্ল্যাট ছাড়`);

  const nowIso = new Date().toISOString();
  const existingIdx = current.coupons.findIndex(
    (c) => (input.id && c.id === input.id) || c.code === cleanCode
  );

  let savedRule: CouponRule;
  if (existingIdx >= 0) {
    savedRule = {
      ...current.coupons[existingIdx],
      code: cleanCode,
      discountType,
      discountValue,
      maxDiscountBdt: maxCap,
      appliesTo: input.appliesTo !== undefined ? appliesTo : current.coupons[existingIdx].appliesTo || 'ALL',
      courseIds:
        normalizedCourseIds !== undefined
          ? normalizedCourseIds
          : current.coupons[existingIdx].courseIds || [],
      bookIds:
        normalizedBookIds !== undefined
          ? normalizedBookIds
          : current.coupons[existingIdx].bookIds || [],
      label: autoLabel,
      isActive:
        typeof input.isActive === 'boolean'
          ? input.isActive
          : current.coupons[existingIdx].isActive,
      updatedAt: nowIso,
    };
    const nextList = [...current.coupons];
    nextList[existingIdx] = savedRule;
    saveCouponsState({ ...current, coupons: nextList });
  } else {
    savedRule = {
      id: `cpn_${crypto.randomBytes(5).toString('hex')}`,
      code: cleanCode,
      discountType,
      discountValue,
      maxDiscountBdt: maxCap,
      appliesTo,
      courseIds: normalizedCourseIds || [],
      bookIds: normalizedBookIds || [],
      label: autoLabel,
      isActive: typeof input.isActive === 'boolean' ? input.isActive : true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    saveCouponsState({
      ...current,
      coupons: [savedRule, ...current.coupons],
    });
  }

  return savedRule;
}

export function toggleCouponRule(
  couponId: string,
  patch: {
    isActive?: boolean;
    discountValue?: number;
    appliesTo?: 'ALL' | 'COURSES' | 'BOOKS';
    courseIds?: string[];
    bookIds?: string[];
  }
): CouponRule | null {
  const current = loadCouponsState();
  const idx = current.coupons.findIndex((c) => c.id === couponId);
  if (idx < 0) return null;

  const target = { ...current.coupons[idx] };
  if (typeof patch.isActive === 'boolean') {
    target.isActive = patch.isActive;
  } else if (
    typeof patch.discountValue !== 'number' &&
    patch.courseIds === undefined &&
    patch.bookIds === undefined &&
    patch.appliesTo === undefined
  ) {
    target.isActive = !target.isActive;
  }

  if (typeof patch.discountValue === 'number' && Number.isFinite(patch.discountValue) && patch.discountValue > 0) {
    target.discountValue =
      target.discountType === 'PERCENT'
        ? Math.min(100, Math.max(1, Math.round(patch.discountValue * 100) / 100))
        : Math.max(1, Math.round(patch.discountValue));
    target.label =
      target.discountType === 'PERCENT'
        ? `${target.discountValue}% ছাড়${target.maxDiscountBdt ? ` (সর্বোচ্চ ৳${target.maxDiscountBdt})` : ''}`
        : `৳${target.discountValue} ফ্ল্যাট ছাড়`;
  }

  if (patch.appliesTo === 'ALL' || patch.appliesTo === 'COURSES' || patch.appliesTo === 'BOOKS') {
    target.appliesTo = patch.appliesTo;
  }

  if (patch.courseIds !== undefined) {
    target.courseIds = normalizeCourseIds(patch.courseIds);
  }

  if (patch.bookIds !== undefined) {
    target.bookIds = normalizeCourseIds(patch.bookIds);
  }

  target.updatedAt = new Date().toISOString();
  const nextList = [...current.coupons];
  nextList[idx] = target;
  saveCouponsState({ ...current, coupons: nextList });
  return target;
}

export function deleteCouponRule(couponId: string): boolean {
  const current = loadCouponsState();
  const nextList = current.coupons.filter((c) => c.id !== couponId);
  if (nextList.length === current.coupons.length) return false;
  saveCouponsState({ ...current, coupons: nextList });
  return true;
}

function loadState(): PaymentDatabaseState {
  if (memoryState) return memoryState;

  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PaymentDatabaseState>;
      memoryState = {
        paymentOrders: Array.isArray(parsed.paymentOrders) ? parsed.paymentOrders : [],
        enrollments: Array.isArray(parsed.enrollments) ? parsed.enrollments : [],
        referralRewards: Array.isArray(parsed.referralRewards)
          ? parsed.referralRewards
          : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      };
      rebuildEnrollmentIndex(memoryState);
      return memoryState;
    }
  } catch (err) {
    console.warn('[PaymentStore] Falling back to clean in-memory state:', err);
  }

  memoryState = {
    paymentOrders: [],
    enrollments: [],
    referralRewards: [],
    auditLogs: [],
  };
  rebuildEnrollmentIndex(memoryState);
  return memoryState;
}

async function performPaymentAsyncFlush(): Promise<void> {
  if (!paymentDirty || !memoryState) return;
  paymentDirty = false;
  const serialized = JSON.stringify(memoryState);
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmpFile, serialized, 'utf8');
    await fs.promises.rename(tmpFile, DB_FILE);
    notifyDataFileChanged('payments-db.json');
  } catch (err) {
    paymentDirty = true;
    console.warn('[PaymentStore] Async flush error:', err);
  }
}

function schedulePaymentFlush(): void {
  paymentDirty = true;
  if (paymentFlushTimer) return;
  paymentFlushTimer = setTimeout(() => {
    paymentFlushTimer = null;
    if (!paymentFlushInFlight) {
      paymentFlushInFlight = performPaymentAsyncFlush()
        .catch(() => undefined)
        .finally(() => {
          paymentFlushInFlight = null;
          if (paymentDirty) schedulePaymentFlush();
        });
    }
  }, 300);
}

export function flushPaymentsToDiskSync(): void {
  if (paymentFlushTimer) {
    clearTimeout(paymentFlushTimer);
    paymentFlushTimer = null;
  }
  if (!paymentDirty || !memoryState) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(memoryState), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
    paymentDirty = false;
    notifyDataFileChanged('payments-db.json');
  } catch (err) {
    console.warn('[PaymentStore] Sync flush failed:', err);
  }
}

function persistState(state: PaymentDatabaseState): void {
  memoryState = state;
  rebuildEnrollmentIndex(state);
  schedulePaymentFlush();
}

/**
 * Serializes state mutations like a SERIALIZABLE DB transaction with rollback on error.
 */
export function runAtomicTransaction<T>(
  fn: (state: PaymentDatabaseState) => Promise<T> | T
): Promise<T> {
  const next = txQueue.then(async () => {
    const snapshot = structuredClone(loadState());
    const result = await fn(snapshot);
    persistState(snapshot);
    return result;
  });

  txQueue = next.catch(() => undefined);
  return next;
}

export function sanitizeGroupUrl(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) return '';
  try {
    const parsed = new URL(val);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'tg:'
    ) {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function getCachedSiteCoursesMap(): Map<string, CourseRecord> {
  try {
    if (!fs.existsSync(SITE_DB_FILE)) return cachedSiteCoursesMap;
    const stat = fs.statSync(SITE_DB_FILE);
    if (stat.mtimeMs === cachedSiteCoursesMtime) {
      return cachedSiteCoursesMap;
    }
    const parsed = JSON.parse(fs.readFileSync(SITE_DB_FILE, 'utf8'));
    const nextMap = new Map<string, CourseRecord>();
    if (Array.isArray(parsed?.courses)) {
      for (const custom of parsed.courses) {
        if (!custom?.id) continue;
        const normalized = String(custom.price ?? '0').replace(/[০-৯]/g, (d) =>
          String('০১২৩৪৫৬৭৮৯'.indexOf(d))
        );
        const priceBdt =
          normalized.trim().toLowerCase() === 'free'
            ? 0
            : parseInt(normalized.replace(/[^0-9]/g, ''), 10) || 0;
        const rawDays = Number(custom.accessDurationDays);
        nextMap.set(custom.id, {
          id: custom.id,
          slug: custom.id,
          title: String(custom.title || 'Course'),
          priceBdt,
          category: String(custom.category || 'COURSE'),
          accessDurationDays:
            isFinite(rawDays) && rawDays > 0 ? Math.floor(rawDays) : null,
          accessExpiresAt:
            typeof custom.accessExpiresAt === 'string' && custom.accessExpiresAt
              ? custom.accessExpiresAt
              : null,
          fbGroupUrl: sanitizeGroupUrl(custom.fbGroupUrl),
          telegramGroupUrl: sanitizeGroupUrl(custom.telegramGroupUrl),
        });
      }
    }
    cachedSiteCoursesMap = nextMap;
    cachedSiteCoursesMtime = stat.mtimeMs;
    return cachedSiteCoursesMap;
  } catch {
    return cachedSiteCoursesMap;
  }
}

export function getCourseFromCatalog(
  courseId: string,
  fallbackTitle?: string,
  fallbackPriceBdt?: number
): CourseRecord | null {
  const custom = getCachedSiteCoursesMap().get(courseId);
  if (custom) return custom;

  const matched = COURSE_CATALOG.find(
    (c) => c.id === courseId || c.slug === courseId
  );
  if (matched) return matched;

  if (fallbackTitle && typeof fallbackPriceBdt === 'number' && fallbackPriceBdt >= 0) {
    return {
      id: courseId,
      slug: courseId,
      title: fallbackTitle,
      priceBdt: fallbackPriceBdt,
      category: 'COURSE',
    };
  }
  return null;
}

export function computeCourseExpiryDate(
  course: CourseRecord | null,
  enrolledAt: Date = new Date()
): string | null {
  if (!course) return null;
  if (course.accessExpiresAt) {
    const fixed = new Date(course.accessExpiresAt);
    if (!isNaN(fixed.getTime())) return fixed.toISOString();
  }
  if (typeof course.accessDurationDays === 'number' && course.accessDurationDays > 0) {
    const exp = new Date(enrolledAt.getTime() + course.accessDurationDays * 86400_000);
    return exp.toISOString();
  }
  return null;
}

export function calculatePromoPricing(
  originalPrice: number,
  promoCode?: string,
  targetOrCourseId?: string | { courseId?: string; bookId?: string }
): PromoValidationResult {
  const courseId =
    typeof targetOrCourseId === 'string'
      ? targetOrCourseId
      : targetOrCourseId?.courseId;
  const bookId =
    typeof targetOrCourseId === 'object' && targetOrCourseId
      ? targetOrCourseId.bookId
      : undefined;

  const couponState = loadCouponsState();
  const cleanCode = (promoCode || '').trim().toUpperCase();

  if (!couponState.couponsEnabled) {
    return {
      valid: false,
      couponsEnabled: false,
      code: cleanCode,
      originalPrice,
      discountAmount: 0,
      payableAmount: originalPrice,
      message: 'বর্তমানে কুপন সিস্টেম সাময়িকভাবে বন্ধ রাখা হয়েছে।',
    };
  }

  if (!cleanCode) {
    return {
      valid: false,
      couponsEnabled: true,
      code: '',
      originalPrice,
      discountAmount: 0,
      payableAmount: originalPrice,
      message: 'কোনো কুপন কোড দেওয়া হয়নি।',
    };
  }

  const coupon = couponState.coupons.find((c) => c.code === cleanCode);
  if (!coupon || !coupon.isActive) {
    return {
      valid: false,
      couponsEnabled: true,
      code: cleanCode,
      originalPrice,
      discountAmount: 0,
      payableAmount: originalPrice,
      message: coupon && !coupon.isActive
        ? `কুপন কোড "${cleanCode}" বর্তমানে বন্ধ (OFF) রয়েছে।`
        : 'কুপন কোডটি সঠিক নয় বা মেয়াদ শেষ হয়ে গেছে।',
    };
  }

  const scope = coupon.appliesTo || 'ALL';
  if (bookId && scope === 'COURSES') {
    return {
      valid: false,
      couponsEnabled: true,
      code: cleanCode,
      originalPrice,
      discountAmount: 0,
      payableAmount: originalPrice,
      message: `কুপন কোড "${cleanCode}" শুধুমাত্র কোর্সের জন্য প্রযোজ্য।`,
    };
  }
  if (courseId && !bookId && scope === 'BOOKS') {
    return {
      valid: false,
      couponsEnabled: true,
      code: cleanCode,
      originalPrice,
      discountAmount: 0,
      payableAmount: originalPrice,
      message: `কুপন কোড "${cleanCode}" শুধুমাত্র বুক শপের জন্য প্রযোজ্য।`,
    };
  }

  if (bookId) {
    if (Array.isArray(coupon.bookIds) && coupon.bookIds.length > 0 && !coupon.bookIds.includes(bookId)) {
      return {
        valid: false,
        couponsEnabled: true,
        code: cleanCode,
        originalPrice,
        discountAmount: 0,
        payableAmount: originalPrice,
        message: `কুপন কোড "${cleanCode}" এই বইয়ের জন্য প্রযোজ্য নয়।`,
      };
    }
  } else if (Array.isArray(coupon.courseIds) && coupon.courseIds.length > 0) {
    if (!courseId || !coupon.courseIds.includes(courseId)) {
      return {
        valid: false,
        couponsEnabled: true,
        code: cleanCode,
        originalPrice,
        discountAmount: 0,
        payableAmount: originalPrice,
        message: `কুপন কোড "${cleanCode}" এই কোর্সের জন্য প্রযোজ্য নয়।`,
      };
    }
  }

  let discount =
    coupon.discountType === 'PERCENT'
      ? Math.round((originalPrice * coupon.discountValue) / 100)
      : coupon.discountValue;

  if (typeof coupon.maxDiscountBdt === 'number' && coupon.maxDiscountBdt > 0) {
    discount = Math.min(discount, coupon.maxDiscountBdt);
  }
  discount = Math.max(0, Math.min(discount, originalPrice));

  return {
    valid: true,
    couponsEnabled: true,
    code: coupon.code,
    originalPrice,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    discountAmount: discount,
    payableAmount: Math.max(0, originalPrice - discount),
    label: coupon.label,
    message:
      coupon.discountType === 'PERCENT'
        ? `কুপন "${coupon.code}" প্রয়োগ হয়েছে — ${coupon.discountValue}% ছাড়!`
        : `কুপন "${coupon.code}" প্রয়োগ হয়েছে — ৳${discount} ছাড়!`,
  };
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function generateGroupJoinCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function getOrderById(orderId: string): PaymentOrder | null {
  const state = loadState();
  return state.paymentOrders.find((o) => o.id === orderId) || null;
}

export function getOrderByBkashPaymentId(paymentId: string): PaymentOrder | null {
  const state = loadState();
  return state.paymentOrders.find((o) => o.bkashPaymentId === paymentId) || null;
}

export function getOrderBySslTranId(tranId: string): PaymentOrder | null {
  const state = loadState();
  return state.paymentOrders.find((o) => o.sslTranId === tranId) || null;
}

export function listAllOrders(userId?: string): PaymentOrder[] {
  const state = loadState();
  const list = userId
    ? state.paymentOrders.filter((o) => o.userId === userId)
    : state.paymentOrders;
  return [...list].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function listAllEnrollments(): Enrollment[] {
  const state = loadState();
  return [...state.enrollments].sort(
    (a, b) => new Date(b.enrolledAt).getTime() - new Date(a.enrolledAt).getTime()
  );
}

export function getEnrollmentByUserAndCourse(
  userId: string,
  courseId: string
): Enrollment | null {
  loadState();
  return enrollmentByUserCourseIndex.get(`${userId}::${courseId}`) || null;
}

export function getUserEnrollments(userId: string): Enrollment[] {
  const state = loadState();
  const now = Date.now();
  return state.enrollments.filter((e) => {
    if (e.userId !== userId || e.status !== 'ACTIVE') return false;
    if (e.expiresAt && now >= new Date(e.expiresAt).getTime()) return false;
    return true;
  });
}

export function getAllUserEnrollments(userId: string): Enrollment[] {
  const state = loadState();
  return state.enrollments
    .filter((e) => e.userId === userId)
    .sort(
      (a, b) =>
        new Date(b.enrolledAt).getTime() - new Date(a.enrolledAt).getTime()
    );
}

export function getOrderAuditLogs(orderId: string): AuditLog[] {
  const state = loadState();
  return state.auditLogs.filter((l) => l.orderId === orderId);
}
