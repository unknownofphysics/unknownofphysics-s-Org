import path from 'node:path';

export function getDataDir(): string {
  const custom = process.env.UOP_DATA_DIR?.trim();
  if (custom) return custom;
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
  hydrateAllFromSupabase,
  flushSupabaseSyncNow,
  notifyDataFileChanged,
  notifyDataFileDeleted,
  markStudentDeletedInSupabase,
  getSupabaseSyncStatus,
  isSupabaseServerConfigured,
} from './supabaseSync.ts';
