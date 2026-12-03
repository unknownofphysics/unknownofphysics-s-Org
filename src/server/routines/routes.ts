import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { requireFullAdminAuth } from '../admin/authRoutes.ts';
import { broadcastNotification } from '../notifications/store.ts';
import { notifyDataFileChanged } from '../storage/dataDir.ts';
import {
  ROUTINES_FILES_DIR,
  createRoutine,
  deleteRoutine,
  ensureRoutinesDirs,
  listRoutines,
} from './store.ts';

const SAFE_ROUTINE_FILE_RE = /^rtn_[a-zA-Z0-9-]+\.(pdf|png|jpg|jpeg|webp)$/;

const EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function detectRoutineExt(filename: string, mime: string, buf: Buffer): string | null {
  const lowerName = filename.toLowerCase();
  const lowerMime = mime.toLowerCase();

  if (lowerName.endsWith('.pdf') || lowerMime.includes('pdf') || buf.subarray(0, 4).toString('utf8') === '%PDF') {
    return '.pdf';
  }
  if (lowerName.endsWith('.png') || lowerMime.includes('png')) return '.png';
  if (lowerName.endsWith('.webp') || lowerMime.includes('webp')) return '.webp';
  if (
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerMime.includes('jpeg') ||
    lowerMime.includes('jpg')
  ) {
    return '.jpg';
  }
  return null;
}

export function createRoutinesRouter() {
  const router = express.Router();

  // List published routines
  router.get('/', (req: Request, res: Response) => {
    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId : undefined;
    return res.json({ routines: listRoutines(courseId) });
  });

  // Upload Routine Image or PDF (Admin only)
  router.post(
    '/upload',
    requireFullAdminAuth,
    express.raw({ type: '*/*', limit: '25mb' }),
    (req: Request, res: Response) => {
      try {
        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          return res.status(400).json({ error: 'কোনো রুটিন ফাইল পাওয়া যায়নি।' });
        }

        const rawName = String(req.headers['x-file-name'] || 'routine.png');
        const rawMime = String(req.headers['content-type'] || '');
        const ext = detectRoutineExt(rawName, rawMime, buffer);
        if (!ext) {
          return res.status(400).json({
            error: 'শুধুমাত্র PNG, JPG, WebP ছবি অথবা PDF (.pdf) রুটিন আপলোড করা যাবে।',
          });
        }

        ensureRoutinesDirs();
        const safeName = `rtn_${crypto.randomUUID()}${ext}`;
        const target = path.resolve(ROUTINES_FILES_DIR, safeName);
        if (!target.startsWith(ROUTINES_FILES_DIR + path.sep)) {
          return res.status(400).json({ error: 'Invalid routine file path' });
        }

        fs.writeFileSync(target, buffer);
        notifyDataFileChanged(`routines/${safeName}`);
        return res.json({
          uploaded: true,
          filename: safeName,
          fileUrl: `/api/routines/files/${safeName}`,
          fileType: ext === '.pdf' ? 'pdf' : 'image',
          mimeType: EXT_TO_MIME[ext] || 'application/octet-stream',
        });
      } catch (err) {
        console.error('[Routine Upload Error]', err);
        return res.status(500).json({ error: 'রুটিন ফাইল আপলোড করতে সমস্যা হয়েছে।' });
      }
    }
  );

  // Publish Routine + automatically notify all students
  router.post('/', requireFullAdminAuth, (req: Request, res: Response) => {
    const title = String(req.body?.title || '').trim();
    const courseId = req.body?.courseId ? String(req.body.courseId).trim() : undefined;
    const courseTitle = req.body?.courseTitle ? String(req.body.courseTitle).trim() : undefined;
    const effectiveDate = req.body?.effectiveDate ? String(req.body.effectiveDate).trim() : undefined;
    const description = req.body?.description ? String(req.body.description).trim() : undefined;
    const fileUrl = req.body?.fileUrl ? String(req.body.fileUrl).trim() : undefined;
    const rawType = req.body?.fileType;
    const fileType = rawType === 'pdf' || rawType === 'image' ? rawType : 'schedule';

    if (!title) {
      return res.status(400).json({ error: 'রুটিনের শিরোনাম (Title) লিখুন।' });
    }

    const routine = createRoutine({
      title,
      courseId,
      courseTitle,
      effectiveDate,
      description,
      fileUrl,
      fileType,
    });

    broadcastNotification({
      type: 'ROUTINE',
      title: `নতুন রুটিন: ${routine.title}`,
      message: routine.courseTitle
        ? `${routine.courseTitle} — নতুন ক্লাস ও পরীক্ষার রুটিন প্রকাশিত হয়েছে।`
        : 'নতুন ক্লাস ও পরীক্ষার রুটিন আপলোড করা হয়েছে।',
      courseId: routine.courseId,
      courseTitle: routine.courseTitle,
      link: '/routine',
      dedupeKey: `routine:${routine.id}`,
    });

    return res.json({ created: true, routine });
  });

  // Delete Routine
  router.delete('/:id', requireFullAdminAuth, (req: Request, res: Response) => {
    const ok = deleteRoutine(req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'Routine not found' });
    }
    return res.json({ deleted: true });
  });

  // Serve stored routine files cleanly
  router.get('/files/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_ROUTINE_FILE_RE.test(filename)) {
      return res.status(400).json({ error: 'Invalid routine filename' });
    }
    const resolved = path.resolve(ROUTINES_FILES_DIR, filename);
    if (!resolved.startsWith(ROUTINES_FILES_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Routine file not found' });
    }
    const ext = path.extname(filename).toLowerCase();
    res.setHeader('Content-Type', EXT_TO_MIME[ext] || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const stream = fs.createReadStream(resolved);
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });

  return router;
}
