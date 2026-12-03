import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getDataDir,
  notifyDataFileChanged,
  registerDataCacheReset,
} from '../storage/dataDir.ts';

export type NotificationType = 'NEW_CLASS' | 'LIVE_EXAM' | 'ROUTINE' | 'ANNOUNCEMENT';

export interface NotificationRecord {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  courseId?: string;
  courseTitle?: string;
  targetUserId?: string;
  link?: string;
  dedupeKey?: string;
  createdAt: string;
}

interface NotificationsDbState {
  notifications: NotificationRecord[];
  readByUser: Record<string, string[]>; // userId -> notificationIds[]
}

const DATA_DIR = getDataDir();
const NOTIFICATIONS_FILE = path.join(DATA_DIR, 'notifications-db.json');
const MAX_NOTIFICATIONS = 250;

let memoryCache: NotificationsDbState | null = null;
registerDataCacheReset(() => {
  memoryCache = null;
});

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadState(): NotificationsDbState {
  if (memoryCache) return memoryCache;
  ensureDir();
  if (!fs.existsSync(NOTIFICATIONS_FILE)) {
    memoryCache = { notifications: [], readByUser: {} };
    return memoryCache;
  }
  try {
    const raw = fs.readFileSync(NOTIFICATIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<NotificationsDbState>;
    memoryCache = {
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      readByUser: parsed.readByUser && typeof parsed.readByUser === 'object' ? parsed.readByUser : {},
    };
    return memoryCache;
  } catch {
    memoryCache = { notifications: [], readByUser: {} };
    return memoryCache;
  }
}

function persistState(state: NotificationsDbState) {
  ensureDir();
  memoryCache = state;
  const tmp = `${NOTIFICATIONS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, NOTIFICATIONS_FILE);
  notifyDataFileChanged('notifications-db.json');
}

export function broadcastNotification(input: {
  type: NotificationType;
  title: string;
  message: string;
  courseId?: string;
  courseTitle?: string;
  targetUserId?: string;
  link?: string;
  dedupeKey?: string;
  permanentDedupe?: boolean;
}): NotificationRecord {
  const state = loadState();
  const now = Date.now();

  if (input.dedupeKey) {
    const recentDup = state.notifications.find((n) => {
      if (n.dedupeKey !== input.dedupeKey) return false;
      if (input.permanentDedupe) return true;
      return now - new Date(n.createdAt).getTime() < 5 * 60_000;
    });
    if (recentDup) {
      return recentDup;
    }
  }

  const record: NotificationRecord = {
    id: `ntf_${crypto.randomUUID()}`,
    type: input.type,
    title: input.title.trim(),
    message: input.message.trim(),
    courseId: input.courseId,
    courseTitle: input.courseTitle,
    targetUserId: input.targetUserId,
    link: input.link,
    dedupeKey: input.dedupeKey,
    createdAt: new Date(now).toISOString(),
  };

  state.notifications = [record, ...state.notifications].slice(0, MAX_NOTIFICATIONS);
  persistState(state);
  return record;
}

export function listNotificationsForUser(userId?: string): {
  notifications: Array<NotificationRecord & { read: boolean }>;
  unreadCount: number;
} {
  const state = loadState();
  const cleanUid = String(userId || '').trim();
  const readSet = new Set<string>(
    cleanUid && Array.isArray(state.readByUser[cleanUid]) ? state.readByUser[cleanUid] : []
  );

  const visible = state.notifications.filter(
    (n) => !n.targetUserId || (cleanUid && n.targetUserId === cleanUid)
  );

  let unreadCount = 0;
  const notifications = visible.map((n) => {
    const read = cleanUid ? readSet.has(n.id) : false;
    if (!read) unreadCount++;
    return { ...n, read };
  });

  return { notifications, unreadCount };
}

export function markNotificationsRead(
  userId: string,
  options: { ids?: string[]; all?: boolean }
): number {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) return 0;

  const state = loadState();
  const existing = new Set<string>(state.readByUser[cleanUid] || []);
  const visibleNotifications = state.notifications.filter(
    (n) => !n.targetUserId || n.targetUserId === cleanUid
  );
  const validIds = new Set(visibleNotifications.map((n) => n.id));

  if (options.all) {
    for (const id of validIds) existing.add(id);
  } else if (Array.isArray(options.ids)) {
    for (const id of options.ids) {
      if (typeof id === 'string' && validIds.has(id)) {
        existing.add(id);
      }
    }
  }

  // Keep only IDs still present in notification buffer
  const allExistingIds = new Set(state.notifications.map((n) => n.id));
  const pruned = Array.from(existing).filter((id) => allExistingIds.has(id));
  state.readByUser[cleanUid] = pruned;
  persistState(state);

  return Math.max(0, visibleNotifications.length - visibleNotifications.filter((n) => existing.has(n.id)).length);
}
