import express, { type Request, type Response } from 'express';
import { requireFullAdminAuth } from '../admin/authRoutes.ts';
import { syncActiveLiveExamNotifications } from '../exams/routes.ts';
import {
  broadcastNotification,
  listNotificationsForUser,
  markNotificationsRead,
} from './store.ts';

export function createNotificationsRouter() {
  const router = express.Router();

  // List notifications + unread count for student
  router.get('/', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      syncActiveLiveExamNotifications();
    } catch {
      // ignore non-critical sync error
    }
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const data = listNotificationsForUser(userId || undefined);
    return res.json(data);
  });

  // Mark notification(s) or all as read (supports /read and /mark-read)
  const handleMarkRead = (req: Request, res: Response) => {
    const userId = String(req.body?.userId || '').trim();
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    const rawIds = Array.isArray(req.body?.ids)
      ? req.body.ids
      : Array.isArray(req.body?.notificationIds)
      ? req.body.notificationIds
      : undefined;
    const all = Boolean(req.body?.all ?? req.body?.markAll);
    const unreadCount = markNotificationsRead(userId, { ids: rawIds, all });
    return res.json({ updated: true, unreadCount });
  };

  router.post('/read', handleMarkRead);
  router.post('/mark-read', handleMarkRead);

  // Admin manual announcement broadcast
  router.post('/broadcast', requireFullAdminAuth, (req: Request, res: Response) => {
    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    const link = req.body?.link ? String(req.body.link).trim() : '/courses';
    if (!title || !message) {
      return res.status(400).json({ error: 'Title and message are required' });
    }
    const record = broadcastNotification({
      type: 'ANNOUNCEMENT',
      title,
      message,
      link,
    });
    return res.json({ created: true, notification: record });
  });

  return router;
}
