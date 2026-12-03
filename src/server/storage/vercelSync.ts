import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { del, get, list, put } from '@vercel/blob';
import { getDataDir, resetAllDataCaches } from './dataDir.ts';

const STATE_PREFIX = 'uop-state/';
const MEDIA_PREFIX = 'uop-media/';
const KV_STATE_PREFIX = 'uop:state:';
const KV_MEDIA_PREFIX = 'uop:media:';
const KV_SOFT_DELETED_STUDENTS_KEY = 'uop:students:deleted';

const MAX_BLOB_MEDIA_SYNC_BYTES = 45 * 1024 * 1024;
const MAX_KV_MEDIA_SYNC_BYTES = 750 * 1024; // Keep Redis values compact when Blob is absent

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

let hydrated = false;
let lastHydratedAt = 0;
let hydrationPromise: Promise<void> | null = null;
let lastSyncError: string | null = null;
let preferredBlobAccess: 'private' | 'public' = 'private';

const syncedHashes = new Map<string, string>();
const pendingUpserts = new Set<string>();
const pendingDeletes = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let activeFlushPromise: Promise<void> | null = null;

export function isServerlessRuntime(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

export function getVercelStorageConfig(): {
  blobToken: string;
  kvUrl: string;
  kvToken: string;
  blobConfigured: boolean;
  kvConfigured: boolean;
  configured: boolean;
  provider: 'VERCEL_KV_AND_BLOB' | 'VERCEL_BLOB' | 'VERCEL_KV' | 'LOCAL';
  providerLabel: string;
} {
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
  const configured = blobConfigured || kvConfigured;

  let provider: 'VERCEL_KV_AND_BLOB' | 'VERCEL_BLOB' | 'VERCEL_KV' | 'LOCAL' = 'LOCAL';
  let providerLabel = 'Local Disk Storage';
  if (kvConfigured && blobConfigured) {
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
  return getVercelStorageConfig().configured;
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
  blobConfigured: boolean;
  kvConfigured: boolean;
  runtime: 'vercel' | 'node';
} {
  const cfg = getVercelStorageConfig();
  return {
    configured: cfg.configured,
    hydrated,
    pendingCount: pendingUpserts.size + pendingDeletes.size,
    lastSyncError,
    provider: cfg.provider,
    providerLabel: cfg.providerLabel,
    blobConfigured: cfg.blobConfigured,
    kvConfigured: cfg.kvConfigured,
    runtime: isServerlessRuntime() ? 'vercel' : 'node',
  };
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

// AES-256-GCM state encryption at rest for Vercel Blob so secrets & student PII
// remain encrypted ciphertext even if a store uses public access mode.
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
    // Fallback for plain unencrypted JSON if manually seeded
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

function mergeStudentDatabases(
  localRaw: string | null,
  remoteRaw: string | null
): { mergedJson: string; changedLocal: boolean; changedRemote: boolean } {
  let localObj: { students: any[]; nextRollCounter: number } = {
    students: [],
    nextRollCounter: 0,
  };
  let remoteObj: { students: any[]; nextRollCounter: number } = {
    students: [],
    nextRollCounter: 0,
  };

  try {
    if (localRaw) {
      const parsed = JSON.parse(localRaw);
      if (parsed && Array.isArray(parsed.students)) {
        localObj = {
          students: parsed.students,
          nextRollCounter: Number(parsed.nextRollCounter) || 0,
        };
      }
    }
  } catch {
    // ignore
  }

  try {
    if (remoteRaw) {
      const parsed = JSON.parse(remoteRaw);
      if (parsed && Array.isArray(parsed.students)) {
        remoteObj = {
          students: parsed.students,
          nextRollCounter: Number(parsed.nextRollCounter) || 0,
        };
      }
    }
  } catch {
    // ignore
  }

  if (!remoteRaw && localObj.students.length === 0) {
    return {
      mergedJson: localRaw || JSON.stringify(localObj, null, 2),
      changedLocal: false,
      changedRemote: false,
    };
  }
  if (remoteRaw && localObj.students.length === 0) {
    return {
      mergedJson: remoteRaw,
      changedLocal: localRaw !== remoteRaw,
      changedRemote: false,
    };
  }
  if (!remoteRaw && localObj.students.length > 0) {
    return {
      mergedJson: localRaw!,
      changedLocal: false,
      changedRemote: true,
    };
  }

  const map = new Map<string, any>();
  for (const st of remoteObj.students) {
    if (st?.id) map.set(String(st.id), st);
  }
  let changedRemote = false;
  for (const st of localObj.students) {
    if (!st?.id) continue;
    const id = String(st.id);
    const existing = map.get(id);
    if (!existing) {
      map.set(id, st);
      changedRemote = true;
    } else {
      const localTs = Date.parse(st.updatedAt || '') || 0;
      const remoteTs = Date.parse(existing.updatedAt || '') || 0;
      if (localTs > remoteTs) {
        map.set(id, st);
        changedRemote = true;
      }
    }
  }

  const mergedStudents = Array.from(map.values());
  let maxRoll = Math.max(localObj.nextRollCounter || 0, remoteObj.nextRollCounter || 0);
  for (const st of mergedStudents) {
    if (typeof st.studentId === 'string' && st.studentId.startsWith('UOP-')) {
      const num = parseInt(st.studentId.split('-')[1], 10);
      if (!isNaN(num) && num > maxRoll) maxRoll = num;
    }
  }

  const mergedJson = JSON.stringify(
    { students: mergedStudents, nextRollCounter: maxRoll },
    null,
    2
  );
  return {
    mergedJson,
    changedLocal: sha1(localRaw || '') !== sha1(mergedJson),
    changedRemote: changedRemote || sha1(remoteRaw || '') !== sha1(mergedJson),
  };
}

export async function hydrateAllFromCloud(force = false): Promise<void> {
  const cfg = getVercelStorageConfig();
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
      const remoteMap = new Map<string, string>();
      const keys = Array.from(TRACKED_STATE_FILES);

      // 1a. Hydrate state from Vercel KV (Redis) if configured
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

      // 1b. Hydrate state from Vercel Blob (fallback or Blob-only mode)
      if (cfg.blobConfigured) {
        const listed = await list({
          prefix: STATE_PREFIX,
          limit: 1000,
          token: cfg.blobToken,
        });
        const blobUrlByKey = new Map<string, string>();
        for (const item of listed.blobs || []) {
          if (item.pathname.startsWith(STATE_PREFIX)) {
            const key = item.pathname.slice(STATE_PREFIX.length);
            if (isTrackedStateKey(key)) {
              blobUrlByKey.set(key, item.pathname);
            }
          }
        }

        // Only download blobs for keys not already fetched cleanly from KV (or when Blob-only)
        const keysToFetchFromBlob = Array.from(blobUrlByKey.entries()).filter(
          ([key]) => !remoteMap.has(key)
        );
        await Promise.all(
          keysToFetchFromBlob.map(async ([key, pathname]) => {
            try {
              const buf = await blobGetBufferWithAutoAccess(pathname, cfg.blobToken);
              if (!buf) return;
              const decrypted = decryptStateFromBlob(buf.toString('utf8'), cfg.blobToken);
              if (decrypted !== null) {
                remoteMap.set(key, decrypted);
              }
            } catch (err: any) {
              console.warn(`[VercelSync] Blob read failed for ${key}:`, err?.message || err);
            }
          })
        );
      }

      // Apply pulled remote state atomically to local dataDir
      for (const [key, remoteText] of remoteMap.entries()) {
        if (!isTrackedStateKey(key)) continue;
        const dest = resolveInsideDataDir(key);
        if (!dest) continue;

        let localText: string | null = null;
        if (fs.existsSync(dest)) {
          try {
            localText = fs.readFileSync(dest, 'utf8');
          } catch {
            localText = null;
          }
        }

        if (key === 'students-db.json' && localText) {
          const merged = mergeStudentDatabases(localText, remoteText);
          if (merged.changedLocal) {
            const parent = path.dirname(dest);
            if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
            fs.writeFileSync(dest, merged.mergedJson, { encoding: 'utf8', mode: 0o644 });
            pulledAny = true;
          }
          if (merged.changedRemote) {
            backfillKeys.push(key);
          } else {
            syncedHashes.set(key, sha1(merged.mergedJson));
          }
          continue;
        }

        const remoteHash = sha1(remoteText);
        const localHash = localText !== null ? sha1(localText) : '';
        if (localHash !== remoteHash) {
          const parent = path.dirname(dest);
          if (!fs.existsSync(parent)) {
            fs.mkdirSync(parent, { recursive: true });
          }
          const isSecret = key.startsWith('.');
          fs.writeFileSync(dest, remoteText, {
            encoding: 'utf8',
            mode: isSecret ? 0o600 : 0o644,
          });
          pulledAny = true;
        }
        syncedHashes.set(key, remoteHash);
      }

      // Queue any local state files that don't exist yet in Vercel storage
      for (const key of TRACKED_STATE_FILES) {
        if (remoteMap.has(key)) continue;
        const localPath = resolveInsideDataDir(key);
        if (localPath && fs.existsSync(localPath)) {
          backfillKeys.push(key);
        }
      }

      // 2. Hydrate media assets (from Vercel Blob or KV fallback)
      if (cfg.blobConfigured) {
        for (const folder of TRACKED_MEDIA_FOLDERS) {
          const folderDir = path.resolve(dataDir, folder);
          if (!fs.existsSync(folderDir)) {
            fs.mkdirSync(folderDir, { recursive: true });
          }

          const listed = await list({
            prefix: `${MEDIA_PREFIX}${folder}/`,
            limit: 1000,
            token: cfg.blobToken,
          });

          const remoteNames = new Set<string>();
          for (const blob of listed.blobs || []) {
            const rel = blob.pathname.slice(MEDIA_PREFIX.length);
            if (!isTrackedMediaKey(rel)) continue;
            const fileName = rel.slice(`${folder}/`.length);
            if (!fileName || fileName.includes('/')) continue;
            remoteNames.add(fileName);

            const dest = resolveInsideDataDir(rel);
            if (!dest || fs.existsSync(dest)) continue;

            try {
              const buf = await blobGetBufferWithAutoAccess(blob.pathname, cfg.blobToken);
              if (buf) {
                fs.writeFileSync(dest, buf);
                syncedHashes.set(rel, sha1(buf));
                pulledAny = true;
              }
            } catch {
              // skip individual media error
            }
          }

          try {
            const localEntries = fs.readdirSync(folderDir, { withFileTypes: true });
            for (const entry of localEntries) {
              if (!entry.isFile() || remoteNames.has(entry.name)) continue;
              const rel = `${folder}/${entry.name}`;
              if (isTrackedMediaKey(rel)) backfillKeys.push(rel);
            }
          } catch {
            // ignore
          }
        }
      } else if (cfg.kvConfigured) {
        // Scan KV media index if using KV-only mode
        const kvMediaKeys = (await kvCommand<string[]>(cfg.kvUrl, cfg.kvToken, [
          'KEYS',
          `${KV_MEDIA_PREFIX}*`,
        ]).catch(() => [])) || [];
        for (const fullKvKey of kvMediaKeys) {
          const rel = fullKvKey.slice(KV_MEDIA_PREFIX.length);
          if (!isTrackedMediaKey(rel)) continue;
          const dest = resolveInsideDataDir(rel);
          if (!dest || fs.existsSync(dest)) continue;
          const b64 = await kvCommand<string | null>(cfg.kvUrl, cfg.kvToken, [
            'GET',
            fullKvKey,
          ]).catch(() => null);
          if (b64) {
            const parent = path.dirname(dest);
            if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
            const buf = Buffer.from(b64, 'base64');
            fs.writeFileSync(dest, buf);
            syncedHashes.set(rel, sha1(buf));
            pulledAny = true;
          }
        }
      }

      if (pulledAny) {
        resetAllDataCaches();
      }

      lastSyncError = null;
      for (const key of backfillKeys) {
        pendingUpserts.add(key);
      }
      if (backfillKeys.length > 0) {
        scheduleFlush();
      }
    } catch (err: any) {
      lastSyncError = err?.message || 'Vercel storage sync warning';
      console.warn('[VercelSync] Hydration warning:', lastSyncError);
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
  const cfg = getVercelStorageConfig();
  if (!cfg.configured) return;

  const full = resolveInsideDataDir(rel);
  if (!full || !fs.existsSync(full)) return;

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
        `${STATE_PREFIX}${rel}`,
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

    if (cfg.blobConfigured && stat.size <= MAX_BLOB_MEDIA_SYNC_BYTES) {
      await blobPutWithAutoAccess(
        `${MEDIA_PREFIX}${rel}`,
        buf,
        guessContentType(rel),
        cfg.blobToken
      );
      syncedHashes.set(rel, hash);
      lastSyncError = null;
      return;
    }

    if (cfg.kvConfigured && stat.size <= MAX_KV_MEDIA_SYNC_BYTES) {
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
  const cfg = getVercelStorageConfig();
  if (!cfg.configured) return;

  if (isTrackedStateKey(rel)) {
    if (cfg.kvConfigured) {
      await kvCommand(cfg.kvUrl, cfg.kvToken, ['DEL', `${KV_STATE_PREFIX}${rel}`]);
    }
    if (cfg.blobConfigured) {
      await del(`${STATE_PREFIX}${rel}`, { token: cfg.blobToken }).catch(() => undefined);
    }
    syncedHashes.delete(rel);
    return;
  }

  if (isTrackedMediaKey(rel)) {
    if (cfg.blobConfigured) {
      await del(`${MEDIA_PREFIX}${rel}`, { token: cfg.blobToken }).catch(() => undefined);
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

  const cfg = getVercelStorageConfig();
  if (!cfg.configured) {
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

      await Promise.all([
        ...upserts.map(async (rel) => {
          try {
            await performSingleUpsert(rel);
          } catch (err: any) {
            lastSyncError = err?.message || `Failed syncing ${rel}`;
            console.warn(`[VercelSync] Failed syncing ${rel}:`, lastSyncError);
          }
        }),
        ...deletes.map(async (rel) => {
          try {
            await performSingleDelete(rel);
          } catch (err: any) {
            lastSyncError = err?.message || `Failed deleting ${rel}`;
            console.warn(`[VercelSync] Failed deleting ${rel}:`, lastSyncError);
          }
        }),
      ]);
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
  const cfg = getVercelStorageConfig();
  if (!cfg.configured || !studentInternalId) return;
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
    console.warn('[VercelSync] student archive marker warning:', err?.message || err);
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
