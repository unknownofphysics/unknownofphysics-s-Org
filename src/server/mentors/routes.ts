import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { requireFullAdminAuth } from '../admin/authRoutes.ts';
import {
  getDataDir,
  notifyDataFileChanged,
  registerDataCacheReset,
} from '../storage/dataDir.ts';

export type MentorApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface MentorDemoClass {
  id: string;
  title: string;
  subject: string;
  videoUrl: string;
  videoSource: 'url' | 'upload';
  duration?: string;
  description?: string;
}

export interface MentorApplicationRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  affiliation: string;
  specialties: string[];
  experience: string;
  bio: string;
  imageUrl?: string;
  classes: MentorDemoClass[];
  status: MentorApplicationStatus;
  createdAt: string;
  reviewedAt?: string;
}

interface MentorApplicationsDbState {
  applications: MentorApplicationRecord[];
}

const DATA_DIR = getDataDir();
const DB_FILE = path.join(DATA_DIR, 'mentor-applications-db.json');

let memoryState: MentorApplicationsDbState | null = null;
let writeQueue: Promise<void> = Promise.resolve();
registerDataCacheReset(() => {
  memoryState = null;
});

function loadState(): MentorApplicationsDbState {
  if (memoryState) return memoryState;
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<MentorApplicationsDbState>;
      memoryState = {
        applications: Array.isArray(parsed.applications) ? parsed.applications : [],
      };
      return memoryState;
    }
  } catch {
    // fallback to clean state
  }
  memoryState = { applications: [] };
  return memoryState;
}

function saveState(state: MentorApplicationsDbState): void {
  memoryState = state;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  notifyDataFileChanged('mentor-applications-db.json');
}

function withMentorAppsLock<T>(
  fn: (state: MentorApplicationsDbState) => Promise<T> | T
): Promise<T> {
  const next = writeQueue.then(async () => {
    const current = loadState();
    const cloned: MentorApplicationsDbState = {
      applications: [...current.applications],
    };
    const result = await fn(cloned);
    saveState(cloned);
    return result;
  });
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeText(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

export function createMentorsRouter() {
  const router = express.Router();

  // Submit new mentor application
  router.post('/apply', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const name = sanitizeText(body.name, 120);
      const email = sanitizeText(body.email, 160).toLowerCase();
      const phone = sanitizeText(body.phone, 40);
      const role = sanitizeText(body.role, 120) || 'Science Mentor';
      const affiliation = sanitizeText(body.affiliation, 160) || 'Academic Instructor';
      const experience = sanitizeText(body.experience, 120);
      const bio = sanitizeText(body.bio, 1500);
      const imageUrlRaw = sanitizeText(body.imageUrl, 500000);

      let specialties: string[] = [];
      if (Array.isArray(body.specialties)) {
        specialties = body.specialties
          .map((s: unknown) => sanitizeText(s, 60))
          .filter(Boolean)
          .slice(0, 12);
      } else if (typeof body.specialties === 'string') {
        specialties = body.specialties
          .split(',')
          .map((s: string) => sanitizeText(s, 60))
          .filter(Boolean)
          .slice(0, 12);
      }

      if (!name || name.length < 2) {
        return res.status(400).json({ error: 'অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন।' });
      }
      if (!email || !EMAIL_RE.test(email)) {
        return res.status(400).json({ error: 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা দিন।' });
      }
      if (!phone || phone.length < 6) {
        return res.status(400).json({ error: 'অনুগ্রহ করে একটি সচল মোবাইল নম্বর দিন।' });
      }
      if (!bio || bio.length < 15) {
        return res.status(400).json({
          error: 'অনুগ্রহ করে আপনার শিক্ষকতার অভিজ্ঞতা ও পরিচিতি সংক্ষেপে লিখুন (কমপক্ষে ১৫ অক্ষর)।',
        });
      }

      let safeImageUrl: string | undefined;
      if (imageUrlRaw) {
        const lower = imageUrlRaw.toLowerCase();
        if (
          lower.startsWith('https://') ||
          lower.startsWith('http://') ||
          lower.startsWith('data:image/')
        ) {
          safeImageUrl = imageUrlRaw;
        }
      }

      const rawClasses = Array.isArray(body.classes) ? body.classes.slice(0, 20) : [];
      const sanitizedClasses: MentorDemoClass[] = [];
      for (let i = 0; i < rawClasses.length; i++) {
        const item = rawClasses[i];
        if (!item || typeof item !== 'object') continue;
        const cTitle = sanitizeText((item as any).title, 160);
        const cSubject = sanitizeText((item as any).subject, 100);
        const cVideoUrl = sanitizeText((item as any).videoUrl, 1000);
        const cDuration = sanitizeText((item as any).duration, 40);
        const cDesc = sanitizeText((item as any).description, 500);
        const cSource = (item as any).videoSource === 'upload' ? 'upload' : 'url';

        if (!cTitle && !cVideoUrl && !cSubject && !cDesc) {
          continue;
        }
        if (!cTitle || cTitle.length < 2) {
          return res.status(400).json({
            error: `ক্লাস #${i + 1}-এর শিরোনাম (Title) লিখুন অথবা খালি রোটি মুছে ফেলুন।`,
          });
        }
        const isAllowedVideoUrl =
          cVideoUrl.startsWith('https://') ||
          cVideoUrl.startsWith('http://') ||
          /^\/api\/courses\/videos\/vid_[a-zA-Z0-9-]+\.[a-z0-9]+$/.test(cVideoUrl);

        if (!cVideoUrl || !isAllowedVideoUrl) {
          return res.status(400).json({
            error: `ক্লাস "${cTitle}"-এর জন্য সঠিক ভিডিও লিংক দিন অথবা ভিডিও আপলোড করুন।`,
          });
        }

        sanitizedClasses.push({
          id: sanitizeText((item as any).id, 80) || `mcls_${crypto.randomBytes(4).toString('hex')}`,
          title: cTitle,
          subject: cSubject || 'General Science',
          videoUrl: cVideoUrl,
          videoSource: cSource,
          duration: cDuration || undefined,
          description: cDesc || undefined,
        });
      }

      const application: MentorApplicationRecord = {
        id: `mapp_${crypto.randomBytes(6).toString('hex')}`,
        name,
        email,
        phone,
        role,
        affiliation,
        specialties,
        experience,
        bio,
        imageUrl: safeImageUrl,
        classes: sanitizedClasses,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      };

      await withMentorAppsLock((state) => {
        state.applications.unshift(application);
      });

      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(201).json({
        applied: true,
        application,
      });
    } catch (err) {
      console.error('[Mentor Apply Error]', err);
      return res.status(500).json({
        error: 'আবেদন জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      });
    }
  });

  // List all mentor applications (Admin)
  router.get('/applications', requireFullAdminAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const state = loadState();
    const sorted = [...state.applications].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return res.json({ applications: sorted });
  });

  // Approve or Reject a mentor application (Admin)
  router.patch('/applications/:id', requireFullAdminAuth, async (req: Request, res: Response) => {
    const { id } = req.params;
    const rawStatus = String(req.body?.status || '').toUpperCase();
    if (rawStatus !== 'APPROVED' && rawStatus !== 'REJECTED' && rawStatus !== 'PENDING') {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const updated = await withMentorAppsLock((state) => {
      const target = state.applications.find((a) => a.id === id);
      if (!target) return null;
      target.status = rawStatus as MentorApplicationStatus;
      target.reviewedAt = new Date().toISOString();
      return target;
    });

    if (!updated) {
      return res.status(404).json({ error: 'Mentor application not found' });
    }

    return res.json({ updated: true, application: updated });
  });

  // Delete a mentor application (Admin)
  router.delete('/applications/:id', requireFullAdminAuth, async (req: Request, res: Response) => {
    const { id } = req.params;
    const deleted = await withMentorAppsLock((state) => {
      const prevLen = state.applications.length;
      state.applications = state.applications.filter((a) => a.id !== id);
      return state.applications.length < prevLen;
    });

    if (!deleted) {
      return res.status(404).json({ error: 'Mentor application not found' });
    }

    return res.json({ deleted: true });
  });

  return router;
}
