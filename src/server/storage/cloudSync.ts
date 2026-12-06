import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { del, get, list, put } from '@vercel/blob';
import { getDataDir, resetAllDataCaches } from './dataDir.ts';

const MEDIA_BUCKET = 'uop-media';
const STATE_TABLE = 'uop_app_state';
const STUDENTS_TABLE = 'students';
const ADMINS_TABLE = 'admins';
const BOOKS_TABLE = 'books';
const BOOK_ORDERS_TABLE = 'book_orders';

const VERCEL_STATE_PREFIX = 'uop-state/';
const VERCEL_MEDIA_PREFIX = 'uop-media/';
const KV_STATE_PREFIX = 'uop:state:';
const KV_MEDIA_PREFIX = 'uop:media:';
const KV_SOFT_DELETED_STUDENTS_KEY = 'uop:students:deleted';

const MAX_MEDIA_SYNC_BYTES = 45 * 1024 * 1024;
const MAX_KV_MEDIA_SYNC_BYTES = 750 * 1024;

const TRACKED_STATE_FILES = new Set<string>([
  'admin-auth.json',
  'otp-sender-config.json',
  '.admin-session-secret',
  '.admin-otp-challenges.json',
  'students-db.json',
  '.student-qr-secret',
  '.student-otp-challenges.json',
  'site-db.json',
  'curriculum-db.json',
  'progress-db.json',
  'payments-db.json',
  'coupons-db.json',
  'exams-db.json',
  'mentor-applications-db.json',
  'notifications-db.json',
  'routines-db.json',
  'books-db.json',
]);

const FAST_FLUSH_FILES = new Set<string>([
  'students-db.json',
  'admin-auth.json',
  'otp-sender-config.json',
  'books-db.json',
]);

const TRACKED_MEDIA_FOLDERS = ['gallery', 'materials', 'routines', 'videos', 'books'] as const;

let cachedSupabaseClient: SupabaseClient | null = null;
let cachedSupabaseSig = '';
let bucketEnsured = false;

let hydrated = false;
let lastHydratedAt = 0;
let hydrationPromise: Promise<void> | null = null;
let lastSyncError: string | null = null;
let preferredBlobAccess: 'private' | 'public' = 'private';

const syncedHashes = new Map<string, string>();
const syncedAuthHashes = new Map<string, string>();
const studentAuthUidById = new Map<string, string>();
const pendingUpserts = new Set<string>();
const pendingDeletes = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let activeFlushPromise: Promise<void> | null = null;

export function isServerlessRuntime(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

export function getCloudStorageConfig(): {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  supabaseConfigured: boolean;
  blobToken: string;
  kvUrl: string;
  kvToken: string;
  blobConfigured: boolean;
  kvConfigured: boolean;
  configured: boolean;
  provider: 'SUPABASE' | 'VERCEL_KV_AND_BLOB' | 'VERCEL_BLOB' | 'VERCEL_KV' | 'LOCAL';
  providerLabel: string;
} {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const supabaseConfigured = Boolean(supabaseUrl && supabaseServiceRoleKey);

  const blobToken = (process.env.BLOB_READ_WRITE_TOKEN || '').trim();
  const kvUrl = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).trim().replace(/\/+$/, '');
  const kvToken = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();

  const blobConfigured = Boolean(blobToken);
  const kvConfigured = Boolean(kvUrl && kvToken);
  const configured = supabaseConfigured || blobConfigured || kvConfigured;

  let provider: 'SUPABASE' | 'VERCEL_KV_AND_BLOB' | 'VERCEL_BLOB' | 'VERCEL_KV' | 'LOCAL' = 'LOCAL';
  let providerLabel = 'Local Disk Storage';
  if (supabaseConfigured) {
    provider = 'SUPABASE';
    providerLabel = 'Supabase PostgreSQL & Storage';
  } else if (kvConfigured && blobConfigured) {
    provider = 'VERCEL_KV_AND_BLOB';
    providerLabel = 'Vercel KV + Vercel Blob';
  } else if (blobConfigured) {
    provider = 'VERCEL_BLOB';
    providerLabel = 'Vercel Blob Storage';
  } else if (kvConfigured) {
    provider = 'VERCEL_KV';
    providerLabel = 'Vercel KV (Redis)';
  }

  return {
    supabaseUrl,
    supabaseServiceRoleKey,
    supabaseConfigured,
    blobToken,
    kvUrl,
    kvToken,
    blobConfigured,
    kvConfigured,
    configured,
    provider,
    providerLabel,
  };
}

export function isCloudStorageConfigured(): boolean {
  return getCloudStorageConfig().configured;
}

export function hasPendingCloudSync(): boolean {
  return pendingUpserts.size > 0 || pendingDeletes.size > 0;
}

export function getCloudSyncStatus(): {
  configured: boolean;
  hydrated: boolean;
  pendingCount: number;
  lastSyncError: string | null;
  provider: string;
  providerLabel: string;
  supabaseConfigured: boolean;
  supabaseProjectRef: string | null;
  blobConfigured: boolean;
  kvConfigured: boolean;
  runtime: 'vercel' | 'node';
} {
  const cfg = getCloudStorageConfig();
  let supabaseProjectRef: string | null = null;
  if (cfg.supabaseUrl) {
    try {
      const host = new URL(cfg.supabaseUrl).hostname;
      supabaseProjectRef = host.split('.')[0] || null;
    } catch {
      supabaseProjectRef = null;
    }
  }
  const missingServiceKeyNotice =
    !cfg.supabaseConfigured && Boolean(cfg.supabaseUrl)
      ? 'Supabase Project URL যুক্ত আছে, কিন্তু ব্যাকএন্ড সিঙ্ক চালু করতে Supabase Dashboard -> Project Settings -> API থেকে service_role secret key নিয়ে SUPABASE_SERVICE_ROLE_KEY-তে দিন।'
      : null;

  return {
    configured: cfg.configured,
    hydrated,
    pendingCount: pendingUpserts.size + pendingDeletes.size,
    lastSyncError: lastSyncError || missingServiceKeyNotice,
    provider: cfg.provider,
    providerLabel: cfg.providerLabel,
    supabaseConfigured: cfg.supabaseConfigured,
    supabaseProjectRef,
    blobConfigured: cfg.blobConfigured,
    kvConfigured: cfg.kvConfigured,
    runtime: isServerlessRuntime() ? 'vercel' : 'node',
  };
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const cfg = getCloudStorageConfig();
  if (!cfg.supabaseConfigured) return null;
  const sig = `${cfg.supabaseUrl}::${cfg.supabaseServiceRoleKey.length}`;
  if (!cachedSupabaseClient || cachedSupabaseSig !== sig) {
    cachedSupabaseClient = createClient(cfg.supabaseUrl, cfg.supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedSupabaseSig = sig;
  }
  return cachedSupabaseClient;
}

function normalizeRelPath(relPath: string): string {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();
}

function isTrackedStateKey(rel: string): boolean {
  return TRACKED_STATE_FILES.has(rel);
}

function isTrackedMediaKey(rel: string): boolean {
  if (!rel || rel.endsWith('.tmp') || rel.includes('.tmp.')) return false;
  if (rel.startsWith('videos/_chunks')) return false;
  return TRACKED_MEDIA_FOLDERS.some((folder) => rel.startsWith(`${folder}/`));
}

function resolveInsideDataDir(rel: string): string | null {
  const dataDir = path.resolve(getDataDir());
  const full = path.resolve(dataDir, rel);
  if (!full.startsWith(dataDir + path.sep)) return null;
  return full;
}

function sha1(input: Buffer | string): string {
  return crypto.createHash('sha1').update(input).digest('hex');
}

function guessContentType(rel: string): string {
  const lower = rel.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  return 'application/octet-stream';
}

function mapStudentToSupabaseRow(st: any): Record<string, any> | null {
  if (!st || typeof st !== 'object' || !st.id || !st.studentId) return null;
  return {
    id: String(st.id),
    student_id: String(st.studentId),
    user_id: st.userId ? String(st.userId) : null,
    password_hash: st.passwordHash ? String(st.passwordHash) : null,
    otp_verified: Boolean(st.otpVerified !== false),
    verified_channel: st.verifiedChannel === 'email' ? 'email' : 'phone',
    email: String(st.email || ''),
    phone: String(st.phone || ''),
    full_name: String(st.full_name || ''),
    father_name: String(st.fatherName || ''),
    mother_name: String(st.motherName || ''),
    gender: String(st.gender || ''),
    blood_group: String(st.bloodGroup || ''),
    parent_phone: String(st.parentPhone || ''),
    address: String(st.address || ''),
    institute: String(st.institute || ''),
    student_class: String(st.studentClass || ''),
    ssc_year: String(st.sscYear || ''),
    hsc_year: String(st.hscYear || ''),
    avatar_url: String(st.avatar_url || ''),
    locked_identity:
      st.lockedIdentity && typeof st.lockedIdentity === 'object' ? st.lockedIdentity : {},
    is_deleted: false,
    deleted_at: null,
    created_at: st.createdAt || new Date().toISOString(),
    updated_at: st.updatedAt || new Date().toISOString(),
  };
}

function mapSupabaseRowToStudent(row: any): Record<string, any> | null {
  if (!row || typeof row !== 'object' || !row.id || !row.student_id) return null;
  return {
    id: String(row.id),
    studentId: String(row.student_id),
    userId: row.user_id ? String(row.user_id) : null,
    passwordHash: row.password_hash ? String(row.password_hash) : null,
    otpVerified: Boolean(row.otp_verified !== false),
    verifiedChannel: row.verified_channel === 'email' ? 'email' : 'phone',
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    full_name: String(row.full_name || ''),
    fatherName: String(row.father_name || ''),
    motherName: String(row.mother_name || ''),
    gender: String(row.gender || ''),
    bloodGroup: String(row.blood_group || ''),
    parentPhone: String(row.parent_phone || ''),
    address: String(row.address || ''),
    institute: String(row.institute || ''),
    studentClass: String(row.student_class || ''),
    sscYear: String(row.ssc_year || ''),
    hscYear: String(row.hsc_year || ''),
    avatar_url: String(row.avatar_url || ''),
    lockedIdentity:
      row.locked_identity && typeof row.locked_identity === 'object' ? row.locked_identity : {},
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function toE164Phone(phone: string | undefined | null): string | null {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (/^01\d{9}$/.test(digits)) return `+88${digits}`;
  if (/^8801\d{9}$/.test(digits)) return `+${digits}`;
  if (/^\+8801\d{9}$/.test(digits)) return digits;
  if (/^\+\d{10,15}$/.test(digits)) return digits;
  if (/^\d{10,15}$/.test(digits)) return `+${digits}`;
  return null;
}

function normalizeAuthPhoneDigits(phone: string | undefined | null): string {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length >= 13) {
    return digits.slice(2); // 01XXXXXXXXX
  }
  return digits;
}

function resolveStudentAuthEmail(st: any): string {
  const rawEmail = String(st?.email || '').trim().toLowerCase();
  if (rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return rawEmail;
  }
  const cleanPhone = String(st?.phone || '').replace(/[^\d]/g, '');
  if (cleanPhone) {
    return `${cleanPhone}@uop-mobile.com`;
  }
  return `${String(st?.id || 'student').replace(/[^a-zA-Z0-9_.-]/g, '')}@uop-mobile.com`;
}

function buildStudentAuthMetadata(st: any): Record<string, any> {
  const rawEmail = String(st?.email || '').trim().toLowerCase();
  return {
    student_internal_id: String(st?.id || ''),
    studentId: String(st?.studentId || ''),
    userId: st?.userId ? String(st.userId) : undefined,
    full_name: String(st?.full_name || st?.userId || 'Student'),
    mobile: String(st?.phone || ''),
    real_email: rawEmail && !rawEmail.endsWith('@uop-mobile.com') ? rawEmail : '',
    fatherName: String(st?.fatherName || ''),
    motherName: String(st?.motherName || ''),
    gender: String(st?.gender || ''),
    bloodGroup: String(st?.bloodGroup || ''),
    parentPhone: String(st?.parentPhone || ''),
    address: String(st?.address || ''),
    institute: String(st?.institute || ''),
    studentClass: String(st?.studentClass || ''),
    sscYear: String(st?.sscYear || ''),
    hscYear: String(st?.hscYear || ''),
    verifiedChannel: st?.verifiedChannel === 'email' ? 'email' : 'phone',
    avatar_url: String(st?.avatar_url || ''),
  };
}

interface AuthUserLookupMaps {
  byUid: Map<string, any>;
  byEmail: Map<string, any>;
  byPhone: Map<string, any>;
  byStudentInternalId: Map<string, any>;
}

async function fetchAllSupabaseAuthUsers(client: SupabaseClient): Promise<AuthUserLookupMaps> {
  const maps: AuthUserLookupMaps = {
    byUid: new Map(),
    byEmail: new Map(),
    byPhone: new Map(),
    byStudentInternalId: new Map(),
  };

  for (let page = 1; page <= 10; page++) {
    const { data, error } = await client.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) {
      throw error;
    }
    const users = data?.users || [];
    for (const u of users) {
      if (!u?.id) continue;
      maps.byUid.set(u.id, u);
      if (u.email) {
        maps.byEmail.set(u.email.trim().toLowerCase(), u);
      }
      if (u.phone) {
        const norm = normalizeAuthPhoneDigits(u.phone);
        if (norm) maps.byPhone.set(norm, u);
      }
      const internalId = u.user_metadata?.student_internal_id;
      if (typeof internalId === 'string' && internalId.trim()) {
        maps.byStudentInternalId.set(internalId.trim(), u);
      }
    }
    if (users.length < 1000) break;
  }

  return maps;
}

function findMatchingAuthUser(st: any, maps: AuthUserLookupMaps, authEmail: string, e164Phone: string | null): any | null {
  const cachedUid = studentAuthUidById.get(String(st.id)) || (st.supabaseAuthId ? String(st.supabaseAuthId) : '');
  if (cachedUid && maps.byUid.has(cachedUid)) {
    return maps.byUid.get(cachedUid);
  }
  if (maps.byStudentInternalId.has(String(st.id))) {
    return maps.byStudentInternalId.get(String(st.id));
  }
  if (authEmail && maps.byEmail.has(authEmail)) {
    return maps.byEmail.get(authEmail);
  }
  if (e164Phone) {
    const norm = normalizeAuthPhoneDigits(e164Phone);
    if (norm && maps.byPhone.has(norm)) {
      return maps.byPhone.get(norm);
    }
  }
  return null;
}

async function upsertSingleStudentToSupabaseAuth(
  client: SupabaseClient,
  st: any,
  maps: AuthUserLookupMaps,
  plainPassword?: string
): Promise<string | null> {
  if (!st || typeof st !== 'object' || !st.id || st.otpVerified === false) {
    return null;
  }

  const studentIdKey = String(st.id);
  const authEmail = resolveStudentAuthEmail(st);
  const e164Phone = toE164Phone(st.phone);
  const userMetadata = buildStudentAuthMetadata(st);
  const authHash = sha1(JSON.stringify({ authEmail, e164Phone, userMetadata }));

  const existingAuthUser = findMatchingAuthUser(st, maps, authEmail, e164Phone);
  if (existingAuthUser && !plainPassword && syncedAuthHashes.get(studentIdKey) === authHash) {
    studentAuthUidById.set(studentIdKey, existingAuthUser.id);
    return existingAuthUser.id;
  }

  if (existingAuthUser) {
    const updateAttrs: Record<string, any> = {
      email_confirm: true,
      user_metadata: userMetadata,
    };
    if ((existingAuthUser.email || '').trim().toLowerCase() !== authEmail) {
      updateAttrs.email = authEmail;
    }
    if (e164Phone && normalizeAuthPhoneDigits(existingAuthUser.phone) !== normalizeAuthPhoneDigits(e164Phone)) {
      updateAttrs.phone = e164Phone;
      updateAttrs.phone_confirm = true;
    }
    if (plainPassword && plainPassword.length >= 6) {
      updateAttrs.password = plainPassword;
    }

    let { data, error } = await client.auth.admin.updateUserById(existingAuthUser.id, updateAttrs);
    if (error && updateAttrs.phone) {
      const retryAttrs = { ...updateAttrs };
      delete retryAttrs.phone;
      delete retryAttrs.phone_confirm;
      const retried = await client.auth.admin.updateUserById(existingAuthUser.id, retryAttrs);
      data = retried.data;
      error = retried.error;
    }
    if (error) {
      console.warn(`[SupabaseAuth] updateUserById warning (${studentIdKey}):`, error.message);
      return existingAuthUser.id;
    }
    const uid = data?.user?.id || existingAuthUser.id;
    studentAuthUidById.set(studentIdKey, uid);
    syncedAuthHashes.set(studentIdKey, authHash);
    return uid;
  }

  const createAttrs: Record<string, any> = {
    email: authEmail,
    email_confirm: true,
    user_metadata: userMetadata,
  };
  if (e164Phone) {
    createAttrs.phone = e164Phone;
    createAttrs.phone_confirm = true;
  }
  if (plainPassword && plainPassword.length >= 6) {
    createAttrs.password = plainPassword;
  }

  let { data, error } = await client.auth.admin.createUser(createAttrs);
  if (error && createAttrs.phone && !/already|exists|registered/i.test(error.message || '')) {
    const retryAttrs = { ...createAttrs };
    delete retryAttrs.phone;
    delete retryAttrs.phone_confirm;
    const retried = await client.auth.admin.createUser(retryAttrs);
    data = retried.data;
    error = retried.error;
  }

  if (error && /already|exists|registered/i.test(error.message || '')) {
    const refreshed = await fetchAllSupabaseAuthUsers(client);
    const conflictUser = findMatchingAuthUser(st, refreshed, authEmail, e164Phone);
    if (conflictUser) {
      return upsertSingleStudentToSupabaseAuth(client, st, refreshed, plainPassword);
    }
  }

  if (error) {
    console.warn(`[SupabaseAuth] createUser warning (${studentIdKey}):`, error.message);
    return null;
  }

  const createdUser = data?.user;
  if (createdUser?.id) {
    studentAuthUidById.set(studentIdKey, createdUser.id);
    syncedAuthHashes.set(studentIdKey, authHash);
    maps.byUid.set(createdUser.id, createdUser);
    maps.byEmail.set(authEmail, createdUser);
    maps.byStudentInternalId.set(studentIdKey, createdUser);
    if (e164Phone) {
      maps.byPhone.set(normalizeAuthPhoneDigits(e164Phone), createdUser);
    }
    return createdUser.id;
  }
  return null;
}

async function syncAllStudentsToSupabaseAuth(client: SupabaseClient, students: any[]): Promise<void> {
  if (!Array.isArray(students) || students.length === 0) return;
  try {
    const maps = await fetchAllSupabaseAuthUsers(client);
    for (const st of students) {
      await upsertSingleStudentToSupabaseAuth(client, st, maps);
    }
  } catch (err: any) {
    lastSyncError = err?.message || 'Failed syncing students to Supabase Auth';
    console.warn('[SupabaseAuth] batch user sync warning:', lastSyncError);
  }
}

export async function syncStudentToSupabaseAuth(
  student: any,
  plainPassword?: string
): Promise<string | null> {
  const client = getSupabaseAdminClient();
  if (!client || !student || typeof student !== 'object' || !student.id) {
    return null;
  }
  try {
    const row = mapStudentToSupabaseRow(student);
    if (row) {
      await client.from(STUDENTS_TABLE).upsert([row], { onConflict: 'id' });
    }
  } catch (err: any) {
    console.warn('[SupabaseSync] immediate student table upsert warning:', err?.message || err);
  }
  try {
    const maps = await fetchAllSupabaseAuthUsers(client);
    return await upsertSingleStudentToSupabaseAuth(client, student, maps, plainPassword);
  } catch (err: any) {
    lastSyncError = err?.message || 'Failed syncing student to Supabase Auth';
    console.warn('[SupabaseAuth] immediate auth sync warning:', lastSyncError);
    return null;
  }
}

async function syncAdminsToSupabaseAuth(client: SupabaseClient, adminCfg: any): Promise<void> {
  if (!adminCfg || typeof adminCfg !== 'object') return;
  const approvedList = Array.isArray(adminCfg.approvedEmails)
    ? adminCfg.approvedEmails
        .map((e: any) => String(e || '').trim().toLowerCase())
        .filter((e: string) => Boolean(e) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    : [];
  const primaryEmail = String(adminCfg.adminEmail || '').trim().toLowerCase();
  if (primaryEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(primaryEmail) && !approvedList.includes(primaryEmail)) {
    approvedList.unshift(primaryEmail);
  }
  if (approvedList.length === 0) return;

  const adminRoles =
    adminCfg.adminRoles && typeof adminCfg.adminRoles === 'object' ? adminCfg.adminRoles : {};
  const adminPhone = String(adminCfg.adminPhone || '').trim();
  const username = String(adminCfg.username || 'admin').trim();

  try {
    const maps = await fetchAllSupabaseAuthUsers(client);
    const adminTableRows: Record<string, any>[] = [];

    for (const email of approvedList) {
      const role = email === primaryEmail ? 'FULL_ADMIN' : adminRoles[email] === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
      const isPrimary = email === primaryEmail;
      const e164Phone = isPrimary ? toE164Phone(adminPhone) : null;
      const appMetadata = {
        role: 'admin',
        is_admin: true,
        admin_role: role,
      };
      const userMetadata = {
        is_admin: true,
        admin_role: role,
        username: isPrimary ? username : email.split('@')[0],
        full_name: role === 'QR_SCANNER' ? 'QR Scanner Staff' : 'Admin Panel',
        phone: isPrimary ? adminPhone : '',
      };

      let existingAuth = maps.byEmail.get(email) || null;
      if (!existingAuth && e164Phone) {
        existingAuth = maps.byPhone.get(normalizeAuthPhoneDigits(e164Phone)) || null;
      }

      let supabaseUid: string | null = existingAuth?.id || null;
      if (existingAuth) {
        const updateAttrs: Record<string, any> = {
          email_confirm: true,
          app_metadata: { ...(existingAuth.app_metadata || {}), ...appMetadata },
          user_metadata: { ...(existingAuth.user_metadata || {}), ...userMetadata },
        };
        if ((existingAuth.email || '').trim().toLowerCase() !== email) {
          updateAttrs.email = email;
        }
        if (e164Phone && normalizeAuthPhoneDigits(existingAuth.phone) !== normalizeAuthPhoneDigits(e164Phone)) {
          updateAttrs.phone = e164Phone;
          updateAttrs.phone_confirm = true;
        }
        let { data, error } = await client.auth.admin.updateUserById(existingAuth.id, updateAttrs);
        if (error && updateAttrs.phone) {
          const retryAttrs = { ...updateAttrs };
          delete retryAttrs.phone;
          delete retryAttrs.phone_confirm;
          const retried = await client.auth.admin.updateUserById(existingAuth.id, retryAttrs);
          data = retried.data;
          error = retried.error;
        }
        if (data?.user?.id) {
          supabaseUid = data.user.id;
        } else if (error) {
          console.warn(`[SupabaseAuth] admin updateUserById warning (${email}):`, error.message);
        }
      } else {
        const createAttrs: Record<string, any> = {
          email,
          email_confirm: true,
          app_metadata: appMetadata,
          user_metadata: userMetadata,
        };
        if (e164Phone) {
          createAttrs.phone = e164Phone;
          createAttrs.phone_confirm = true;
        }
        let { data, error } = await client.auth.admin.createUser(createAttrs);
        if (error && createAttrs.phone && !/already|exists|registered/i.test(error.message || '')) {
          const retryAttrs = { ...createAttrs };
          delete retryAttrs.phone;
          delete retryAttrs.phone_confirm;
          const retried = await client.auth.admin.createUser(retryAttrs);
          data = retried.data;
          error = retried.error;
        }
        if (data?.user?.id) {
          supabaseUid = data.user.id;
          maps.byEmail.set(email, data.user);
        } else if (error) {
          console.warn(`[SupabaseAuth] admin createUser warning (${email}):`, error.message);
        }
      }

      adminTableRows.push({
        email,
        username: userMetadata.username,
        role,
        phone: isPrimary ? adminPhone : '',
        supabase_uid: supabaseUid,
        is_active: true,
        updated_at: new Date().toISOString(),
      });
    }

    if (adminTableRows.length > 0) {
      const { error: admErr } = await client
        .from(ADMINS_TABLE)
        .upsert(adminTableRows, { onConflict: 'email' });
      if (admErr) {
        console.warn('[SupabaseSync] public.admins upsert warning:', admErr.message);
      }
    }
  } catch (err: any) {
    lastSyncError = err?.message || 'Failed syncing admins to Supabase Auth';
    console.warn('[SupabaseAuth] admin auth sync warning:', lastSyncError);
  }
}

export async function syncAdminAuthConfigToSupabase(adminCfg?: any): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  let cfg = adminCfg;
  if (!cfg) {
    const adminPath = resolveInsideDataDir('admin-auth.json');
    if (adminPath && fs.existsSync(adminPath)) {
      try {
        cfg = JSON.parse(fs.readFileSync(adminPath, 'utf8'));
      } catch {
        cfg = null;
      }
    }
  }
  if (cfg) {
    await syncAdminsToSupabaseAuth(client, cfg);
  }
}

function mapBookToSupabaseRow(book: any): Record<string, any> | null {
  if (!book || typeof book !== 'object' || !book.id) return null;
  return {
    id: String(book.id),
    title: String(book.title || ''),
    subtitle: String(book.subtitle || ''),
    author: String(book.author || ''),
    class_category: String(book.classCategory || 'SSC'),
    format_mode: String(book.formatMode || 'HARD_COPY'),
    original_price_bdt: Number(book.originalPriceBdt) || 0,
    price_bdt: Number(book.priceBdt) || 0,
    delivery_charge_bdt: Number(book.deliveryChargeBdt) || 0,
    cover_url: String(book.coverUrl || ''),
    preview_images: Array.isArray(book.previewImages) ? book.previewImages : [],
    ebook_pdf_file: String(book.ebookPdfFile || ''),
    stock: Number(book.stock) || 0,
    active: book.active !== false,
    updated_at: book.updatedAt || new Date().toISOString(),
  };
}

function mapBookOrderToSupabaseRow(order: any): Record<string, any> | null {
  if (!order || typeof order !== 'object' || !order.id || !order.bookId) return null;
  return {
    id: String(order.id),
    book_id: String(order.bookId),
    user_id: String(order.userId || ''),
    student_id: String(order.studentId || ''),
    student_name: String(order.studentName || ''),
    student_phone: String(order.studentPhone || ''),
    student_class: String(order.studentClass || ''),
    format: String(order.format || 'HARD_COPY'),
    quantity: Number(order.quantity) || 1,
    amount_bdt: Number(order.amountBdt) || 0,
    payment_method: String(order.paymentMethod || ''),
    payment_status: String(order.paymentStatus || 'PENDING'),
    transaction_id: String(order.transactionId || ''),
    shipping_address: String(order.shippingAddress || ''),
    tracking_stage: String(order.trackingStage || 'ORDER_PLACED'),
    courier_name: String(order.courierName || ''),
    parcel_booking_number: String(order.parcelBookingNumber || ''),
    courier_note: String(order.courierNote || ''),
    updated_at: order.updatedAt || new Date().toISOString(),
  };
}

async function deleteStudentFromSupabaseAuth(
  client: SupabaseClient,
  studentInternalId: string,
  email?: string,
  phone?: string
): Promise<void> {
  try {
    const maps = await fetchAllSupabaseAuthUsers(client);
    const fakeSt = { id: studentInternalId, email, phone };
    const authEmail = email ? email.trim().toLowerCase() : '';
    const e164Phone = toE164Phone(phone);
    const target = findMatchingAuthUser(fakeSt, maps, authEmail, e164Phone);
    if (target?.id) {
      await client.auth.admin.deleteUser(target.id);
      studentAuthUidById.delete(studentInternalId);
      syncedAuthHashes.delete(studentInternalId);
    }
  } catch (err: any) {
    console.warn('[SupabaseAuth] deleteUser warning:', err?.message || err);
  }
}

async function ensureSupabaseMediaBucket(client: SupabaseClient): Promise<void> {
  if (bucketEnsured) return;
  try {
    const { data, error } = await client.storage.getBucket(MEDIA_BUCKET);
    if (data && !error) {
      bucketEnsured = true;
      return;
    }
    const created = await client.storage.createBucket(MEDIA_BUCKET, {
      public: false,
    });
    if (!created.error || /already exists/i.test(created.error.message || '')) {
      bucketEnsured = true;
    }
  } catch (err: any) {
    lastSyncError = err?.message || 'Storage bucket check failed';
  }
}

function deriveBlobEncryptionKey(blobToken: string): Buffer {
  const extraSecret = process.env.ADMIN_SESSION_SECRET?.trim() || '';
  return crypto
    .createHash('sha256')
    .update(`uop-vercel-state-v1:${blobToken}:${extraSecret}`)
    .digest();
}

function encryptStateForBlob(plaintext: string, blobToken: string): string {
  const key = deriveBlobEncryptionKey(blobToken);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64'),
  });
}

function decryptStateFromBlob(rawText: string, blobToken: string): string | null {
  try {
    const parsed = JSON.parse(rawText) as {
      v?: number;
      alg?: string;
      iv?: string;
      tag?: string;
      data?: string;
    };
    if (
      parsed &&
      parsed.v === 1 &&
      parsed.alg === 'aes-256-gcm' &&
      parsed.iv &&
      parsed.tag &&
      parsed.data
    ) {
      const key = deriveBlobEncryptionKey(blobToken);
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(parsed.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const dec = Buffer.concat([
        decipher.update(Buffer.from(parsed.data, 'base64')),
        decipher.final(),
      ]);
      return dec.toString('utf8');
    }
  } catch {
    // plain fallback
  }
  return rawText;
}

function isBlobAccessMismatchError(err: unknown): 'public' | 'private' | null {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  if (msg.includes('public store') || msg.includes('cannot use private access')) {
    return 'public';
  }
  if (msg.includes('private store') || msg.includes('cannot use public access')) {
    return 'private';
  }
  return null;
}

async function blobPutWithAutoAccess(
  pathname: string,
  body: string | Buffer,
  contentType: string,
  blobToken: string
): Promise<void> {
  try {
    await put(pathname, body, {
      access: preferredBlobAccess,
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType,
      token: blobToken,
    });
  } catch (err) {
    const fallbackAccess = isBlobAccessMismatchError(err);
    if (!fallbackAccess || fallbackAccess === preferredBlobAccess) {
      throw err;
    }
    preferredBlobAccess = fallbackAccess;
    await put(pathname, body, {
      access: preferredBlobAccess,
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType,
      token: blobToken,
    });
  }
}

async function blobGetBufferWithAutoAccess(
  pathnameOrUrl: string,
  blobToken: string
): Promise<Buffer | null> {
  try {
    const result = await get(pathnameOrUrl, {
      access: preferredBlobAccess,
      useCache: false,
      token: blobToken,
    });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const arr = await new Response(result.stream).arrayBuffer();
    return Buffer.from(arr);
  } catch (err) {
    const fallbackAccess = isBlobAccessMismatchError(err);
    if (!fallbackAccess || fallbackAccess === preferredBlobAccess) {
      throw err;
    }
    preferredBlobAccess = fallbackAccess;
    const retry = await get(pathnameOrUrl, {
      access: preferredBlobAccess,
      useCache: false,
      token: blobToken,
    });
    if (!retry || retry.statusCode !== 200 || !retry.stream) return null;
    const arr = await new Response(retry.stream).arrayBuffer();
    return Buffer.from(arr);
  }
}

async function kvCommand<T = any>(
  kvUrl: string,
  kvToken: string,
  args: (string | number)[]
): Promise<T> {
  const res = await fetch(kvUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kvToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Vercel KV HTTP ${res.status}: ${txt.slice(0, 140)}`);
  }
  const json = (await res.json()) as { result?: T; error?: string };
  if (json.error) {
    throw new Error(json.error);
  }
  return json.result as T;
}

export async function hydrateAllFromCloud(force = false): Promise<void> {
  const cfg = getCloudStorageConfig();
  const serverlessRefreshDue =
    isServerlessRuntime() && Date.now() - lastHydratedAt > 3000;

  if (hydrated && !force && !serverlessRefreshDue) return;
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    const dataDir = path.resolve(getDataDir());
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    if (!cfg.configured) {
      hydrated = true;
      lastHydratedAt = Date.now();
      return;
    }

    let pulledAny = false;
    const backfillKeys: string[] = [];

    try {
      const supabaseClient = getSupabaseAdminClient();

      if (supabaseClient) {
        // === SUPABASE PRIMARY HYDRATION ===
        const { data: rows, error: stateErr } = await supabaseClient
          .from(STATE_TABLE)
          .select('key, value_text');

        if (stateErr) {
          const msg = stateErr.message || '';
          lastSyncError =
            msg.includes('uop_app_state') || stateErr.code === 'PGRST205'
              ? 'Supabase-এ টেবিল এখনো তৈরি হয়নি! Supabase SQL Editor-এ গিয়ে supabase/schema.sql পেস্ট করে Run করুন।'
              : msg || 'Failed reading uop_app_state from Supabase';
          console.warn('[SupabaseSync] uop_app_state read warning:', lastSyncError);
        } else {
          lastSyncError = null;
          const remoteMap = new Map<string, string>();
          for (const row of rows || []) {
            if (row && typeof row.key === 'string' && typeof row.value_text === 'string') {
              remoteMap.set(row.key, row.value_text);
            }
          }

          for (const [key, valueText] of remoteMap.entries()) {
            if (!isTrackedStateKey(key)) continue;
            const dest = resolveInsideDataDir(key);
            if (!dest) continue;

            const remoteHash = sha1(valueText);
            let localHash = '';
            if (fs.existsSync(dest)) {
              try {
                localHash = sha1(fs.readFileSync(dest, 'utf8'));
              } catch {
                localHash = '';
              }
            }

            if (localHash !== remoteHash) {
              const parent = path.dirname(dest);
              if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
              const isSecret = key.startsWith('.');
              fs.writeFileSync(dest, valueText, {
                encoding: 'utf8',
                mode: isSecret ? 0o600 : 0o644,
              });
              pulledAny = true;
            }
            syncedHashes.set(key, remoteHash);
          }

          for (const key of TRACKED_STATE_FILES) {
            if (remoteMap.has(key)) continue;
            const localPath = resolveInsideDataDir(key);
            if (localPath && fs.existsSync(localPath)) {
              backfillKeys.push(key);
            }
          }
        }

        // Merge public.students table bidirectionally so student records are never lost
        try {
          const { data: studentRows, error: studentsErr } = await supabaseClient
            .from(STUDENTS_TABLE)
            .select('*')
            .eq('is_deleted', false);

          if (!studentsErr && Array.isArray(studentRows)) {
            const studentsPath = resolveInsideDataDir('students-db.json');
            let localState: { students: any[]; nextRollCounter: number } = {
              students: [],
              nextRollCounter: 0,
            };
            if (studentsPath && fs.existsSync(studentsPath)) {
              try {
                const parsed = JSON.parse(fs.readFileSync(studentsPath, 'utf8'));
                if (parsed && Array.isArray(parsed.students)) {
                  localState = {
                    students: parsed.students,
                    nextRollCounter: Number(parsed.nextRollCounter) || 0,
                  };
                }
              } catch {
                // ignore
              }
            }

            const mergedById = new Map<string, any>();
            for (const st of localState.students) {
              if (st?.id) mergedById.set(String(st.id), st);
            }

            let changedLocal = false;
            for (const row of studentRows) {
              const remoteSt = mapSupabaseRowToStudent(row);
              if (!remoteSt) continue;
              const existing = mergedById.get(remoteSt.id);
              if (!existing) {
                mergedById.set(remoteSt.id, remoteSt);
                changedLocal = true;
              } else {
                const localTs = Date.parse(existing.updatedAt || '') || 0;
                const remoteTs = Date.parse(remoteSt.updatedAt || '') || 0;
                if (remoteTs > localTs) {
                  mergedById.set(remoteSt.id, {
                    ...existing,
                    ...remoteSt,
                    passwordHash: remoteSt.passwordHash || existing.passwordHash || null,
                  });
                  changedLocal = true;
                }
              }
            }

            const mergedList = Array.from(mergedById.values());
            let maxRoll = localState.nextRollCounter || 0;
            for (const st of mergedList) {
              if (typeof st.studentId === 'string' && st.studentId.startsWith('UOP-')) {
                const num = parseInt(st.studentId.split('-')[1], 10);
                if (!isNaN(num) && num > maxRoll) maxRoll = num;
              }
            }

            if (changedLocal && studentsPath) {
              const nextState = { students: mergedList, nextRollCounter: maxRoll };
              fs.writeFileSync(studentsPath, JSON.stringify(nextState, null, 2), 'utf8');
              pulledAny = true;
            }

            const remoteById = new Map<string, any>();
            for (const r of studentRows) {
              if (r?.id) remoteById.set(String(r.id), r);
            }
            const rowsToPush = mergedList
              .filter((st) => {
                if (!st?.id) return false;
                const remote = remoteById.get(String(st.id));
                if (!remote) return true;
                const localTs = Date.parse(st.updatedAt || '') || 0;
                const remoteTs = Date.parse(remote.updated_at || '') || 0;
                return localTs > remoteTs;
              })
              .map(mapStudentToSupabaseRow)
              .filter(Boolean);
            if (rowsToPush.length > 0) {
              await supabaseClient.from(STUDENTS_TABLE).upsert(rowsToPush, { onConflict: 'id' });
            }

            await syncAllStudentsToSupabaseAuth(supabaseClient, mergedList);
          }
        } catch (studentsSyncErr: any) {
          console.warn(
            '[SupabaseSync] public.students hydration skipped:',
            studentsSyncErr?.message || studentsSyncErr
          );
        }

        // Sync admin accounts to public.admins & Supabase Auth
        try {
          const adminPath = resolveInsideDataDir('admin-auth.json');
          if (adminPath && fs.existsSync(adminPath)) {
            const adminParsed = JSON.parse(fs.readFileSync(adminPath, 'utf8'));
            await syncAdminsToSupabaseAuth(supabaseClient, adminParsed);
          }
        } catch (adminsSyncErr: any) {
          console.warn(
            '[SupabaseSync] public.admins sync skipped:',
            adminsSyncErr?.message || adminsSyncErr
          );
        }

        // Hydrate media from Supabase Storage bucket uop-media
        await ensureSupabaseMediaBucket(supabaseClient);
        if (bucketEnsured) {
          for (const folder of TRACKED_MEDIA_FOLDERS) {
            const folderDir = path.resolve(dataDir, folder);
            if (!fs.existsSync(folderDir)) fs.mkdirSync(folderDir, { recursive: true });

            const { data: remoteFiles, error: listErr } = await supabaseClient.storage
              .from(MEDIA_BUCKET)
              .list(folder, { limit: 1000 });

            const remoteNames = new Set<string>();
            if (!listErr && Array.isArray(remoteFiles)) {
              for (const entry of remoteFiles) {
                if (!entry?.name || entry.name.startsWith('.') || entry.name === '_chunks') continue;
                const rel = `${folder}/${entry.name}`;
                if (!isTrackedMediaKey(rel)) continue;
                remoteNames.add(entry.name);

                const dest = resolveInsideDataDir(rel);
                if (!dest || fs.existsSync(dest)) continue;

                const { data: blobData, error: dlErr } = await supabaseClient.storage
                  .from(MEDIA_BUCKET)
                  .download(rel);
                if (!dlErr && blobData) {
                  const buf = Buffer.from(await blobData.arrayBuffer());
                  fs.writeFileSync(dest, buf);
                  syncedHashes.set(rel, sha1(buf));
                  pulledAny = true;
                }
              }
            }

            try {
              const localEntries = fs.readdirSync(folderDir, { withFileTypes: true });
              for (const localEntry of localEntries) {
                if (!localEntry.isFile() || remoteNames.has(localEntry.name)) continue;
                const rel = `${folder}/${localEntry.name}`;
                if (isTrackedMediaKey(rel)) backfillKeys.push(rel);
              }
            } catch {
              // ignore
            }
          }
        }
      } else {
        // === VERCEL KV / BLOB FALLBACK HYDRATION ===
        const remoteMap = new Map<string, string>();
        const keys = Array.from(TRACKED_STATE_FILES);

        if (cfg.kvConfigured) {
          const kvKeys = keys.map((k) => `${KV_STATE_PREFIX}${k}`);
          const values = await kvCommand<(string | null)[]>(cfg.kvUrl, cfg.kvToken, [
            'MGET',
            ...kvKeys,
          ]);
          if (Array.isArray(values)) {
            keys.forEach((key, idx) => {
              const val = values[idx];
              if (typeof val === 'string' && val.length > 0) {
                remoteMap.set(key, val);
              }
            });
          }
        }

        if (cfg.blobConfigured) {
          const listed = await list({
            prefix: VERCEL_STATE_PREFIX,
            limit: 1000,
            token: cfg.blobToken,
          });
          for (const item of listed.blobs || []) {
            const key = item.pathname.slice(VERCEL_STATE_PREFIX.length);
            if (!isTrackedStateKey(key) || remoteMap.has(key)) continue;
            const buf = await blobGetBufferWithAutoAccess(item.pathname, cfg.blobToken);
            if (!buf) continue;
            const decrypted = decryptStateFromBlob(buf.toString('utf8'), cfg.blobToken);
            if (decrypted !== null) remoteMap.set(key, decrypted);
          }
        }

        for (const [key, remoteText] of remoteMap.entries()) {
          const dest = resolveInsideDataDir(key);
          if (!dest) continue;
          const remoteHash = sha1(remoteText);
          let localHash = '';
          if (fs.existsSync(dest)) {
            try {
              localHash = sha1(fs.readFileSync(dest, 'utf8'));
            } catch {
              localHash = '';
            }
          }
          if (localHash !== remoteHash) {
            const parent = path.dirname(dest);
            if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
            fs.writeFileSync(dest, remoteText, {
              encoding: 'utf8',
              mode: key.startsWith('.') ? 0o600 : 0o644,
            });
            pulledAny = true;
          }
          syncedHashes.set(key, remoteHash);
        }

        for (const key of TRACKED_STATE_FILES) {
          if (remoteMap.has(key)) continue;
          const localPath = resolveInsideDataDir(key);
          if (localPath && fs.existsSync(localPath)) backfillKeys.push(key);
        }

        if (cfg.blobConfigured) {
          for (const folder of TRACKED_MEDIA_FOLDERS) {
            const folderDir = path.resolve(dataDir, folder);
            if (!fs.existsSync(folderDir)) fs.mkdirSync(folderDir, { recursive: true });
            const listed = await list({
              prefix: `${VERCEL_MEDIA_PREFIX}${folder}/`,
              limit: 1000,
              token: cfg.blobToken,
            });
            const remoteNames = new Set<string>();
            for (const blob of listed.blobs || []) {
              const rel = blob.pathname.slice(VERCEL_MEDIA_PREFIX.length);
              if (!isTrackedMediaKey(rel)) continue;
              const fileName = rel.slice(`${folder}/`.length);
              if (!fileName || fileName.includes('/')) continue;
              remoteNames.add(fileName);
              const dest = resolveInsideDataDir(rel);
              if (!dest || fs.existsSync(dest)) continue;
              const buf = await blobGetBufferWithAutoAccess(blob.pathname, cfg.blobToken);
              if (buf) {
                fs.writeFileSync(dest, buf);
                syncedHashes.set(rel, sha1(buf));
                pulledAny = true;
              }
            }
          }
        }
        lastSyncError = null;
      }

      if (pulledAny) {
        resetAllDataCaches();
      }

      for (const key of backfillKeys) {
        pendingUpserts.add(key);
      }
      if (backfillKeys.length > 0) {
        scheduleFlush();
      }
    } catch (err: any) {
      lastSyncError = err?.message || 'Cloud storage hydration warning';
      console.warn('[CloudSync] Hydration warning:', lastSyncError);
    } finally {
      hydrated = true;
      lastHydratedAt = Date.now();
    }
  })();

  try {
    await hydrationPromise;
  } finally {
    hydrationPromise = null;
  }
}

async function performSingleUpsert(rel: string): Promise<void> {
  const cfg = getCloudStorageConfig();
  if (!cfg.configured) return;

  const full = resolveInsideDataDir(rel);
  if (!full || !fs.existsSync(full)) return;

  const supabaseClient = getSupabaseAdminClient();

  if (supabaseClient) {
    if (isTrackedStateKey(rel)) {
      const content = await fs.promises.readFile(full, 'utf8');
      const hash = sha1(content);
      if (syncedHashes.get(rel) === hash) return;

      const { error } = await supabaseClient
        .from(STATE_TABLE)
        .upsert(
          {
            key: rel,
            value_text: content,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        );
      if (error) {
        lastSyncError = error.message;
        throw error;
      }

      if (rel === 'students-db.json') {
        try {
          const parsed = JSON.parse(content) as { students?: any[] };
          const studentsList = Array.isArray(parsed?.students) ? parsed.students : [];
          const rows = studentsList.map(mapStudentToSupabaseRow).filter(Boolean);
          if (rows.length > 0) {
            const { error: stErr } = await supabaseClient
              .from(STUDENTS_TABLE)
              .upsert(rows, { onConflict: 'id' });
            if (stErr) {
              console.warn('[SupabaseSync] public.students upsert warning:', stErr.message);
            }
          }
          if (studentsList.length > 0) {
            await syncAllStudentsToSupabaseAuth(supabaseClient, studentsList);
          }
        } catch (parseErr: any) {
          console.warn('[SupabaseSync] students-db parse warning:', parseErr?.message || parseErr);
        }
      } else if (rel === 'admin-auth.json') {
        try {
          const parsed = JSON.parse(content);
          await syncAdminsToSupabaseAuth(supabaseClient, parsed);
        } catch (parseErr: any) {
          console.warn('[SupabaseSync] admin-auth parse warning:', parseErr?.message || parseErr);
        }
      } else if (rel === 'books-db.json') {
        try {
          const parsed = JSON.parse(content) as { books?: any[]; orders?: any[] };
          const bookRows = (Array.isArray(parsed?.books) ? parsed.books : [])
            .map(mapBookToSupabaseRow)
            .filter(Boolean);
          if (bookRows.length > 0) {
            const { error: bkErr } = await supabaseClient
              .from(BOOKS_TABLE)
              .upsert(bookRows, { onConflict: 'id' });
            if (bkErr) {
              console.warn('[SupabaseSync] public.books upsert warning:', bkErr.message);
            }
          }
          const orderRows = (Array.isArray(parsed?.orders) ? parsed.orders : [])
            .map(mapBookOrderToSupabaseRow)
            .filter(Boolean);
          if (orderRows.length > 0) {
            const { error: ordErr } = await supabaseClient
              .from(BOOK_ORDERS_TABLE)
              .upsert(orderRows, { onConflict: 'id' });
            if (ordErr) {
              console.warn('[SupabaseSync] public.book_orders upsert warning:', ordErr.message);
            }
          }
        } catch (parseErr: any) {
          console.warn('[SupabaseSync] books-db parse warning:', parseErr?.message || parseErr);
        }
      }

      syncedHashes.set(rel, hash);
      lastSyncError = null;
      return;
    }

    if (isTrackedMediaKey(rel)) {
      const stat = await fs.promises.stat(full);
      if (stat.size > MAX_MEDIA_SYNC_BYTES) return;
      const buf = await fs.promises.readFile(full);
      const hash = sha1(buf);
      if (syncedHashes.get(rel) === hash) return;

      await ensureSupabaseMediaBucket(supabaseClient);
      if (!bucketEnsured) return;

      const { error } = await supabaseClient.storage.from(MEDIA_BUCKET).upload(rel, buf, {
        contentType: guessContentType(rel),
        upsert: true,
      });
      if (error) {
        lastSyncError = error.message;
        throw error;
      }
      syncedHashes.set(rel, hash);
      lastSyncError = null;
    }
    return;
  }

  // Vercel Storage fallback
  if (isTrackedStateKey(rel)) {
    const content = await fs.promises.readFile(full, 'utf8');
    const hash = sha1(content);
    if (syncedHashes.get(rel) === hash) return;

    if (cfg.kvConfigured) {
      await kvCommand(cfg.kvUrl, cfg.kvToken, ['SET', `${KV_STATE_PREFIX}${rel}`, content]);
    }
    if (cfg.blobConfigured) {
      const encrypted = encryptStateForBlob(content, cfg.blobToken);
      await blobPutWithAutoAccess(
        `${VERCEL_STATE_PREFIX}${rel}`,
        encrypted,
        'application/json',
        cfg.blobToken
      );
    }
    syncedHashes.set(rel, hash);
    lastSyncError = null;
    return;
  }

  if (isTrackedMediaKey(rel)) {
    const stat = await fs.promises.stat(full);
    const buf = await fs.promises.readFile(full);
    const hash = sha1(buf);
    if (syncedHashes.get(rel) === hash) return;

    if (cfg.blobConfigured && stat.size <= MAX_MEDIA_SYNC_BYTES) {
      await blobPutWithAutoAccess(
        `${VERCEL_MEDIA_PREFIX}${rel}`,
        buf,
        guessContentType(rel),
        cfg.blobToken
      );
      syncedHashes.set(rel, hash);
      lastSyncError = null;
    } else if (cfg.kvConfigured && stat.size <= MAX_KV_MEDIA_SYNC_BYTES) {
      await kvCommand(cfg.kvUrl, cfg.kvToken, [
        'SET',
        `${KV_MEDIA_PREFIX}${rel}`,
        buf.toString('base64'),
      ]);
      syncedHashes.set(rel, hash);
      lastSyncError = null;
    }
  }
}

async function performSingleDelete(rel: string): Promise<void> {
  const cfg = getCloudStorageConfig();
  if (!cfg.configured) return;

  const supabaseClient = getSupabaseAdminClient();
  if (supabaseClient) {
    if (isTrackedStateKey(rel)) {
      const { error } = await supabaseClient.from(STATE_TABLE).delete().eq('key', rel);
      if (error) {
        lastSyncError = error.message;
        throw error;
      }
      syncedHashes.delete(rel);
      return;
    }

    if (isTrackedMediaKey(rel)) {
      await ensureSupabaseMediaBucket(supabaseClient);
      if (!bucketEnsured) return;
      const { error } = await supabaseClient.storage.from(MEDIA_BUCKET).remove([rel]);
      if (error) {
        lastSyncError = error.message;
        throw error;
      }
      syncedHashes.delete(rel);
    }
    return;
  }

  if (isTrackedStateKey(rel)) {
    if (cfg.kvConfigured) {
      await kvCommand(cfg.kvUrl, cfg.kvToken, ['DEL', `${KV_STATE_PREFIX}${rel}`]);
    }
    if (cfg.blobConfigured) {
      await del(`${VERCEL_STATE_PREFIX}${rel}`, { token: cfg.blobToken }).catch(() => undefined);
    }
    syncedHashes.delete(rel);
    return;
  }

  if (isTrackedMediaKey(rel)) {
    if (cfg.blobConfigured) {
      await del(`${VERCEL_MEDIA_PREFIX}${rel}`, { token: cfg.blobToken }).catch(() => undefined);
    }
    if (cfg.kvConfigured) {
      await kvCommand(cfg.kvUrl, cfg.kvToken, ['DEL', `${KV_MEDIA_PREFIX}${rel}`]).catch(
        () => undefined
      );
    }
    syncedHashes.delete(rel);
  }
}

export async function flushCloudSyncNow(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  if (!isCloudStorageConfigured()) {
    pendingUpserts.clear();
    pendingDeletes.clear();
    return;
  }

  activeFlushPromise = (async () => {
    while (pendingUpserts.size > 0 || pendingDeletes.size > 0) {
      const upserts = Array.from(pendingUpserts);
      const deletes = Array.from(pendingDeletes);
      pendingUpserts.clear();
      pendingDeletes.clear();

      for (const rel of upserts) {
        try {
          await performSingleUpsert(rel);
        } catch (err: any) {
          lastSyncError = err?.message || `Failed syncing ${rel}`;
          console.warn(`[CloudSync] Failed syncing ${rel}:`, lastSyncError);
        }
      }

      for (const rel of deletes) {
        try {
          await performSingleDelete(rel);
        } catch (err: any) {
          lastSyncError = err?.message || `Failed deleting ${rel}`;
          console.warn(`[CloudSync] Failed deleting ${rel}:`, lastSyncError);
        }
      }
    }
  })();

  try {
    await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
}

function scheduleFlush(fast = false): void {
  if (!isCloudStorageConfigured()) return;
  if (fast && flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushCloudSyncNow();
  }, fast ? 40 : 300);
}

export async function markStudentDeletedInCloud(studentInternalId: string): Promise<void> {
  const cfg = getCloudStorageConfig();
  if (!cfg.configured || !studentInternalId) return;

  const supabaseClient = getSupabaseAdminClient();
  if (supabaseClient) {
    try {
      const { data: existingRow } = await supabaseClient
        .from(STUDENTS_TABLE)
        .select('id, student_id, email, phone')
        .eq('id', studentInternalId)
        .maybeSingle();

      const updatePayload: Record<string, any> = {
        is_deleted: true,
        deleted_at: new Date().toISOString(),
      };
      if (existingRow?.student_id && !String(existingRow.student_id).includes('__DEL_')) {
        updatePayload.student_id = `${existingRow.student_id}__DEL_${Date.now()}`;
      }

      await supabaseClient
        .from(STUDENTS_TABLE)
        .update(updatePayload)
        .eq('id', studentInternalId);

      await deleteStudentFromSupabaseAuth(
        supabaseClient,
        studentInternalId,
        existingRow?.email,
        existingRow?.phone
      );
    } catch (err: any) {
      console.warn('[SupabaseSync] soft-delete warning:', err?.message || err);
    }
    return;
  }

  try {
    if (cfg.kvConfigured) {
      await kvCommand(cfg.kvUrl, cfg.kvToken, [
        'HSET',
        KV_SOFT_DELETED_STUDENTS_KEY,
        studentInternalId,
        new Date().toISOString(),
      ]);
    }
  } catch (err: any) {
    console.warn('[CloudSync] student archive marker warning:', err?.message || err);
  }
}

export function notifyDataFileChanged(relPath: string): void {
  if (!isCloudStorageConfigured()) return;
  const rel = normalizeRelPath(relPath);
  if (!isTrackedStateKey(rel) && !isTrackedMediaKey(rel)) return;
  pendingDeletes.delete(rel);
  pendingUpserts.add(rel);
  if (!isServerlessRuntime()) {
    scheduleFlush(FAST_FLUSH_FILES.has(rel));
  }
}

export function notifyDataFileDeleted(relPath: string): void {
  if (!isCloudStorageConfigured()) return;
  const rel = normalizeRelPath(relPath);
  if (!isTrackedStateKey(rel) && !isTrackedMediaKey(rel)) return;
  pendingUpserts.delete(rel);
  pendingDeletes.add(rel);
  if (!isServerlessRuntime()) {
    scheduleFlush(FAST_FLUSH_FILES.has(rel));
  }
}
