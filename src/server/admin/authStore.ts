import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getDataDir, notifyDataFileChanged, registerDataCacheReset } from '../storage/dataDir.ts';
import {
  dispatchOtpEmail,
  dispatchOtpSms,
  isEffectiveSmsConfigured,
  isEffectiveSmtpConfigured,
} from '../otp/senderConfig.ts';

export type AdminRole = 'FULL_ADMIN' | 'QR_SCANNER';

export interface AdminAccessAttempt {
  email: string;
  username: string;
  status: 'BLOCKED' | 'APPROVED';
  ip: string;
  reason: string;
  attemptCount: number;
  lastAttemptAt: string;
}

export interface AdminAuthConfig {
  username: string;
  passwordHash: string | null; // format: scrypt:<saltHex>:<derivedHex>
  adminEmail: string;
  adminPhone: string;
  approvedEmails: string[];
  adminRoles?: Record<string, AdminRole>;
  blockedEmails: string[];
  accessRequests: AdminAccessAttempt[];
  emailVerificationEnabled: boolean;
  phoneVerificationEnabled: boolean;
  defaultOtpChannel: 'email' | 'phone';
  updatedAt: string;
}

export interface VerifiedAdminSession {
  jti: string;
  username: string;
  email: string;
  name: string;
  role: AdminRole;
  exp: number;
}

interface PendingOtpChallenge {
  challengeId: string;
  username: string;
  email: string;
  channel: 'email' | 'phone';
  target: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

const DATA_DIR = getDataDir();
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');
const ADMIN_SECRET_FILE = path.join(DATA_DIR, '.admin-session-secret');
const ADMIN_OTP_FILE = path.join(DATA_DIR, '.admin-otp-challenges.json');

let cachedDiskAdminSecret: string | null = null;

function getSessionSecret(): string {
  const fromEnv =
    process.env.ADMIN_SESSION_SECRET?.trim() || process.env.MEDIA_TOKEN_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  if (cachedDiskAdminSecret) return cachedDiskAdminSecret;

  try {
    if (fs.existsSync(ADMIN_SECRET_FILE)) {
      const existing = fs.readFileSync(ADMIN_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        cachedDiskAdminSecret = existing;
        return cachedDiskAdminSecret;
      }
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(ADMIN_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    notifyDataFileChanged('.admin-session-secret');
    cachedDiskAdminSecret = generated;
    return cachedDiskAdminSecret;
  } catch {
    cachedDiskAdminSecret = crypto.randomBytes(32).toString('hex');
    return cachedDiskAdminSecret;
  }
}

let cachedConfig: AdminAuthConfig | null = null;
const revokedJtis = new Set<string>();

registerDataCacheReset(() => {
  cachedConfig = null;
  cachedDiskAdminSecret = null;
});

function loadPendingAdminChallenges(): Record<string, PendingOtpChallenge> {
  const now = Date.now();
  try {
    if (fs.existsSync(ADMIN_OTP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ADMIN_OTP_FILE, 'utf8')) as Record<
        string,
        PendingOtpChallenge
      >;
      const active: Record<string, PendingOtpChallenge> = {};
      if (parsed && typeof parsed === 'object') {
        for (const [id, ch] of Object.entries(parsed)) {
          if (ch && typeof ch.expiresAt === 'number' && now <= ch.expiresAt) {
            active[id] = ch;
          }
        }
      }
      return active;
    }
  } catch {
    // ignore corrupt OTP store
  }
  return {};
}

function savePendingAdminChallenges(map: Record<string, PendingOtpChallenge>): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${ADMIN_OTP_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(map), 'utf8');
    fs.renameSync(tmpFile, ADMIN_OTP_FILE);
    notifyDataFileChanged('.admin-otp-challenges.json');
  } catch (err) {
    console.warn('[AdminOTP] Failed saving challenge map:', err);
  }
}

// Brute-force protection per IP
const loginRateLimiter = new Map<
  string,
  { count: number; blockedUntil: number; windowStart: number }
>();

export function normalizeEmail(email: string | undefined | null): string {
  return String(email || '').trim().toLowerCase();
}

export function normalizeAdminPhone(phone: string | undefined | null): string {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+8801') && digits.length >= 14) {
    return digits.slice(3);
  }
  if (digits.startsWith('8801') && digits.length >= 13) {
    return digits.slice(2);
  }
  return digits.replace(/^\+/, '');
}

export function isValidAdminPhone(phone: string): boolean {
  const clean = normalizeAdminPhone(phone);
  return /^\d{10,15}$/.test(clean);
}

export function maskPhone(phone: string): string {
  const clean = normalizeAdminPhone(phone);
  if (clean.length < 6) return '***';
  return `${clean.slice(0, 3)}*****${clean.slice(-3)}`;
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginRateLimiter.get(ip);
  if (!entry) return { allowed: true, retryAfterSec: 0 };

  if (entry.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.blockedUntil - now) / 1000),
    };
  }

  if (now - entry.windowStart > 10 * 60_000) {
    loginRateLimiter.delete(ip);
    return { allowed: true, retryAfterSec: 0 };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedLoginAttempt(ip: string): void {
  const now = Date.now();
  const current = loginRateLimiter.get(ip);
  if (!current || now - current.windowStart > 10 * 60_000) {
    loginRateLimiter.set(ip, { count: 1, blockedUntil: 0, windowStart: now });
    return;
  }
  const nextCount = current.count + 1;
  current.count = nextCount;
  if (nextCount >= 6) {
    current.blockedUntil = now + 5 * 60_000;
  }
  loginRateLimiter.set(ip, current);
}

export function clearFailedLoginAttempts(ip: string): void {
  loginRateLimiter.delete(ip);
}

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordHash(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(plainPassword, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getPrimarySuperAdminEmail(cfg?: AdminAuthConfig): string {
  const target = cfg || loadAdminAuthConfig();
  return normalizeEmail(process.env.ADMIN_EMAIL?.trim() || target.adminEmail);
}

function normalizeConfigArrays(cfg: AdminAuthConfig): AdminAuthConfig {
  const primary = normalizeEmail(process.env.ADMIN_EMAIL?.trim() || cfg.adminEmail);
  const blockedSet = new Set(
    (Array.isArray(cfg.blockedEmails) ? cfg.blockedEmails : [])
      .map(normalizeEmail)
      .filter((e) => Boolean(e) && e !== primary)
  );
  const approvedSet = new Set(
    [cfg.adminEmail, primary, ...(Array.isArray(cfg.approvedEmails) ? cfg.approvedEmails : [])]
      .map(normalizeEmail)
      .filter((e) => Boolean(e) && !blockedSet.has(e))
  );
  if (primary) {
    approvedSet.add(primary);
  }
  const requests = Array.isArray(cfg.accessRequests)
    ? cfg.accessRequests
        .filter((r) => r && typeof r.email === 'string' && r.email.trim())
        .map((r) => ({
          ...r,
          email: normalizeEmail(r.email),
          status: (approvedSet.has(normalizeEmail(r.email)) ? 'APPROVED' : 'BLOCKED') as
            | 'APPROVED'
            | 'BLOCKED',
        }))
    : [];

  const rawRoles =
    cfg.adminRoles && typeof cfg.adminRoles === 'object' ? cfg.adminRoles : {};
  const adminRoles: Record<string, AdminRole> = {};
  for (const email of approvedSet) {
    if (email === primary) {
      adminRoles[email] = 'FULL_ADMIN';
    } else {
      const assigned = rawRoles[email];
      adminRoles[email] = assigned === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
    }
  }

  return {
    ...cfg,
    adminEmail: normalizeEmail(cfg.adminEmail) || primary,
    approvedEmails: Array.from(approvedSet),
    adminRoles,
    blockedEmails: Array.from(blockedSet),
    accessRequests: requests,
  };
}

export function loadAdminAuthConfig(): AdminAuthConfig {
  if (cachedConfig) return cachedConfig;

  const defaultEmail = normalizeEmail(process.env.ADMIN_EMAIL?.trim() || '');
  const defaultPhone = normalizeAdminPhone(process.env.ADMIN_PHONE?.trim() || '');
  const defaultUsername = process.env.ADMIN_USERNAME?.trim() || 'admin';

  try {
    if (fs.existsSync(ADMIN_AUTH_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(ADMIN_AUTH_FILE, 'utf8')
      ) as Partial<AdminAuthConfig>;
      const base: AdminAuthConfig = {
        username: parsed.username?.trim() || defaultUsername,
        passwordHash:
          typeof parsed.passwordHash === 'string' && parsed.passwordHash
            ? parsed.passwordHash
            : null,
        adminEmail: normalizeEmail(parsed.adminEmail) || defaultEmail,
        adminPhone: normalizeAdminPhone(parsed.adminPhone) || defaultPhone,
        approvedEmails: Array.isArray(parsed.approvedEmails)
          ? parsed.approvedEmails
          : defaultEmail
          ? [defaultEmail]
          : [],
        adminRoles:
          parsed.adminRoles && typeof parsed.adminRoles === 'object' ? parsed.adminRoles : {},
        blockedEmails: Array.isArray(parsed.blockedEmails) ? parsed.blockedEmails : [],
        accessRequests: Array.isArray(parsed.accessRequests) ? parsed.accessRequests : [],
        emailVerificationEnabled:
          typeof parsed.emailVerificationEnabled === 'boolean'
            ? parsed.emailVerificationEnabled
            : isSmtpConfigured(),
        phoneVerificationEnabled:
          typeof parsed.phoneVerificationEnabled === 'boolean'
            ? parsed.phoneVerificationEnabled
            : isSmsConfigured() && Boolean(normalizeAdminPhone(parsed.adminPhone) || defaultPhone),
        defaultOtpChannel: parsed.defaultOtpChannel === 'phone' ? 'phone' : 'email',
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
      cachedConfig = normalizeConfigArrays(base);
      return cachedConfig;
    }
  } catch {
    // ignore corrupt config and fall back
  }

  cachedConfig = normalizeConfigArrays({
    username: defaultUsername,
    passwordHash: null,
    adminEmail: defaultEmail,
    adminPhone: defaultPhone,
    approvedEmails: defaultEmail ? [defaultEmail] : [],
    adminRoles: defaultEmail ? { [defaultEmail]: 'FULL_ADMIN' } : {},
    blockedEmails: [],
    accessRequests: [],
    emailVerificationEnabled: isSmtpConfigured(),
    phoneVerificationEnabled: isSmsConfigured() && Boolean(defaultPhone),
    defaultOtpChannel: 'email',
    updatedAt: new Date().toISOString(),
  });
  return cachedConfig;
}

export function saveAdminAuthConfig(next: AdminAuthConfig): void {
  const normalized = normalizeConfigArrays(next);
  cachedConfig = normalized;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${ADMIN_AUTH_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(normalized, null, 2), 'utf8');
  fs.renameSync(tmpFile, ADMIN_AUTH_FILE);
  notifyDataFileChanged('admin-auth.json');
}

export function isAdminEmailBlocked(email: string): boolean {
  const clean = normalizeEmail(email);
  if (!clean) return true;
  const cfg = loadAdminAuthConfig();
  if (clean === getPrimarySuperAdminEmail(cfg)) return false;
  return cfg.blockedEmails.includes(clean);
}

export function isAdminEmailApproved(email: string): boolean {
  const clean = normalizeEmail(email);
  if (!clean) return false;
  const cfg = loadAdminAuthConfig();
  if (clean === getPrimarySuperAdminEmail(cfg)) return true;
  if (cfg.blockedEmails.includes(clean)) return false;
  return cfg.approvedEmails.includes(clean);
}

export function recordBlockedAdminAttempt(
  email: string,
  username: string,
  ip: string,
  reason: string
): void {
  const clean = normalizeEmail(email);
  if (!clean) return;
  const cfg = loadAdminAuthConfig();
  const primary = getPrimarySuperAdminEmail(cfg);
  if (clean === primary) return;

  const nowIso = new Date().toISOString();
  const nextBlocked = Array.from(new Set([...cfg.blockedEmails, clean]));
  const nextApproved = cfg.approvedEmails.filter((e) => e !== clean);

  const existingIdx = cfg.accessRequests.findIndex((r) => normalizeEmail(r.email) === clean);
  const nextRequests = [...cfg.accessRequests];
  if (existingIdx >= 0) {
    nextRequests[existingIdx] = {
      ...nextRequests[existingIdx],
      username: username || nextRequests[existingIdx].username,
      status: 'BLOCKED',
      ip,
      reason,
      attemptCount: (nextRequests[existingIdx].attemptCount || 1) + 1,
      lastAttemptAt: nowIso,
    };
  } else {
    nextRequests.unshift({
      email: clean,
      username: username || 'unknown',
      status: 'BLOCKED',
      ip,
      reason,
      attemptCount: 1,
      lastAttemptAt: nowIso,
    });
  }

  saveAdminAuthConfig({
    ...cfg,
    approvedEmails: nextApproved,
    blockedEmails: nextBlocked,
    accessRequests: nextRequests.slice(0, 100),
    updatedAt: nowIso,
  });
}

export function getAdminEmailRole(email: string, cfg?: AdminAuthConfig): AdminRole {
  const clean = normalizeEmail(email);
  const target = cfg || loadAdminAuthConfig();
  if (clean && clean === getPrimarySuperAdminEmail(target)) return 'FULL_ADMIN';
  const role = target.adminRoles?.[clean];
  return role === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
}

export function approveAdminEmail(
  email: string,
  role: AdminRole = 'FULL_ADMIN'
): AdminAuthConfig {
  const clean = normalizeEmail(email);
  const cfg = loadAdminAuthConfig();
  const primary = getPrimarySuperAdminEmail(cfg);
  const nowIso = new Date().toISOString();
  const effectiveRole: AdminRole =
    clean === primary ? 'FULL_ADMIN' : role === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';

  const nextApproved = Array.from(new Set([...cfg.approvedEmails, clean]));
  const nextBlocked = cfg.blockedEmails.filter((e) => e !== clean);
  const nextRoles: Record<string, AdminRole> = {
    ...(cfg.adminRoles || {}),
    [clean]: effectiveRole,
  };
  const nextRequests = cfg.accessRequests.map((r) =>
    normalizeEmail(r.email) === clean
      ? {
          ...r,
          status: 'APPROVED' as const,
          reason:
            effectiveRole === 'QR_SCANNER'
              ? 'Approved (QR Scanner Only)'
              : 'Approved by Administrator',
          lastAttemptAt: nowIso,
        }
      : r
  );

  const updated: AdminAuthConfig = {
    ...cfg,
    approvedEmails: nextApproved,
    adminRoles: nextRoles,
    blockedEmails: nextBlocked,
    accessRequests: nextRequests,
    updatedAt: nowIso,
  };
  saveAdminAuthConfig(updated);
  return loadAdminAuthConfig();
}

export function updateAdminEmailRole(
  email: string,
  role: AdminRole
): {
  ok: boolean;
  error?: string;
  config?: AdminAuthConfig;
} {
  const clean = normalizeEmail(email);
  const cfg = loadAdminAuthConfig();
  const primary = getPrimarySuperAdminEmail(cfg);

  if (clean === primary) {
    return { ok: false, error: 'প্রাথমিক সুপার অ্যাডমিন সর্বদা Full Admin হিসেবে থাকবেন।' };
  }
  if (!cfg.approvedEmails.includes(clean)) {
    return { ok: false, error: 'এই ইমেইলটি অনুমোদিত তালিকায় নেই।' };
  }

  const nextRole: AdminRole = role === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
  const updated: AdminAuthConfig = {
    ...cfg,
    adminRoles: {
      ...(cfg.adminRoles || {}),
      [clean]: nextRole,
    },
    updatedAt: new Date().toISOString(),
  };
  saveAdminAuthConfig(updated);
  return { ok: true, config: loadAdminAuthConfig() };
}

export function blockAdminEmail(email: string): {
  ok: boolean;
  error?: string;
  config?: AdminAuthConfig;
} {
  const clean = normalizeEmail(email);
  const cfg = loadAdminAuthConfig();
  const primary = getPrimarySuperAdminEmail(cfg);

  if (clean === primary) {
    return { ok: false, error: 'প্রাথমিক সুপার অ্যাডমিন ইমেইল ব্লক করা যাবে না।' };
  }

  const nowIso = new Date().toISOString();
  const nextApproved = cfg.approvedEmails.filter((e) => e !== clean);
  const nextBlocked = Array.from(new Set([...cfg.blockedEmails, clean]));

  const existingIdx = cfg.accessRequests.findIndex((r) => normalizeEmail(r.email) === clean);
  const nextRequests = [...cfg.accessRequests];
  if (existingIdx >= 0) {
    nextRequests[existingIdx] = {
      ...nextRequests[existingIdx],
      status: 'BLOCKED',
      reason: 'Blocked by Super Admin',
      lastAttemptAt: nowIso,
    };
  } else {
    nextRequests.unshift({
      email: clean,
      username: 'manual-block',
      status: 'BLOCKED',
      ip: 'admin-console',
      reason: 'Blocked by Super Admin',
      attemptCount: 1,
      lastAttemptAt: nowIso,
    });
  }

  const updated: AdminAuthConfig = {
    ...cfg,
    approvedEmails: nextApproved,
    blockedEmails: nextBlocked,
    accessRequests: nextRequests,
    updatedAt: nowIso,
  };
  saveAdminAuthConfig(updated);
  return { ok: true, config: loadAdminAuthConfig() };
}

export function removeAdminEmailEntry(email: string): {
  ok: boolean;
  error?: string;
  config?: AdminAuthConfig;
} {
  const clean = normalizeEmail(email);
  const cfg = loadAdminAuthConfig();
  const primary = getPrimarySuperAdminEmail(cfg);

  if (clean === primary) {
    return { ok: false, error: 'প্রাথমিক সুপার অ্যাডমিন ইমেইল রিমুভ করা যাবে না।' };
  }

  const updated: AdminAuthConfig = {
    ...cfg,
    approvedEmails: cfg.approvedEmails.filter((e) => e !== clean),
    blockedEmails: cfg.blockedEmails.filter((e) => e !== clean),
    accessRequests: cfg.accessRequests.filter((r) => normalizeEmail(r.email) !== clean),
    updatedAt: new Date().toISOString(),
  };
  saveAdminAuthConfig(updated);
  return { ok: true, config: loadAdminAuthConfig() };
}

export function isInitialSetupRequired(): boolean {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode && envPasscode.length > 0) return false;
  const cfg = loadAdminAuthConfig();
  return !cfg.passwordHash;
}

export function verifyAdminCredentials(usernameInput: string, passwordInput: string): boolean {
  const cfg = loadAdminAuthConfig();
  const envUsername = process.env.ADMIN_USERNAME?.trim() || cfg.username || 'admin';
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();

  const usernameMatches = timingSafeStringEqual(
    usernameInput.trim().toLowerCase(),
    envUsername.toLowerCase()
  );
  if (!usernameMatches) return false;

  // Configured env passcode always overrides claimed fallback hash
  if (envPasscode && envPasscode.length > 0) {
    return timingSafeStringEqual(passwordInput, envPasscode);
  }

  if (!cfg.passwordHash) return false;
  return verifyPasswordHash(passwordInput, cfg.passwordHash);
}

export function maskEmail(email: string): string {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

export function isSmtpConfigured(): boolean {
  return isEffectiveSmtpConfigured();
}

export function isSmsConfigured(): boolean {
  return isEffectiveSmsConfigured();
}

function hashOtp(challengeId: string, otp: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`${challengeId}:${otp}`)
    .digest('hex');
}

async function deliverAdminOtp(
  channel: 'email' | 'phone',
  target: string,
  otpCode: string,
  username: string
): Promise<{
  deliveredVia: 'SMTP' | 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
}> {
  if (channel === 'phone') {
    return dispatchOtpSms({
      toPhone: target,
      otpCode,
      portalLabel: 'Unknown Of Physics Admin',
      throwOnProdSmsFailure: true,
    });
  }

  return dispatchOtpEmail({
    to: target,
    otpCode,
    subject: 'Unknown Of Physics — Admin Login Verification Code',
    portalLabel: 'Unknown Of Physics · Admin Entrance',
    introText: `Use the 6-digit security code below to complete your administrator sign-in for ${username}:`,
    throwOnProdSmtpFailure: true,
  });
}

export async function createAdminOtpChallenge(params: {
  username: string;
  email: string;
  channel: 'email' | 'phone';
  phone?: string;
}): Promise<{
  challengeId: string;
  channel: 'email' | 'phone';
  maskedTarget: string;
  maskedEmail: string;
  fromTarget: string;
  expiresInSeconds: number;
  deliveredVia: 'SMTP' | 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  previewCode?: string;
}> {
  const cfg = loadAdminAuthConfig();
  const recipientEmail = normalizeEmail(
    params.email || process.env.ADMIN_EMAIL?.trim() || cfg.adminEmail
  );
  const channel: 'email' | 'phone' = params.channel === 'phone' ? 'phone' : 'email';
  const target =
    channel === 'phone'
      ? normalizeAdminPhone(params.phone || cfg.adminPhone || process.env.ADMIN_PHONE?.trim())
      : recipientEmail;

  const challengeId = crypto.randomBytes(16).toString('hex');
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const now = Date.now();

  const challenges = loadPendingAdminChallenges();
  challenges[challengeId] = {
    challengeId,
    username: params.username,
    email: recipientEmail,
    channel,
    target,
    otpHash: hashOtp(challengeId, otpCode),
    expiresAt: now + 5 * 60_000,
    attempts: 0,
    lastSentAt: now,
  };
  savePendingAdminChallenges(challenges);

  const delivery = await deliverAdminOtp(channel, target, otpCode, params.username);
  const maskedTarget = channel === 'phone' ? maskPhone(target) : maskEmail(target);

  return {
    challengeId,
    channel,
    maskedTarget,
    maskedEmail: maskedTarget,
    fromTarget: delivery.fromTarget,
    expiresInSeconds: 300,
    deliveredVia: delivery.deliveredVia,
    previewCode: delivery.previewCode,
  };
}

export async function createEmailOtpChallenge(
  username: string,
  targetEmail?: string
) {
  return createAdminOtpChallenge({
    username,
    email: targetEmail || '',
    channel: 'email',
  });
}

export async function resendAdminOtpChallenge(challengeId: string): Promise<{
  ok: boolean;
  error?: string;
  retryAfterSec?: number;
  channel?: 'email' | 'phone';
  maskedTarget?: string;
  maskedEmail?: string;
  fromTarget?: string;
  deliveredVia?: 'SMTP' | 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  previewCode?: string;
}> {
  const challenges = loadPendingAdminChallenges();
  const existing = challenges[challengeId];
  const now = Date.now();
  if (!existing || now > existing.expiresAt) {
    delete challenges[challengeId];
    savePendingAdminChallenges(challenges);
    return { ok: false, error: 'Verification session expired. Please sign in again.' };
  }

  if (!isAdminEmailApproved(existing.email) || isAdminEmailBlocked(existing.email)) {
    delete challenges[challengeId];
    savePendingAdminChallenges(challenges);
    return { ok: false, error: 'Admin email is blocked or no longer approved.' };
  }

  const sinceLast = Math.floor((now - existing.lastSentAt) / 1000);
  if (sinceLast < 20) {
    return {
      ok: false,
      error: `Please wait ${20 - sinceLast}s before requesting another code.`,
      retryAfterSec: 20 - sinceLast,
    };
  }

  const channel: 'email' | 'phone' = existing.channel === 'phone' ? 'phone' : 'email';
  const target = existing.target || existing.email;
  const newOtp = String(crypto.randomInt(100000, 1000000));
  existing.otpHash = hashOtp(challengeId, newOtp);
  existing.expiresAt = now + 5 * 60_000;
  existing.attempts = 0;
  existing.lastSentAt = now;
  challenges[challengeId] = existing;
  savePendingAdminChallenges(challenges);

  const delivery = await deliverAdminOtp(channel, target, newOtp, existing.username);
  const maskedTarget = channel === 'phone' ? maskPhone(target) : maskEmail(target);

  return {
    ok: true,
    channel,
    maskedTarget,
    maskedEmail: maskedTarget,
    fromTarget: delivery.fromTarget,
    deliveredVia: delivery.deliveredVia,
    previewCode: delivery.previewCode,
  };
}

export const resendEmailOtpChallenge = resendAdminOtpChallenge;

export function verifyAdminOtpChallenge(
  challengeId: string,
  codeInput: string
): { ok: true; username: string; email: string } | { ok: false; error: string } {
  const challenges = loadPendingAdminChallenges();
  const challenge = challenges[challengeId];
  const now = Date.now();
  if (!challenge) {
    return { ok: false, error: 'Verification challenge not found or already used.' };
  }
  if (!isAdminEmailApproved(challenge.email) || isAdminEmailBlocked(challenge.email)) {
    delete challenges[challengeId];
    savePendingAdminChallenges(challenges);
    return { ok: false, error: 'This admin email has been blocked or revoked.' };
  }
  if (now > challenge.expiresAt) {
    delete challenges[challengeId];
    savePendingAdminChallenges(challenges);
    return { ok: false, error: 'Verification code expired. Please sign in again.' };
  }
  if (challenge.attempts >= 5) {
    delete challenges[challengeId];
    savePendingAdminChallenges(challenges);
    return { ok: false, error: 'Too many invalid attempts. Please sign in again.' };
  }

  const cleanCode = String(codeInput || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    challenge.attempts += 1;
    challenges[challengeId] = challenge;
    savePendingAdminChallenges(challenges);
    return { ok: false, error: 'Please enter the 6-digit verification code.' };
  }

  const candidateHash = hashOtp(challengeId, cleanCode);
  if (!timingSafeStringEqual(candidateHash, challenge.otpHash)) {
    challenge.attempts += 1;
    challenges[challengeId] = challenge;
    savePendingAdminChallenges(challenges);
    const remaining = Math.max(0, 5 - challenge.attempts);
    return {
      ok: false,
      error:
        remaining > 0
          ? `Incorrect code. ${remaining} attempt(s) remaining.`
          : 'Too many invalid attempts. Please sign in again.',
    };
  }

  delete challenges[challengeId];
  savePendingAdminChallenges(challenges);
  return { ok: true, username: challenge.username, email: challenge.email };
}

export const verifyEmailOtpChallenge = verifyAdminOtpChallenge;

export function signAdminSessionToken(username: string, email: string): {
  token: string;
  session: VerifiedAdminSession;
} {
  const cleanEmail = normalizeEmail(email);
  const role = getAdminEmailRole(cleanEmail);
  const session: VerifiedAdminSession = {
    jti: crypto.randomBytes(12).toString('hex'),
    username,
    email: cleanEmail,
    name: role === 'QR_SCANNER' ? 'QR Scanner Staff' : 'Admin Panel',
    role,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
  };
  const encoded = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return { token: `${encoded}.${sig}`, session };
}

export function verifyAdminSessionToken(
  token: string | undefined | null
): VerifiedAdminSession | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  if (!timingSafeStringEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as VerifiedAdminSession;
    if (!parsed.exp || Date.now() / 1000 > parsed.exp) return null;
    if (revokedJtis.has(parsed.jti)) return null;
    // Immediately reject sessions whose email is blocked or removed from approved list
    if (!isAdminEmailApproved(parsed.email) || isAdminEmailBlocked(parsed.email)) {
      return null;
    }
    const resolvedRole = getAdminEmailRole(parsed.email);
    return {
      ...parsed,
      role: resolvedRole,
      name: resolvedRole === 'QR_SCANNER' ? 'QR Scanner Staff' : parsed.name || 'Admin Panel',
    };
  } catch {
    return null;
  }
}

export function revokeAdminSessionToken(token: string | undefined | null): void {
  const verified = verifyAdminSessionToken(token);
  if (verified) {
    revokedJtis.add(verified.jti);
  }
}
