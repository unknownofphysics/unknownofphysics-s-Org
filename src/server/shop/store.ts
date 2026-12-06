import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getDataDir,
  notifyDataFileChanged,
  notifyDataFileDeleted,
  registerDataCacheReset,
} from '../storage/dataDir.ts';

export type BookClassCategory =
  | 'CLASS_6'
  | 'CLASS_7'
  | 'CLASS_8'
  | 'SSC'
  | 'HSC_SCIENCE'
  | 'ADMISSION';

export type BookFormatMode = 'EBOOK' | 'HARD_COPY' | 'BOTH';
export type BookOrderFormat = 'EBOOK' | 'HARD_COPY';
export type BookPaymentMethod = 'BKASH' | 'NAGAD' | 'ROCKET' | 'COD' | 'BANK';
export type BookPaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
export type BookTrackingStage =
  | 'ORDER_PLACED'
  | 'PAYMENT_VERIFIED'
  | 'PACKED'
  | 'COURIER_BOOKED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED';

export interface BookRecord {
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  description?: string;
  classCategory: BookClassCategory;
  formatMode: BookFormatMode;
  originalPriceBdt?: number;
  priceBdt: number;
  ebookPriceBdt?: number;
  deliveryChargeBdt: number;
  discountPercent?: number | null;
  coverUrl: string;
  previewImages: string[];
  ebookPdfFile?: string;
  ebookPdfName?: string;
  totalPages?: number;
  stock: number;
  active: boolean;
  featured?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicBookRecord extends Omit<BookRecord, 'ebookPdfFile'> {
  hasEbook: boolean;
}

export interface BookOrderRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  bookCoverUrl?: string;
  userId: string;
  studentId?: string;
  studentName: string;
  studentPhone: string;
  studentClass?: string;
  format: BookOrderFormat;
  quantity: number;
  unitPriceBdt: number;
  promoCode?: string;
  promoDiscountBdt: number;
  deliveryFeeBdt: number;
  amountBdt: number;
  paymentMethod: BookPaymentMethod;
  paymentStatus: BookPaymentStatus;
  transactionId: string;
  senderNumber?: string;
  shippingAddress: string;
  trackingStage: BookTrackingStage;
  courierName: string;
  parcelBookingNumber: string;
  courierNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface BooksDatabaseState {
  books: BookRecord[];
  orders: BookOrderRecord[];
}

const DATA_DIR = getDataDir();
const BOOKS_DB_FILE = path.join(DATA_DIR, 'books-db.json');
const BOOKS_MEDIA_DIR = path.join(DATA_DIR, 'books');

let memoryState: BooksDatabaseState | null = null;

registerDataCacheReset(() => {
  memoryState = null;
});

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BOOKS_MEDIA_DIR)) {
    fs.mkdirSync(BOOKS_MEDIA_DIR, { recursive: true });
  }
}

function loadState(): BooksDatabaseState {
  if (memoryState) return memoryState;
  ensureDirs();
  try {
    if (fs.existsSync(BOOKS_DB_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(BOOKS_DB_FILE, 'utf8')
      ) as Partial<BooksDatabaseState>;
      memoryState = {
        books: Array.isArray(parsed.books) ? parsed.books : [],
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      };
      return memoryState;
    }
  } catch {
    // ignore corrupt JSON and seed empty store
  }
  memoryState = { books: [], orders: [] };
  return memoryState;
}

function persistState(next: BooksDatabaseState): void {
  ensureDirs();
  memoryState = next;
  const tmp = `${BOOKS_DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, BOOKS_DB_FILE);
  notifyDataFileChanged('books-db.json');
}

export function normalizeBookClassCategory(raw: unknown): BookClassCategory {
  const clean = String(raw || '')
    .trim()
    .toUpperCase();
  if (clean === 'CLASS_6' || clean.includes('SIX') || clean.includes('6') || clean.includes('৬')) {
    return 'CLASS_6';
  }
  if (clean === 'CLASS_7' || clean.includes('SEVEN') || clean.includes('7') || clean.includes('৭')) {
    return 'CLASS_7';
  }
  if (clean === 'CLASS_8' || clean.includes('EIGHT') || clean.includes('8') || clean.includes('৮')) {
    return 'CLASS_8';
  }
  if (
    clean === 'SSC' ||
    clean.includes('9') ||
    clean.includes('10') ||
    clean.includes('৯') ||
    clean.includes('১০')
  ) {
    return 'SSC';
  }
  if (
    clean === 'ADMISSION' ||
    clean.includes('ADMIT') ||
    clean.includes('VARSITY') ||
    clean.includes('MEDICAL') ||
    clean.includes('BUET')
  ) {
    return 'ADMISSION';
  }
  return 'HSC_SCIENCE';
}

export function normalizeBookFormatMode(raw: unknown): BookFormatMode {
  const clean = String(raw || '')
    .trim()
    .toUpperCase();
  if (clean === 'EBOOK') return 'EBOOK';
  if (clean === 'BOTH') return 'BOTH';
  return 'HARD_COPY';
}

export function isValidSafeBookMediaFilename(filename: string): boolean {
  return (
    /^[a-zA-Z0-9._-]{3,160}$/.test(filename) &&
    !filename.includes('..') &&
    path.basename(filename) === filename
  );
}

export function saveBookMediaFile(
  prefix: 'cov' | 'prev' | 'ebk',
  ext: string,
  buffer: Buffer
): string {
  ensureDirs();
  const safeExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || (prefix === 'ebk' ? 'pdf' : 'png');
  const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(5).toString('hex')}.${safeExt}`;
  const targetPath = path.join(BOOKS_MEDIA_DIR, filename);
  fs.writeFileSync(targetPath, buffer);
  notifyDataFileChanged(`books/${filename}`);
  return filename;
}

export function resolveBookMediaPath(filename: string): string | null {
  if (!isValidSafeBookMediaFilename(filename)) return null;
  ensureDirs();
  const resolved = path.resolve(BOOKS_MEDIA_DIR, filename);
  const baseDir = path.resolve(BOOKS_MEDIA_DIR);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

export function deleteBookMediaFile(filename: string): void {
  if (!isValidSafeBookMediaFilename(filename)) return;
  const resolved = resolveBookMediaPath(filename);
  if (resolved && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore
    }
  }
  notifyDataFileDeleted(`books/${filename}`);
}

export function toPublicBook(book: BookRecord): PublicBookRecord {
  const { ebookPdfFile, ...rest } = book;
  return {
    ...rest,
    hasEbook: Boolean(ebookPdfFile),
  };
}

export function listAllBooks(): BookRecord[] {
  const state = loadState();
  return [...state.books].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getBookById(bookId: string): BookRecord | null {
  const state = loadState();
  return state.books.find((b) => b.id === bookId) || null;
}

export function upsertBookRecord(input: Partial<BookRecord> & { title: string }): BookRecord {
  const state = loadState();
  const nowIso = new Date().toISOString();
  const existingIdx = input.id
    ? state.books.findIndex((b) => b.id === input.id)
    : -1;
  const prev = existingIdx >= 0 ? state.books[existingIdx] : null;

  const priceBdt = Math.max(0, Math.round(Number(input.priceBdt ?? prev?.priceBdt ?? 0) || 0));
  const origRaw =
    input.originalPriceBdt !== undefined
      ? Number(input.originalPriceBdt) || 0
      : Number(prev?.originalPriceBdt) || 0;
  const originalPriceBdt = origRaw > priceBdt ? Math.round(origRaw) : undefined;
  const computedDiscount =
    originalPriceBdt && originalPriceBdt > priceBdt
      ? Math.round(((originalPriceBdt - priceBdt) / originalPriceBdt) * 100)
      : input.discountPercent ?? prev?.discountPercent ?? null;

  const ebookPriceBdtRaw =
    input.ebookPriceBdt !== undefined && input.ebookPriceBdt !== null
      ? Math.max(0, Math.round(Number(input.ebookPriceBdt) || 0))
      : prev?.ebookPriceBdt;

  const nextBook: BookRecord = {
    id: prev?.id || `book_${crypto.randomBytes(6).toString('hex')}`,
    title: String(input.title || '').trim(),
    subtitle: input.subtitle !== undefined ? String(input.subtitle || '').trim() : prev?.subtitle,
    author: input.author !== undefined ? String(input.author || '').trim() : prev?.author,
    description:
      input.description !== undefined ? String(input.description || '').trim() : prev?.description,
    classCategory: normalizeBookClassCategory(
      input.classCategory ?? prev?.classCategory ?? 'HSC_SCIENCE'
    ),
    formatMode: normalizeBookFormatMode(
      input.formatMode ?? prev?.formatMode ?? 'HARD_COPY'
    ),
    originalPriceBdt,
    priceBdt,
    ebookPriceBdt: ebookPriceBdtRaw,
    deliveryChargeBdt: Math.max(
      0,
      Math.round(Number(input.deliveryChargeBdt ?? prev?.deliveryChargeBdt ?? 0) || 0)
    ),
    discountPercent: computedDiscount,
    coverUrl:
      input.coverUrl !== undefined ? String(input.coverUrl || '').trim() : prev?.coverUrl || '',
    previewImages: Array.isArray(input.previewImages)
      ? input.previewImages.map((u) => String(u || '').trim()).filter(Boolean)
      : prev?.previewImages || [],
    ebookPdfFile:
      input.ebookPdfFile !== undefined
        ? String(input.ebookPdfFile || '').trim() || undefined
        : prev?.ebookPdfFile,
    ebookPdfName:
      input.ebookPdfName !== undefined
        ? String(input.ebookPdfName || '').trim() || undefined
        : prev?.ebookPdfName,
    totalPages:
      input.totalPages !== undefined
        ? Math.max(0, Math.round(Number(input.totalPages) || 0)) || undefined
        : prev?.totalPages,
    stock: Math.max(0, Math.round(Number(input.stock ?? prev?.stock ?? 50) || 0)),
    active: input.active !== undefined ? Boolean(input.active) : prev?.active ?? true,
    featured: input.featured !== undefined ? Boolean(input.featured) : prev?.featured ?? false,
    createdAt: prev?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (prev?.ebookPdfFile && nextBook.ebookPdfFile !== prev.ebookPdfFile) {
    deleteBookMediaFile(prev.ebookPdfFile);
  }

  const nextBooks = [...state.books];
  if (existingIdx >= 0) {
    nextBooks[existingIdx] = nextBook;
  } else {
    nextBooks.unshift(nextBook);
  }
  persistState({ ...state, books: nextBooks });
  return nextBook;
}

export function deleteBookRecord(bookId: string): boolean {
  const state = loadState();
  const target = state.books.find((b) => b.id === bookId);
  if (!target) return false;

  if (target.ebookPdfFile) {
    deleteBookMediaFile(target.ebookPdfFile);
  }
  if (target.coverUrl?.startsWith('/api/shop/assets/')) {
    deleteBookMediaFile(target.coverUrl.split('/').pop() || '');
  }
  for (const img of target.previewImages || []) {
    if (img.startsWith('/api/shop/assets/')) {
      deleteBookMediaFile(img.split('/').pop() || '');
    }
  }

  persistState({
    ...state,
    books: state.books.filter((b) => b.id !== bookId),
  });
  return true;
}

export function listAllBookOrders(userId?: string): BookOrderRecord[] {
  const state = loadState();
  const filtered = userId
    ? state.orders.filter((o) => o.userId === userId)
    : state.orders;
  return [...filtered].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getBookOrderById(orderId: string): BookOrderRecord | null {
  const state = loadState();
  return state.orders.find((o) => o.id === orderId) || null;
}

export function createBookOrderRecord(
  input: Omit<BookOrderRecord, 'id' | 'createdAt' | 'updatedAt'>
): BookOrderRecord {
  const state = loadState();
  const nowIso = new Date().toISOString();
  const created: BookOrderRecord = {
    ...input,
    id: `bord_${crypto.randomBytes(6).toString('hex')}`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  persistState({
    ...state,
    orders: [created, ...state.orders],
  });
  return created;
}

export function updateBookOrderRecord(
  orderId: string,
  patch: Partial<
    Pick<
      BookOrderRecord,
      | 'paymentStatus'
      | 'trackingStage'
      | 'courierName'
      | 'parcelBookingNumber'
      | 'courierNote'
      | 'transactionId'
    >
  >
): BookOrderRecord | null {
  const state = loadState();
  const idx = state.orders.findIndex((o) => o.id === orderId);
  if (idx < 0) return null;
  const current = state.orders[idx];

  const nextPaymentStatus = patch.paymentStatus ?? current.paymentStatus;
  let nextStage = patch.trackingStage ?? current.trackingStage;
  const nextParcelNum =
    patch.parcelBookingNumber !== undefined
      ? String(patch.parcelBookingNumber).trim()
      : current.parcelBookingNumber;

  if (
    !patch.trackingStage &&
    nextPaymentStatus === 'PAID' &&
    nextStage === 'ORDER_PLACED'
  ) {
    nextStage = 'PAYMENT_VERIFIED';
  }
  if (
    !patch.trackingStage &&
    nextParcelNum &&
    (nextStage === 'ORDER_PLACED' ||
      nextStage === 'PAYMENT_VERIFIED' ||
      nextStage === 'PACKED')
  ) {
    nextStage = 'COURIER_BOOKED';
  }

  const updated: BookOrderRecord = {
    ...current,
    paymentStatus: nextPaymentStatus,
    trackingStage: nextStage,
    courierName:
      patch.courierName !== undefined ? String(patch.courierName).trim() : current.courierName,
    parcelBookingNumber: nextParcelNum,
    courierNote:
      patch.courierNote !== undefined ? String(patch.courierNote).trim() : current.courierNote,
    transactionId:
      patch.transactionId !== undefined ? String(patch.transactionId).trim() : current.transactionId,
    updatedAt: new Date().toISOString(),
  };

  const nextOrders = [...state.orders];
  nextOrders[idx] = updated;
  persistState({ ...state, orders: nextOrders });
  return updated;
}

export function deleteBookOrderRecord(orderId: string): boolean {
  const state = loadState();
  const before = state.orders.length;
  const nextOrders = state.orders.filter((o) => o.id !== orderId);
  if (nextOrders.length === before) return false;
  persistState({ ...state, orders: nextOrders });
  return true;
}

export function hasStudentUnlockedEbook(userId: string, bookId: string): boolean {
  if (!userId || !bookId) return false;
  const state = loadState();
  return state.orders.some(
    (o) =>
      o.userId === userId &&
      o.bookId === bookId &&
      o.paymentStatus === 'PAID' &&
      o.format === 'EBOOK'
  );
}

export function getUnlockedBookIdsForUser(userId: string): string[] {
  if (!userId) return [];
  const state = loadState();
  const ids = new Set<string>();
  for (const o of state.orders) {
    if (o.userId === userId && o.paymentStatus === 'PAID' && o.format === 'EBOOK') {
      ids.add(o.bookId);
    }
  }
  return Array.from(ids);
}
