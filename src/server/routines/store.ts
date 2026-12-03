import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getDataDir,
  notifyDataFileChanged,
  notifyDataFileDeleted,
  registerDataCacheReset,
} from '../storage/dataDir.ts';

export interface RoutineRecord {
  id: string;
  title: string;
  courseId?: string;
  courseTitle?: string;
  effectiveDate?: string;
  description?: string;
  fileUrl?: string;
  fileType: 'image' | 'pdf' | 'schedule';
  createdAt: string;
}

interface RoutinesDbState {
  routines: RoutineRecord[];
}

const DATA_DIR = getDataDir();
const ROUTINES_FILE = path.join(DATA_DIR, 'routines-db.json');
export const ROUTINES_FILES_DIR = path.join(DATA_DIR, 'routines');

let cache: RoutinesDbState | null = null;
registerDataCacheReset(() => {
  cache = null;
});

export function ensureRoutinesDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(ROUTINES_FILES_DIR)) fs.mkdirSync(ROUTINES_FILES_DIR, { recursive: true });
}

function loadState(): RoutinesDbState {
  if (cache) return cache;
  ensureRoutinesDirs();
  if (!fs.existsSync(ROUTINES_FILE)) {
    cache = { routines: [] };
    return cache;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(ROUTINES_FILE, 'utf8')) as Partial<RoutinesDbState>;
    cache = {
      routines: Array.isArray(parsed.routines) ? parsed.routines : [],
    };
    return cache;
  } catch {
    cache = { routines: [] };
    return cache;
  }
}

function saveState(state: RoutinesDbState) {
  ensureRoutinesDirs();
  cache = state;
  const tmp = `${ROUTINES_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, ROUTINES_FILE);
  notifyDataFileChanged('routines-db.json');
}

export function listRoutines(courseId?: string): RoutineRecord[] {
  const state = loadState();
  const cleanCid = String(courseId || '').trim();
  const rows = cleanCid
    ? state.routines.filter((r) => !r.courseId || r.courseId === cleanCid)
    : state.routines;
  return [...rows].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function createRoutine(input: {
  title: string;
  courseId?: string;
  courseTitle?: string;
  effectiveDate?: string;
  description?: string;
  fileUrl?: string;
  fileType: 'image' | 'pdf' | 'schedule';
}): RoutineRecord {
  const state = loadState();
  const record: RoutineRecord = {
    id: `rtn_${crypto.randomUUID()}`,
    title: input.title.trim(),
    courseId: input.courseId?.trim() || undefined,
    courseTitle: input.courseTitle?.trim() || undefined,
    effectiveDate: input.effectiveDate?.trim() || undefined,
    description: input.description?.trim() || undefined,
    fileUrl: input.fileUrl?.trim() || undefined,
    fileType: input.fileType,
    createdAt: new Date().toISOString(),
  };
  state.routines = [record, ...state.routines];
  saveState(state);
  return record;
}

export function deleteRoutine(id: string): boolean {
  const state = loadState();
  const target = state.routines.find((r) => r.id === id);
  if (!target) return false;

  state.routines = state.routines.filter((r) => r.id !== id);
  saveState(state);

  if (target.fileUrl && target.fileUrl.startsWith('/api/routines/files/')) {
    const filename = target.fileUrl.split('/').pop() || '';
    const resolved = path.resolve(ROUTINES_FILES_DIR, filename);
    if (resolved.startsWith(ROUTINES_FILES_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
        notifyDataFileDeleted(`routines/${filename}`);
      } catch {
        // ignore disk cleanup error
      }
    }
  }
  return true;
}
