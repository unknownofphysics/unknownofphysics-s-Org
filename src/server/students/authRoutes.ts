import express, { type Request, type Response } from 'express';
import { requireFullAdminAuth } from '../admin/authRoutes.ts';
import {
  completeStudentCredentialSetup,
  completeStudentPasswordReset,
  createStudentOtpChallenge,
  deleteStudentAccountById,
  findStudentById,
  listAllPublicStudents,
  loginStudentWithPassword,
  revokeStudentSessionToken,
  signStudentSessionToken,
  syncLegacyStudentsFromAdmin,
  toPublicStudentUser,
  updateStudentProfileRecord,
  verifyStudentOtpChallenge,
  verifyStudentSessionToken,
} from './authStore.ts';
import { syncStudentToSupabaseAuth } from '../storage/dataDir.ts';

const STUDENT_COOKIE_NAME = 'uop_student_token';

async function syncStudentToSupabaseWithTimeout(student: any, plainPassword?: string): Promise<void> {
  try {
    await Promise.race([
      syncStudentToSupabaseAuth(student, plainPassword),
      new Promise<void>((resolve) => setTimeout(resolve, 3500)),
    ]);
  } catch {
    // Non-blocking: local & cloud state queue remain authoritative
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function extractStudentToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[STUDENT_COOKIE_NAME] || null;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function setStudentSessionCookie(req: Request, res: Response, token: string): void {
  const cookieAttrs = isSecureRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=604800'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=604800';
  res.setHeader('Set-Cookie', `${STUDENT_COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieAttrs}`);
}

function clearStudentSessionCookie(req: Request, res: Response): void {
  const cookieAttrs = isSecureRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  res.setHeader('Set-Cookie', `${STUDENT_COOKIE_NAME}=; ${cookieAttrs}`);
}

export function createStudentAuthRouter() {
  const router = express.Router();

  // 1. Send Fast OTP via Email or Phone
  router.post('/send-otp', async (req: Request, res: Response) => {
    try {
      const channel = req.body?.channel === 'phone' ? 'phone' : 'email';
      const identifier = String(req.body?.identifier || '').trim();
      const fullNameHint = req.body?.fullName ? String(req.body.fullName).trim() : undefined;
      const purpose = req.body?.purpose === 'reset' ? 'reset' : 'login';

      const result = await createStudentOtpChallenge({
        channel,
        identifier,
        fullNameHint,
        purpose,
      });

      if (!result.ok) {
        return res.status(result.retryAfterSec ? 429 : 400).json({ error: result.error });
      }

      res.setHeader('Cache-Control', 'no-store, private');
      return res.json(result);
    } catch (err) {
      console.error('[Student Send OTP Error]', err);
      return res.status(500).json({ error: 'OTP পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।' });
    }
  });

  // 2. Strictly verify 6-digit OTP; returns setupTicket if User ID & Password not set yet
  router.post('/verify-otp', async (req: Request, res: Response) => {
    try {
      const challengeId = String(req.body?.challengeId || '').trim();
      const code = String(req.body?.code || '').trim();

      if (!challengeId || !code) {
        return res.status(400).json({ error: 'OTP কোড এবং সেশন আইডি প্রয়োজন।' });
      }

      const outcome = await verifyStudentOtpChallenge(challengeId, code);
      if (!outcome.ok || 'error' in outcome) {
        return res.status(401).json({
          error: 'error' in outcome ? outcome.error : 'OTP ভেরিফিকেশন ব্যর্থ হয়েছে।',
        });
      }

      if ('needsPasswordReset' in outcome && outcome.needsPasswordReset) {
        return res.json({
          verified: true,
          needsPasswordSetup: false,
          needsPasswordReset: true,
          resetTicket: outcome.resetTicket,
          channel: outcome.channel,
          identifier: outcome.identifier,
          userIdHint: outcome.userIdHint,
          fullNameHint: outcome.fullNameHint,
        });
      }

      if ('needsPasswordSetup' in outcome && outcome.needsPasswordSetup) {
        return res.json({
          verified: true,
          needsPasswordSetup: true,
          setupTicket: outcome.setupTicket,
          channel: outcome.channel,
          identifier: outcome.identifier,
          suggestedUserId: outcome.suggestedUserId,
          fullNameHint: outcome.fullNameHint,
        });
      }

      if (!('student' in outcome) || !outcome.student) {
        return res.status(401).json({ error: 'OTP ভেরিফিকেশন অসম্পূর্ণ।' });
      }

      const { token } = signStudentSessionToken(outcome.student);
      setStudentSessionCookie(req, res, token);
      res.setHeader('Cache-Control', 'no-store, private');

      await syncStudentToSupabaseWithTimeout(outcome.student);

      return res.json({
        verified: true,
        authenticated: true,
        needsPasswordSetup: false,
        token,
        user: toPublicStudentUser(outcome.student),
      });
    } catch (err) {
      console.error('[Student Verify OTP Error]', err);
      return res.status(500).json({ error: 'OTP ভেরিফাই করতে সমস্যা হয়েছে।' });
    }
  });

  // 2b. Reset forgotten password after OTP verification
  router.post('/reset-password', async (req: Request, res: Response) => {
    try {
      const resetTicket = String(req.body?.resetTicket || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      const newUserId = req.body?.newUserId ? String(req.body.newUserId).trim() : undefined;

      const outcome = await completeStudentPasswordReset({
        resetTicket,
        newPassword,
        newUserId,
      });

      if (!outcome.ok || 'error' in outcome || !('student' in outcome)) {
        return res.status(400).json({
          error: 'error' in outcome ? outcome.error : 'পাসওয়ার্ড পরিবর্তন করা যায়নি।',
        });
      }

      const { token } = signStudentSessionToken(outcome.student);
      setStudentSessionCookie(req, res, token);
      res.setHeader('Cache-Control', 'no-store, private');

      await syncStudentToSupabaseWithTimeout(outcome.student, newPassword);

      return res.json({
        reset: true,
        authenticated: true,
        token,
        user: toPublicStudentUser(outcome.student),
      });
    } catch (err) {
      console.error('[Student Password Reset Error]', err);
      return res.status(500).json({ error: 'পাসওয়ার্ড পরিবর্তন করা যায়নি।' });
    }
  });

  // 3. Complete mandatory Post-OTP User ID & Password setup (assigns sequential UOP-XXXXX Roll)
  router.post('/complete-setup', async (req: Request, res: Response) => {
    try {
      const setupTicket = String(req.body?.setupTicket || '').trim();
      const userId = String(req.body?.userId || '').trim();
      const password = String(req.body?.password || '');
      const fullName = req.body?.fullName ? String(req.body.fullName).trim() : undefined;
      const clientMaxRoll = Number(req.body?.clientMaxRoll || 0);

      const outcome = await completeStudentCredentialSetup({
        setupTicket,
        userId,
        password,
        fullName,
        clientMaxRoll,
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      const { token } = signStudentSessionToken(outcome.student);
      setStudentSessionCookie(req, res, token);
      res.setHeader('Cache-Control', 'no-store, private');

      await syncStudentToSupabaseWithTimeout(outcome.student, password);

      return res.json({
        authenticated: true,
        token,
        user: toPublicStudentUser(outcome.student),
      });
    } catch (err) {
      console.error('[Student Complete Setup Error]', err);
      return res.status(500).json({ error: 'অ্যাকাউন্ট সেটআপ সম্পন্ন করা যায়নি।' });
    }
  });

  // 4. Subsequent logins using User ID OR Email OR Phone + Password (OTP-verified accounts only)
  router.post('/login-password', async (req: Request, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim();
    const password = String(req.body?.password || '');

    const outcome = loginStudentWithPassword({ identifier, password });
    if ('error' in outcome) {
      return res.status(outcome.status).json({
        error: outcome.error,
        requiresOtp: Boolean(outcome.requiresOtp),
      });
    }

    const { token } = signStudentSessionToken(outcome.student);
    setStudentSessionCookie(req, res, token);
    res.setHeader('Cache-Control', 'no-store, private');

    await syncStudentToSupabaseWithTimeout(outcome.student, password);

    return res.json({
      authenticated: true,
      token,
      user: toPublicStudentUser(outcome.student),
    });
  });

  // 5. Restore student session
  router.get('/session', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const token = extractStudentToken(req);
    const verified = verifyStudentSessionToken(token);
    if (!verified || !token) {
      return res.json({ authenticated: false, user: null, token: null });
    }
    const student = findStudentById(verified.sub);
    if (!student || !student.otpVerified) {
      return res.json({ authenticated: false, user: null, token: null });
    }
    return res.json({
      authenticated: true,
      token,
      user: toPublicStudentUser(student),
    });
  });

  // 6. Logout
  router.post('/logout', (req: Request, res: Response) => {
    const token = extractStudentToken(req);
    revokeStudentSessionToken(token);
    clearStudentSessionCookie(req, res);
    return res.json({ loggedOut: true });
  });

  // 7. Fetch / Update Student Profile
  router.get('/profile', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const token = extractStudentToken(req);
    const verified = verifyStudentSessionToken(token);
    if (!verified) {
      return res.status(401).json({ error: 'Student session required.' });
    }
    const student = findStudentById(verified.sub);
    if (!student) {
      return res.status(404).json({ error: 'Student not found.' });
    }
    return res.json({ user: toPublicStudentUser(student) });
  });

  router.put('/profile', async (req: Request, res: Response) => {
    try {
      const token = extractStudentToken(req);
      const verified = verifyStudentSessionToken(token);
      if (!verified) {
        return res.status(401).json({ error: 'লগইন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।' });
      }

      const body = req.body || {};
      const outcome = await updateStudentProfileRecord(verified.sub, {
        full_name: body.full_name,
        fatherName: body.fatherName,
        motherName: body.motherName,
        gender: body.gender,
        bloodGroup: body.bloodGroup,
        parentPhone: body.parentPhone,
        mobile: body.mobile,
        email: body.email,
        address: body.address,
        institute: body.institute,
        studentClass: body.studentClass,
        sscYear: body.sscYear,
        hscYear: body.hscYear,
        avatar_url: body.avatar_url,
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      await syncStudentToSupabaseWithTimeout(outcome.student);

      return res.json({
        saved: true,
        user: toPublicStudentUser(outcome.student),
      });
    } catch (err) {
      console.error('[Student Update Profile Error]', err);
      return res.status(500).json({ error: 'প্রোফাইল আপডেট করতে সমস্যা হয়েছে।' });
    }
  });

  // 8. Admin student directory sync, edit override & removal (FULL_ADMIN ONLY)
  router.get('/admin/students', requireFullAdminAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ students: listAllPublicStudents() });
  });

  router.post('/admin/sync-legacy', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const legacyUsers = Array.isArray(req.body?.students) ? req.body.students : [];
      const synced = await syncLegacyStudentsFromAdmin(legacyUsers);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({ students: synced });
    } catch (err) {
      console.error('[Admin Sync Legacy Students Error]', err);
      return res.status(500).json({ error: 'Failed to sync legacy student records.' });
    }
  });

  router.patch(
    '/admin/students/:userId',
    requireFullAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const targetId = String(req.params.userId || '').trim();
        if (!targetId) {
          return res.status(400).json({ error: 'Student userId is required.' });
        }
        const body = req.body || {};
        const outcome = await updateStudentProfileRecord(
          targetId,
          {
            full_name: body.full_name,
            fatherName: body.fatherName,
            motherName: body.motherName,
            gender: body.gender,
            bloodGroup: body.bloodGroup,
            parentPhone: body.parentPhone,
            mobile: body.mobile,
            email: body.email,
            address: body.address,
            institute: body.institute,
            studentClass: body.studentClass,
            sscYear: body.sscYear,
            hscYear: body.hscYear,
            avatar_url: body.avatar_url,
          },
          { isAdminOverride: true }
        );

        if ('error' in outcome) {
          return res.status(outcome.status).json({ error: outcome.error });
        }

        await syncStudentToSupabaseWithTimeout(outcome.student);

        res.setHeader('Cache-Control', 'no-store, private');
        return res.json({
          saved: true,
          user: toPublicStudentUser(outcome.student),
        });
      } catch (err) {
        console.error('[Admin Update Student Error]', err);
        return res.status(500).json({ error: 'শিক্ষার্থীর তথ্য আপডেট করা যায়নি।' });
      }
    }
  );

  router.delete(
    '/admin/students/:userId',
    requireFullAdminAuth,
    async (req: Request, res: Response) => {
      const deleted = await deleteStudentAccountById(String(req.params.userId || ''));
      return res.json({ deleted });
    }
  );

  return router;
}
