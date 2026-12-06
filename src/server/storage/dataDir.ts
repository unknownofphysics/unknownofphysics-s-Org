import path from 'node:path';

export function getDataDir(): string {
  const custom = process.env.UOP_DATA_DIR?.trim();
  if (custom) return custom;
  if (process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)) {
    return path.join('/tmp', 'uop-data');
  }
  return path.resolve(process.cwd(), '.data');
}

const cacheResetCallbacks = new Set<() => void>();

export function registerDataCacheReset(fn: () => void): void {
  cacheResetCallbacks.add(fn);
}

export function resetAllDataCaches(): void {
  for (const fn of cacheResetCallbacks) {
    try {
      fn();
    } catch {
      // ignore reset errors
    }
  }
}

export {
  hydrateAllFromCloud,
  flushCloudSyncNow,
  hasPendingCloudSync,
  notifyDataFileChanged,
  notifyDataFileDeleted,
  markStudentDeletedInCloud,
  syncStudentToSupabaseAuth,
  syncAdminAuthConfigToSupabase,
  getCloudSyncStatus,
  isCloudStorageConfigured,
  isServerlessRuntime,
} from './cloudSync.ts';
