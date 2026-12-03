import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getDataDir, resetAllDataCaches } from './dataDir.ts';

const MEDIA_BUCKET = 'uop-media';
const STATE_TABLE = 'uop_app_state';
const STUDENTS_TABLE = 'students';
const MAX_MEDIA_SYNC_BYTES = 45 * 1024 * 1024; // 45 MB per file in standard Supabase Storage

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
]);

const FAST_FLUSH_FILES = new Set<string>([
  'students-db.json',
  'admin-auth.json',
  'otp-sender-config.json',
]);

const TRACKED_MEDIA_FOLDERS = ['gallery', 'materials', 'routines', 'videos'] as const;

let cachedAdminClient: SupabaseClient | null = null;
let cachedClientSig = '';
let hydrated = false;
let hydrationPromise: Promise<void> | null = null;
let bucketEnsured = false;
let lastSyncError: string | null = null;

const syncedHashes = new Map<string, string>();
const pendingUpserts = new Set<string>();
const pendingDeletes = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let activeFlushPromise: Promise<void> | null = null;

export function getSupabaseServerConfig(): {
  url: string;
  serviceRoleKey: string;
  configured: boolean;
} {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return {
    url,
    serviceRoleKey,
    configured: Boolean(url && serviceRoleKey),
  };
}

export function isSupabaseServerConfigured(): boolean {
  return getSupabaseServerConfig().configured;
}

export function getSupabaseSyncStatus(): {
  configured: boolean;
  hydrated: boolean;
  pendingCount: number;
  lastSyncError: string | null;
} {
  return {
    configured: isSupabaseServerConfigured(),
    hydrated,
    pendingCount: pendingUpserts.size + pendingDeletes.size,
    lastSyncError,
  };
}

function getAdminClient(): SupabaseClient | null {
  const { url, serviceRoleKey, configured } = getSupabaseServerConfig();
  if (!configured) return null;
  const sig = `${url}::${serviceRoleKey.length}`;
  if (!cachedAdminClient || cachedClientSig !== sig) {
    cachedAdminClient = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedClientSig = sig;
  }
  return cachedAdminClient;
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

function guessContentType(rel: string): string {
  const lower = rel.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  return 'application/octet-stream';
}

async function ensureMediaBucket(client: SupabaseClient): Promise<void> {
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

export async function hydrateAllFromSupabase(force = false): Promise<void> {
  if (hydrated && !force) return;
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    const dataDir = path.resolve(getDataDir());
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    const client = getAdminClient();
    if (!client) {
      hydrated = true;
      return;
    }

    let pulledAny = false;
    const backfillKeys: string[] = [];

    try {
      // 1. Hydrate structured JSON & secret state from uop_app_state
      const { data: rows, error: stateErr } = await client
        .from(STATE_TABLE)
        .select('key, value_text');

      if (stateErr) {
        lastSyncError = stateErr.message || 'Failed reading uop_app_state from Supabase';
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
            if (!fs.existsSync(parent)) {
              fs.mkdirSync(parent, { recursive: true });
            }
            const isSecret = key.startsWith('.');
            fs.writeFileSync(dest, valueText, {
              encoding: 'utf8',
              mode: isSecret ? 0o600 : 0o644,
            });
            pulledAny = true;
          }
          syncedHashes.set(key, remoteHash);
        }

        // Backfill any local state files that don't yet exist in Supabase
        for (const key of TRACKED_STATE_FILES) {
          if (remoteMap.has(key)) continue;
          const localPath = resolveInsideDataDir(key);
          if (localPath && fs.existsSync(localPath)) {
            backfillKeys.push(key);
          }
        }
      }

      // 1b. Merge public.students table into local students-db.json so student info is never lost
      try {
        const { data: studentRows, error: studentsErr } = await client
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
              // keep empty fallback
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

          // Backfill any local students missing from public.students
          const remoteIdSet = new Set(studentRows.map((r: any) => String(r.id || '')));
          const missingRows = mergedList
            .filter((st) => st?.id && !remoteIdSet.has(String(st.id)))
            .map(mapStudentToSupabaseRow)
            .filter(Boolean);
          if (missingRows.length > 0) {
            await client.from(STUDENTS_TABLE).upsert(missingRows, { onConflict: 'id' });
          }
        }
      } catch (studentsSyncErr: any) {
        console.warn(
          '[SupabaseSync] public.students hydration skipped:',
          studentsSyncErr?.message || studentsSyncErr
        );
      }

      // 2. Hydrate binary assets from uop-media bucket
      await ensureMediaBucket(client);
      if (bucketEnsured) {
        for (const folder of TRACKED_MEDIA_FOLDERS) {
          const folderDir = path.resolve(dataDir, folder);
          if (!fs.existsSync(folderDir)) {
            fs.mkdirSync(folderDir, { recursive: true });
          }

          const { data: remoteFiles, error: listErr } = await client.storage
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

              const { data: blobData, error: dlErr } = await client.storage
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

          // Queue local-only assets for backfill upload to Supabase Storage
          try {
            const localEntries = fs.readdirSync(folderDir, { withFileTypes: true });
            for (const localEntry of localEntries) {
              if (!localEntry.isFile()) continue;
              if (remoteNames.has(localEntry.name)) continue;
              const rel = `${folder}/${localEntry.name}`;
              if (isTrackedMediaKey(rel)) {
                backfillKeys.push(rel);
              }
            }
          } catch {
            // ignore folder scan errors
          }
        }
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
      lastSyncError = err?.message || 'Supabase hydration error';
      console.warn('[SupabaseSync] Hydration warning:', lastSyncError);
    } finally {
      hydrated = true;
    }
  })();

  try {
    await hydrationPromise;
  } finally {
    hydrationPromise = null;
  }
}

async function performSingleUpsert(client: SupabaseClient, rel: string): Promise<void> {
  const full = resolveInsideDataDir(rel);
  if (!full || !fs.existsSync(full)) return;

  if (isTrackedStateKey(rel)) {
    const content = await fs.promises.readFile(full, 'utf8');
    const hash = sha1(content);
    if (syncedHashes.get(rel) === hash) return;

    const { error } = await client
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
        const rows = Array.isArray(parsed?.students)
          ? parsed.students.map(mapStudentToSupabaseRow).filter(Boolean)
          : [];
        if (rows.length > 0) {
          const { error: stErr } = await client
            .from(STUDENTS_TABLE)
            .upsert(rows, { onConflict: 'id' });
          if (stErr) {
            console.warn('[SupabaseSync] public.students upsert warning:', stErr.message);
          }
        }
      } catch (parseErr: any) {
        console.warn('[SupabaseSync] students-db parse warning:', parseErr?.message || parseErr);
      }
    }

    syncedHashes.set(rel, hash);
    lastSyncError = null;
    return;
  }

  if (isTrackedMediaKey(rel)) {
    const stat = await fs.promises.stat(full);
    if (stat.size > MAX_MEDIA_SYNC_BYTES) {
      return;
    }
    const buf = await fs.promises.readFile(full);
    const hash = sha1(buf);
    if (syncedHashes.get(rel) === hash) return;

    await ensureMediaBucket(client);
    if (!bucketEnsured) return;

    const { error } = await client.storage.from(MEDIA_BUCKET).upload(rel, buf, {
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
}

async function performSingleDelete(client: SupabaseClient, rel: string): Promise<void> {
  if (isTrackedStateKey(rel)) {
    const { error } = await client.from(STATE_TABLE).delete().eq('key', rel);
    if (error) {
      lastSyncError = error.message;
      throw error;
    }
    syncedHashes.delete(rel);
    return;
  }

  if (isTrackedMediaKey(rel)) {
    await ensureMediaBucket(client);
    if (!bucketEnsured) return;
    const { error } = await client.storage.from(MEDIA_BUCKET).remove([rel]);
    if (error) {
      lastSyncError = error.message;
      throw error;
    }
    syncedHashes.delete(rel);
  }
}

export async function flushSupabaseSyncNow(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  const client = getAdminClient();
  if (!client) {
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
          await performSingleUpsert(client, rel);
        } catch (err: any) {
          console.warn(`[SupabaseSync] Failed syncing ${rel}:`, err?.message || err);
        }
      }

      for (const rel of deletes) {
        try {
          await performSingleDelete(client, rel);
        } catch (err: any) {
          console.warn(`[SupabaseSync] Failed deleting ${rel}:`, err?.message || err);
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
  if (!isSupabaseServerConfigured()) return;
  if (fast && flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushSupabaseSyncNow();
  }, fast ? 40 : 350);
}

export async function markStudentDeletedInSupabase(studentInternalId: string): Promise<void> {
  const client = getAdminClient();
  if (!client || !studentInternalId) return;
  try {
    await client
      .from(STUDENTS_TABLE)
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString(),
      })
      .eq('id', studentInternalId);
  } catch (err: any) {
    console.warn('[SupabaseSync] soft-delete warning:', err?.message || err);
  }
}

export function notifyDataFileChanged(relPath: string): void {
  if (!isSupabaseServerConfigured()) return;
  const rel = normalizeRelPath(relPath);
  if (!isTrackedStateKey(rel) && !isTrackedMediaKey(rel)) return;
  pendingDeletes.delete(rel);
  pendingUpserts.add(rel);
  scheduleFlush(FAST_FLUSH_FILES.has(rel));
}

export function notifyDataFileDeleted(relPath: string): void {
  if (!isSupabaseServerConfigured()) return;
  const rel = normalizeRelPath(relPath);
  if (!isTrackedStateKey(rel) && !isTrackedMediaKey(rel)) return;
  pendingUpserts.delete(rel);
  pendingDeletes.add(rel);
  scheduleFlush(FAST_FLUSH_FILES.has(rel));
}
