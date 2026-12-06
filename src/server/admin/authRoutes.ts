import express, { type NextFunction, type Request, type Response } from 'express';
import {
  type AdminRole,
  approveAdminEmail,
  blockAdminEmail,
  checkLoginRateLimit,
  clearFailedLoginAttempts,
  createAdminOtpChallenge,
  getAdminEmailRole,
  getPrimarySuperAdminEmail,
  hashPassword,
  isAdminEmailApproved,
  isAdminEmailBlocked,
  isInitialSetupRequired,
  isSmsConfigured,
  isSmtpConfigured,
  isValidAdminPhone,
  loadAdminAuthConfig,
  maskEmail,
  maskPhone,
  normalizeAdminPhone,
  normalizeEmail,
  recordBlockedAdminAttempt,
  recordFailedLoginAttempt,
  removeAdminEmailEntry,
  resendAdminOtpChallenge,
  revokeAdminSessionToken,
  saveAdminAuthConfig,
  signAdminSessionToken,
  updateAdminEmailRole,
  verifyAdminCredentials,
  verifyAdminOtpChallenge,
  verifyAdminSessionToken,
} from './authStore.ts';
import {
  type SmsProviderType,
  dispatchOtpEmail,
  dispatchOtpSms,
  getPublicOtpSenderSummary,
  loadOtpSenderConfig,
  saveOtpSenderConfig,
  validatePublicWebhookUrl,
} from '../otp/senderConfig.ts';
import {
  flushCloudSyncNow,
  getCloudSyncStatus,
  syncAdminAuthConfigToSupabase,
} from '../storage/dataDir.ts';
import { toPublicStudentUser, verifyStudentQrTokenAndLookup } from '../students/authStore.ts';
import { getCourseFromCatalog, getUserEnrollments } from '../payments/store.ts';

const ADMIN_COOKIE_NAME = 'uop_admin_token';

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

export function extractAdminToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[ADMIN_COOKIE_NAME] || null;
}

function isSameOriginMutation(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim();
  if (!host) return false;
  try {
    const parsedOrigin = new URL(String(origin));
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = String(req.headers.authorization || '');
  const hasBearer = authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length > 0;

  if (!hasBearer && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (!isSameOriginMutation(req)) {
      return res.status(403).json({ error: 'Cross-origin mutation blocked' });
    }
  }

  const token = extractAdminToken(req);
  const session = verifyAdminSessionToken(token);
  if (!session) {
    return res.status(401).json({ error: 'Admin authentication required' });
  }
  if (!isAdminEmailApproved(session.email) || isAdminEmailBlocked(session.email)) {
    return res.status(403).json({
      error: 'এই ইমেইলটির অ্যাডমিন অ্যাক্সেস ব্লক বা বাতিল করা হয়েছে।',
      blocked: true,
    });
  }
  (req as any).adminSession = session;
  return next();
}

export function requireFullAdminAuth(req: Request, res: Response, next: NextFunction) {
  return requireAdminAuth(req, res, () => {
    const session = (req as any).adminSession;
    if (!session || session.role !== 'FULL_ADMIN') {
      return res.status(403).json({
        error: 'এই অংশে প্রবেশের অনুমতি নেই। আপনার অ্যাকাউন্ট শুধুমাত্র QR Scanner ব্যবহারের জন্য অনুমোদিত।',
        roleRestricted: true,
      });
    }
    return next();
  });
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function setAdminSessionCookie(req: Request, res: Response, token: string): void {
  const cookieAttrs = isSecureRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=43200'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=43200';
  res.setHeader('Set-Cookie', `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieAttrs}`);
}

function clearAdminSessionCookie(req: Request, res: Response): void {
  const cookieAttrs = isSecureRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  res.setHeader('Set-Cookie', `${ADMIN_COOKIE_NAME}=; ${cookieAttrs}`);
}

export function createAdminAuthRouter() {
  const router = express.Router();

  // Status check (whether first-run setup is needed + masked email/phone + fixed sender info)
  router.get('/status', (_req: Request, res: Response) => {
    const cfg = loadAdminAuthConfig();
    const sender = getPublicOtpSenderSummary();
    const effectiveEmail = getPrimarySuperAdminEmail(cfg);
    const effectivePhone = cfg.adminPhone || normalizeAdminPhone(process.env.ADMIN_PHONE?.trim());
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({
      setupRequired: isInitialSetupRequired(),
      emailVerificationEnabled: cfg.emailVerificationEnabled,
      phoneVerificationEnabled: cfg.phoneVerificationEnabled,
      defaultOtpChannel: cfg.defaultOtpChannel,
      smtpConfigured: isSmtpConfigured(),
      smsConfigured: isSmsConfigured(),
      maskedEmail: maskEmail(effectiveEmail),
      maskedPhone: effectivePhone ? maskPhone(effectivePhone) : '',
      hasAdminPhone: Boolean(effectivePhone),
      senderEmail: sender.senderEmail,
      senderPhone: sender.senderPhone,
      usernameHint: process.env.ADMIN_USERNAME?.trim() || cfg.username,
      approvedCount: cfg.approvedEmails.length,
    });
  });

  // Restore session silently from Authorization Bearer or HttpOnly cookie
  router.get('/session', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const token = extractAdminToken(req);
    const session = verifyAdminSessionToken(token);
    if (!session || !token) {
      return res.json({ authenticated: false, admin: null, token: null });
    }
    const cfg = loadAdminAuthConfig();
    return res.json({
      authenticated: true,
      token,
      admin: {
        id: 'admin-01',
        username: session.username,
        email: session.email,
        name: session.name,
        role: session.role,
        adminPhone: cfg.adminPhone,
        emailVerificationEnabled: cfg.emailVerificationEnabled,
        phoneVerificationEnabled: cfg.phoneVerificationEnabled,
        defaultOtpChannel: cfg.defaultOtpChannel,
        smtpConfigured: isSmtpConfigured(),
        smsConfigured: isSmsConfigured(),
      },
    });
  });

  // One-time first-run admin credential claim (locked forever once claimed or env passcode set)
  router.post('/setup', async (req: Request, res: Response) => {
    try {
      if (!isInitialSetupRequired()) {
        return res.status(403).json({
          error: 'Admin credentials are already configured.',
        });
      }

      const username = String(req.body?.username || 'admin').trim();
      const adminEmail = normalizeEmail(req.body?.adminEmail);
      const adminPhone = normalizeAdminPhone(req.body?.adminPhone);
      const password = String(req.body?.password || '');

      if (!username || username.length < 3) {
        return res.status(400).json({ error: 'Admin username must be at least 3 characters.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
        return res.status(400).json({ error: 'Please provide a valid verification email address.' });
      }
      if (adminPhone && !isValidAdminPhone(adminPhone)) {
        return res.status(400).json({ error: 'সঠিক মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)।' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }

      const prev = loadAdminAuthConfig();
      const smtpReady = isSmtpConfigured();
      const smsReady = isSmsConfigured();
      const nextCfg = {
        ...prev,
        username,
        passwordHash: hashPassword(password),
        adminEmail,
        adminPhone: adminPhone || prev.adminPhone,
        approvedEmails: Array.from(new Set([...prev.approvedEmails, adminEmail])),
        blockedEmails: prev.blockedEmails.filter((e) => e !== adminEmail),
        emailVerificationEnabled: smtpReady,
        phoneVerificationEnabled: smsReady && Boolean(adminPhone || prev.adminPhone),
        defaultOtpChannel: (!smtpReady && smsReady && Boolean(adminPhone || prev.adminPhone) ? 'phone' : 'email') as 'email' | 'phone',
        updatedAt: new Date().toISOString(),
      };
      saveAdminAuthConfig(nextCfg);
      void syncAdminAuthConfigToSupabase(nextCfg);

      if (!smtpReady && !(smsReady && nextCfg.adminPhone)) {
        const { token, session } = signAdminSessionToken(username, adminEmail);
        setAdminSessionCookie(req, res, token);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.json({
          setupCompleted: true,
          requiresEmailVerification: false,
          authenticated: true,
          token,
          admin: {
            id: 'admin-01',
            username: session.username,
            email: session.email,
            name: session.name,
            role: session.role,
          },
        });
      }

      const challengeChannel: 'email' | 'phone' = smtpReady ? 'email' : 'phone';
      const challenge = await createAdminOtpChallenge({
        username,
        email: adminEmail,
        channel: challengeChannel,
        phone: nextCfg.adminPhone,
      });
      return res.json({
        setupCompleted: true,
        requiresEmailVerification: true,
        requiresOtpVerification: true,
        ...challenge,
      });
    } catch (err: any) {
      console.error('[Admin Setup Error]', err);
      return res.status(500).json({
        error: err?.message || 'Failed to initialize admin security.',
      });
    }
  });

  // Step 1: Verify approved email allowlist FIRST (immediate block for unapproved emails), then credentials -> OTP
  router.post('/login', async (req: Request, res: Response) => {
    try {
      const clientIp = req.ip || 'unknown';
      const rate = checkLoginRateLimit(clientIp);
      if (!rate.allowed) {
        return res.status(429).json({
          error: `অনেকবার ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rate.retryAfterSec} সেকেন্ড পর চেষ্টা করুন।`,
        });
      }

      if (isInitialSetupRequired()) {
        return res.status(400).json({
          error: 'Initial admin security setup is required first.',
          setupRequired: true,
        });
      }

      const email = normalizeEmail(req.body?.email);
      const username = String(req.body?.username || '').trim();
      const password = String(req.body?.password || '');

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({
          error: 'অনুগ্রহ করে অনুমোদিত অ্যাডমিন ইমেইল ঠিকানা লিখুন।',
        });
      }

      // STRICT ALLOWLIST GATE: Immediately block & log any email not explicitly approved by Admin
      if (isAdminEmailBlocked(email) || !isAdminEmailApproved(email)) {
        recordBlockedAdminAttempt(
          email,
          username || 'unknown',
          clientIp,
          'Unapproved email attempted admin entrance'
        );
        return res.status(403).json({
          blocked: true,
          approvalRequired: true,
          error:
            'এই ইমেইলটি অ্যাডমিন কর্তৃক অনুমোদিত নয়। অ্যাডমিন অনুমোদন না দেওয়া পর্যন্ত আপনার অ্যাক্সেস সাথে সাথে ব্লক করা হয়েছে।',
        });
      }

      if (!verifyAdminCredentials(username, password)) {
        recordFailedLoginAttempt(clientIp);
        return res.status(401).json({
          error: 'Invalid Admin ID or Key Code.',
        });
      }

      clearFailedLoginAttempts(clientIp);
      const cfg = loadAdminAuthConfig();
      void syncAdminAuthConfigToSupabase(cfg);
      const requestedChannel =
        req.body?.otpChannel === 'phone'
          ? 'phone'
          : req.body?.otpChannel === 'email'
          ? 'email'
          : cfg.defaultOtpChannel || 'email';

      const otpActive =
        cfg.emailVerificationEnabled || cfg.phoneVerificationEnabled;

      if (!otpActive) {
        const { token, session } = signAdminSessionToken(username, email);
        setAdminSessionCookie(req, res, token);
        res.setHeader('Cache-Control', 'no-store, private');
        return res.json({
          authenticated: true,
          requiresEmailVerification: false,
          token,
          admin: {
            id: 'admin-01',
            username: session.username,
            email: session.email,
            name: session.name,
            role: session.role,
          },
        });
      }

      const resolvedChannel: 'email' | 'phone' =
        requestedChannel === 'phone' && (cfg.phoneVerificationEnabled || cfg.adminPhone)
          ? 'phone'
          : cfg.emailVerificationEnabled
          ? 'email'
          : 'phone';

      if (resolvedChannel === 'phone') {
        const targetPhone = normalizeAdminPhone(
          req.body?.adminPhone || cfg.adminPhone || process.env.ADMIN_PHONE?.trim()
        );
        if (!targetPhone || !isValidAdminPhone(targetPhone)) {
          return res.status(400).json({
            error:
              'Number OTP পাঠানোর জন্য অ্যাডমিন ফোন নম্বর সেট করা নেই! Email OTP ব্যবহার করুন অথবা অ্যাডমিন প্যানেলে Verification Phone যোগ করুন।',
          });
        }
        if (cfg.adminPhone && targetPhone !== normalizeAdminPhone(cfg.adminPhone)) {
          return res.status(403).json({
            error: 'প্রদত্ত ফোন নম্বরটি নিবন্ধিত অ্যাডমিন ফোন নম্বরের সাথে মিলছে না।',
          });
        }
        if (!isSmsConfigured() && process.env.NODE_ENV === 'production') {
          return res.status(400).json({
            error:
              'Phone OTP চালু আছে কিন্তু SMS Gateway সেট করা নেই! Admin Panel -> OTP Sender Settings অথবা .env-এ SMS_WEBHOOK_URL ও SMS_API_KEY যোগ করুন।',
          });
        }
        const challenge = await createAdminOtpChallenge({
          username,
          email,
          channel: 'phone',
          phone: targetPhone,
        });
        return res.json({
          authenticated: false,
          requiresEmailVerification: true,
          requiresOtpVerification: true,
          ...challenge,
        });
      }

      if (!isSmtpConfigured() && process.env.NODE_ENV === 'production') {
        return res.status(400).json({
          error:
            'Email 2FA চালু আছে কিন্তু SMTP সেট করা নেই! Admin Panel -> OTP Sender Settings অথবা সার্ভার .env-এ SMTP_HOST, SMTP_USER, এবং SMTP_PASS যোগ করুন।',
        });
      }

      const challenge = await createAdminOtpChallenge({
        username,
        email,
        channel: 'email',
      });
      return res.json({
        authenticated: false,
        requiresEmailVerification: true,
        requiresOtpVerification: true,
        ...challenge,
      });
    } catch (err: any) {
      console.error('[Admin Login Error]', err);
      return res.status(500).json({
        error: err?.message || 'Failed to verify credentials or send verification code.',
      });
    }
  });

  // Step 2: Verify 6-digit Email OR Phone OTP -> issue server-signed admin token
  const handleVerifyOtp = (req: Request, res: Response) => {
    const challengeId = String(req.body?.challengeId || '').trim();
    const code = String(req.body?.code || '').trim();

    if (!challengeId || !code) {
      return res
        .status(400)
        .json({ error: 'Challenge ID and 6-digit verification code are required.' });
    }

    const result = verifyAdminOtpChallenge(challengeId, code);
    if ('error' in result) {
      return res.status(401).json({ error: result.error });
    }

    if (!isAdminEmailApproved(result.email) || isAdminEmailBlocked(result.email)) {
      return res.status(403).json({
        blocked: true,
        error: 'এই ইমেইলটি অ্যাডমিন কর্তৃক অনুমোদিত নয় বা ব্লক করা হয়েছে।',
      });
    }

    const { token, session } = signAdminSessionToken(result.username, result.email);
    setAdminSessionCookie(req, res, token);
    void syncAdminAuthConfigToSupabase();
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({
      authenticated: true,
      token,
      admin: {
        id: 'admin-01',
        username: session.username,
        email: session.email,
        name: session.name,
        role: session.role,
      },
    });
  };
  router.post('/verify-email', handleVerifyOtp);
  router.post('/verify-otp', handleVerifyOtp);

  // Resend 6-digit Email or Phone OTP
  router.post('/resend-otp', async (req: Request, res: Response) => {
    try {
      const challengeId = String(req.body?.challengeId || '').trim();
      if (!challengeId) {
        return res.status(400).json({ error: 'challengeId is required' });
      }
      const outcome = await resendAdminOtpChallenge(challengeId);
      if (!outcome.ok) {
        return res.status(429).json({ error: outcome.error });
      }
      return res.json(outcome);
    } catch (err) {
      console.error('[Admin Resend OTP Error]', err);
      return res.status(500).json({ error: 'Failed to resend verification code.' });
    }
  });

  // Logout
  router.post('/logout', (req: Request, res: Response) => {
    const token = extractAdminToken(req);
    revokeAdminSessionToken(token);
    clearAdminSessionCookie(req, res);
    return res.json({ loggedOut: true });
  });

  // Student ID Card QR Code Verification (Accessible to both FULL_ADMIN & QR_SCANNER roles)
  router.post('/qr/verify', requireAdminAuth, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const rawQr = String(req.body?.qrPayload || req.body?.token || '').trim();
    if (!rawQr) {
      return res.status(400).json({ valid: false, error: 'QR কোড ডেটা পাওয়া যায়নি।' });
    }

    const result = verifyStudentQrTokenAndLookup(rawQr);
    if (!result.ok) {
      const status = 'code' in result && result.code === 'NOT_FOUND' ? 404 : 400;
      return res.status(status).json({
        valid: false,
        code: 'code' in result ? result.code : 'INVALID_FORMAT',
        error: 'error' in result ? result.error : 'QR কোড যাচাই করা যায়নি।',
      });
    }

    const publicStudent = toPublicStudentUser(result.student);
    const activeEnrollments = getUserEnrollments(result.student.id).map((enr) => {
      const course = getCourseFromCatalog(enr.courseId);
      return {
        courseId: enr.courseId,
        courseTitle: course?.title || enr.courseId,
        enrolledAt: enr.enrolledAt,
        expiresAt: enr.expiresAt,
      };
    });

    return res.json({
      valid: true,
      student: publicStudent,
      enrollments: activeEnrollments,
      verifiedAt: new Date().toISOString(),
    });
  });

  // Access Control Allowlist & Blocked Attempts (Protected - FULL_ADMIN ONLY)
  router.get('/access-control', requireFullAdminAuth, (_req: Request, res: Response) => {
    const cfg = loadAdminAuthConfig();
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({
      primaryEmail: getPrimarySuperAdminEmail(cfg),
      approvedEmails: cfg.approvedEmails,
      adminRoles: cfg.adminRoles || {},
      blockedEmails: cfg.blockedEmails,
      accessRequests: cfg.accessRequests,
    });
  });

  router.post('/approve-email', requireFullAdminAuth, (req: Request, res: Response) => {
    const email = normalizeEmail(req.body?.email);
    const role: AdminRole = req.body?.role === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা দিন।' });
    }
    const updated = approveAdminEmail(email, role);
    void syncAdminAuthConfigToSupabase(updated);
    return res.json({
      approved: true,
      primaryEmail: getPrimarySuperAdminEmail(updated),
      approvedEmails: updated.approvedEmails,
      adminRoles: updated.adminRoles || {},
      blockedEmails: updated.blockedEmails,
      accessRequests: updated.accessRequests,
    });
  });

  router.patch('/access-role', requireFullAdminAuth, (req: Request, res: Response) => {
    const email = normalizeEmail(req.body?.email);
    const role: AdminRole = req.body?.role === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা দিন।' });
    }
    const outcome = updateAdminEmailRole(email, role);
    if (!outcome.ok || !outcome.config) {
      return res.status(400).json({ error: outcome.error || 'রোল পরিবর্তন করা যায়নি।' });
    }
    void syncAdminAuthConfigToSupabase(outcome.config);
    return res.json({
      updated: true,
      primaryEmail: getPrimarySuperAdminEmail(outcome.config),
      approvedEmails: outcome.config.approvedEmails,
      adminRoles: outcome.config.adminRoles || {},
      blockedEmails: outcome.config.blockedEmails,
      accessRequests: outcome.config.accessRequests,
    });
  });

  router.post('/block-email', requireFullAdminAuth, (req: Request, res: Response) => {
    const email = normalizeEmail(req.body?.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা দিন।' });
    }
    const outcome = blockAdminEmail(email);
    if (!outcome.ok || !outcome.config) {
      return res.status(400).json({ error: outcome.error || 'ব্লক করা যায়নি।' });
    }
    return res.json({
      blocked: true,
      primaryEmail: getPrimarySuperAdminEmail(outcome.config),
      approvedEmails: outcome.config.approvedEmails,
      adminRoles: outcome.config.adminRoles || {},
      blockedEmails: outcome.config.blockedEmails,
      accessRequests: outcome.config.accessRequests,
    });
  });

  router.delete('/access-email', requireFullAdminAuth, (req: Request, res: Response) => {
    const email = normalizeEmail(req.body?.email || req.query?.email);
    if (!email) {
      return res.status(400).json({ error: 'email is required' });
    }
    const outcome = removeAdminEmailEntry(email);
    if (!outcome.ok || !outcome.config) {
      return res.status(400).json({ error: outcome.error || 'রিমুভ করা যায়নি।' });
    }
    return res.json({
      removed: true,
      primaryEmail: getPrimarySuperAdminEmail(outcome.config),
      approvedEmails: outcome.config.approvedEmails,
      adminRoles: outcome.config.adminRoles || {},
      blockedEmails: outcome.config.blockedEmails,
      accessRequests: outcome.config.accessRequests,
    });
  });

  // Update Admin Security Settings (Admin ID, verification email/phone, 2FA toggles, password)
  router.post('/update-security', requireFullAdminAuth, (req: Request, res: Response) => {
    const cfg = loadAdminAuthConfig();
    const {
      newUsername,
      adminEmail,
      adminPhone,
      emailVerificationEnabled,
      phoneVerificationEnabled,
      defaultOtpChannel,
      currentPassword,
      newPassword,
    } = req.body || {};

    const session = (req as any).adminSession;
    const wantsUsernameChange =
      typeof newUsername === 'string' &&
      newUsername.trim().length > 0 &&
      newUsername.trim() !== cfg.username;
    const wantsPasswordChange =
      typeof newPassword === 'string' && newPassword.trim().length > 0;

    if (wantsUsernameChange && newUsername.trim().length < 3) {
      return res.status(400).json({ error: 'অ্যাডমিন আইডি (Admin ID) কমপক্ষে ৩ অক্ষরের হতে হবে।' });
    }
    if (wantsPasswordChange && newPassword.trim().length < 8) {
      return res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।' });
    }

    if (wantsUsernameChange || wantsPasswordChange) {
      if (!verifyAdminCredentials(session.username, String(currentPassword || ''))) {
        return res.status(403).json({ error: 'বর্তমান পাসওয়ার্ড (Current Password) সঠিক নয়।' });
      }
    }

    const nextUsername = wantsUsernameChange ? newUsername.trim() : cfg.username;
    const nextPasswordHash = wantsPasswordChange
      ? hashPassword(newPassword.trim())
      : cfg.passwordHash;

    let nextEmail = cfg.adminEmail;
    let nextApproved = [...cfg.approvedEmails];
    let nextBlocked = [...cfg.blockedEmails];
    if (typeof adminEmail === 'string' && adminEmail.trim()) {
      const cleanEmail = normalizeEmail(adminEmail);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Invalid admin email address.' });
      }
      nextEmail = cleanEmail;
      nextApproved = Array.from(new Set([...nextApproved, cleanEmail]));
      nextBlocked = nextBlocked.filter((e) => e !== cleanEmail);
    }

    let nextPhone = cfg.adminPhone;
    if (typeof adminPhone === 'string') {
      const cleaned = normalizeAdminPhone(adminPhone);
      if (cleaned && !isValidAdminPhone(cleaned)) {
        return res.status(400).json({ error: 'সঠিক অ্যাডমিন মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)।' });
      }
      nextPhone = cleaned;
    }

    const updated = {
      ...cfg,
      username: nextUsername,
      adminEmail: nextEmail,
      adminPhone: nextPhone,
      approvedEmails: nextApproved,
      blockedEmails: nextBlocked,
      passwordHash: nextPasswordHash,
      emailVerificationEnabled:
        typeof emailVerificationEnabled === 'boolean'
          ? emailVerificationEnabled
          : cfg.emailVerificationEnabled,
      phoneVerificationEnabled:
        typeof phoneVerificationEnabled === 'boolean'
          ? phoneVerificationEnabled
          : cfg.phoneVerificationEnabled,
      defaultOtpChannel:
        defaultOtpChannel === 'phone' || defaultOtpChannel === 'email'
          ? (defaultOtpChannel as 'email' | 'phone')
          : cfg.defaultOtpChannel,
      updatedAt: new Date().toISOString(),
    };
    saveAdminAuthConfig(updated);
    void syncAdminAuthConfigToSupabase(updated);

    const { token: refreshedToken } = signAdminSessionToken(
      updated.username,
      session.email || updated.adminEmail
    );
    setAdminSessionCookie(req, res, refreshedToken);
    const activeEmail = session.email || updated.adminEmail;

    return res.json({
      saved: true,
      adminUsername: updated.username,
      adminEmail: updated.adminEmail,
      adminPhone: updated.adminPhone,
      maskedEmail: maskEmail(updated.adminEmail),
      maskedPhone: updated.adminPhone ? maskPhone(updated.adminPhone) : '',
      emailVerificationEnabled: updated.emailVerificationEnabled,
      phoneVerificationEnabled: updated.phoneVerificationEnabled,
      defaultOtpChannel: updated.defaultOtpChannel,
      smtpConfigured: isSmtpConfigured(),
      smsConfigured: isSmsConfigured(),
      approvedEmails: updated.approvedEmails,
      blockedEmails: updated.blockedEmails,
      token: refreshedToken,
      admin: {
        id: 'admin-01',
        username: updated.username,
        email: activeEmail,
        name: 'Admin Panel',
        role: getAdminEmailRole(activeEmail, updated),
      },
    });
  });

  // Fixed Email & Phone OTP Sender Configuration (persisted in Vercel KV / Blob)
  router.get('/otp-sender', requireFullAdminAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({
      sender: getPublicOtpSenderSummary(),
      cloudStorage: getCloudSyncStatus(),
    });
  });

  router.post('/otp-sender', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const prev = loadOtpSenderConfig();
      const body = req.body || {};

      const senderEmail = String(body.senderEmail ?? prev.senderEmail).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
        return res.status(400).json({ error: 'সঠিক Fixed Sender Email ঠিকানা লিখুন।' });
      }

      const senderName =
        String(body.senderName ?? prev.senderName).trim() || 'Unknown Of Physics';
      const senderPhone = normalizeAdminPhone(
        String(body.senderPhone ?? prev.senderPhone)
      );
      if (senderPhone && !isValidAdminPhone(senderPhone)) {
        return res.status(400).json({ error: 'সঠিক Fixed Sender Phone Number লিখুন।' });
      }

      const smsProviderRaw = String(body.smsProvider ?? prev.smsProvider).toUpperCase();
      const smsProvider: SmsProviderType =
        smsProviderRaw === 'BULKSMSBD' ||
        smsProviderRaw === 'GREENWEB' ||
        smsProviderRaw === 'TWILIO' ||
        smsProviderRaw === 'TEXTBEE'
          ? smsProviderRaw
          : 'WEBHOOK';

      const webhookCheck = await validatePublicWebhookUrl(
        String(body.smsWebhookUrl ?? prev.smsWebhookUrl)
      );
      if (!webhookCheck.ok) {
        return res.status(400).json({ error: webhookCheck.error || 'অবৈধ SMS Webhook URL।' });
      }

      const smtpPass = body.clearSmtpPass
        ? ''
        : typeof body.smtpPass === 'string' && body.smtpPass.trim()
        ? body.smtpPass.trim()
        : prev.smtpPass;

      const smsApiKey = body.clearSmsApiKey
        ? ''
        : typeof body.smsApiKey === 'string' && body.smsApiKey.trim()
        ? body.smsApiKey.trim()
        : prev.smsApiKey;

      const nextCfg = {
        senderEmail,
        senderName,
        senderPhone: senderPhone || prev.senderPhone,
        smtpHost: String(body.smtpHost ?? prev.smtpHost).trim(),
        smtpPort: Number(body.smtpPort) > 0 ? Number(body.smtpPort) : prev.smtpPort || 587,
        smtpUser: String(body.smtpUser ?? prev.smtpUser).trim(),
        smtpPass,
        smsProvider,
        smsWebhookUrl: webhookCheck.url,
        smsApiKey,
        smsSenderId: String(body.smsSenderId ?? prev.smsSenderId).trim(),
        smsAccountSid: String(body.smsAccountSid ?? prev.smsAccountSid).trim(),
        updatedAt: new Date().toISOString(),
      };

      saveOtpSenderConfig(nextCfg);
      await flushCloudSyncNow();

      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        saved: true,
        sender: getPublicOtpSenderSummary(),
        cloudStorage: getCloudSyncStatus(),
      });
    } catch (err: any) {
      console.error('[OTP Sender Update Error]', err);
      return res.status(500).json({ error: 'OTP সেন্ডার সেটিংস সংরক্ষণ করা যায়নি।' });
    }
  });

  router.post('/otp-sender/test', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const channel = req.body?.channel === 'phone' ? 'phone' : 'email';
      const rawTarget = String(req.body?.target || '').trim();
      const testCode = '123456';

      if (channel === 'email') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawTarget.toLowerCase())) {
          return res.status(400).json({ error: 'টেস্ট ইমেইল পাঠানোর জন্য সঠিক ইমেইল লিখুন।' });
        }
        const outcome = await dispatchOtpEmail({
          to: rawTarget.toLowerCase(),
          otpCode: testCode,
          subject: 'Unknown Of Physics — Test OTP Verification',
          portalLabel: 'Unknown Of Physics · OTP Diagnostics',
          introText: 'আপনার Fixed Sender Email থেকে টেস্ট OTP পাঠানো হয়েছে:',
          throwOnProdSmtpFailure: false,
        });
        return res.json({
          ok: true,
          channel,
          deliveredVia: outcome.deliveredVia,
          fromTarget: outcome.fromTarget,
          previewCode: outcome.previewCode,
          errorDetail: outcome.errorDetail,
        });
      }

      const cleanPhone = normalizeAdminPhone(rawTarget);
      if (!isValidAdminPhone(cleanPhone)) {
        return res.status(400).json({ error: 'টেস্ট SMS পাঠানোর জন্য সঠিক মোবাইল নম্বর লিখুন।' });
      }
      const outcome = await dispatchOtpSms({
        toPhone: cleanPhone,
        otpCode: testCode,
        portalLabel: 'Unknown Of Physics Test',
        throwOnProdSmsFailure: false,
      });
      return res.json({
        ok: true,
        channel,
        deliveredVia: outcome.deliveredVia,
        fromTarget: outcome.fromTarget,
        previewCode: outcome.previewCode,
        errorDetail: outcome.errorDetail,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Test OTP পাঠানো যায়নি।' });
    }
  });

  return router;
}
