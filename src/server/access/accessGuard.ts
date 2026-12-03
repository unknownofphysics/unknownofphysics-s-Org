import crypto from 'node:crypto';
import {
  generateId,
  getEnrollmentByUserAndCourse,
  runAtomicTransaction,
} from '../payments/store.ts';
import type { Enrollment } from '../payments/types.ts';

export type AccessDenialReason =
  | 'UNAUTHENTICATED'
  | 'NOT_ENROLLED'
  | 'EXPIRED'
  | 'REFUNDED'
  | 'REVOKED';

export interface CourseAccessResult {
  allowed: boolean;
  reason: 'ACTIVE' | AccessDenialReason;
  httpStatus: 200 | 401 | 403;
  message: string;
  enrollment: Enrollment | null;
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getMediaSigningSecret(): string {
  const configured = process.env.MEDIA_TOKEN_SECRET?.trim();
  return configured && configured.length >= 16
    ? configured
    : EPHEMERAL_FALLBACK_SECRET;
}

export interface SignedMediaPayload {
  userId: string;
  courseId: string;
  resourceType: 'lesson' | 'material' | 'extra';
  resourceId: string;
  tokenVersion: number;
  exp: number;
}

export function signMediaAccessToken(
  payload: Omit<SignedMediaPayload, 'exp'>,
  ttlSeconds: number = 300
): string {
  const fullPayload: SignedMediaPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getMediaSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyMediaAccessToken(token: string): SignedMediaPayload | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getMediaSigningSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SignedMediaPayload;
    if (!parsed.exp || Date.now() / 1000 > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Single Source of Truth Access Guard for all course modules, private streams, and PDFs.
 * Automatically transitions expired ACTIVE enrollments to EXPIRED idempotently.
 */
export async function verifyCourseAccess(
  userId: string | undefined | null,
  courseId: string
): Promise<CourseAccessResult> {
  const cleanUserId = (userId || '').trim();
  if (!cleanUserId) {
    return {
      allowed: false,
      reason: 'UNAUTHENTICATED',
      httpStatus: 401,
      message: 'অনুগ্রহ করে প্রথমে লগইন করুন।',
      enrollment: null,
    };
  }

  const enrollment = getEnrollmentByUserAndCourse(cleanUserId, courseId);
  if (!enrollment) {
    return {
      allowed: false,
      reason: 'NOT_ENROLLED',
      httpStatus: 403,
      message: 'এই কোর্সে আপনার কোনো এনরোলমেন্ট পাওয়া যায়নি।',
      enrollment: null,
    };
  }

  if (enrollment.status === 'REFUNDED') {
    return {
      allowed: false,
      reason: 'REFUNDED',
      httpStatus: 403,
      message: 'এই কোর্সটির পেমেন্ট রিফান্ড করা হয়েছে।',
      enrollment,
    };
  }

  if (enrollment.status === 'REVOKED') {
    return {
      allowed: false,
      reason: 'REVOKED',
      httpStatus: 403,
      message: 'এই কোর্সের অ্যাক্সেস বাতিল করা হয়েছে।',
      enrollment,
    };
  }

  if (enrollment.status === 'EXPIRED') {
    return {
      allowed: false,
      reason: 'EXPIRED',
      httpStatus: 403,
      message: 'এই কোর্সটির মেয়াদ শেষ হয়েছে।',
      enrollment,
    };
  }

  // Lazy expiration enforcement inside Single Source of Truth guard
  if (
    enrollment.status === 'ACTIVE' &&
    enrollment.expiresAt !== null &&
    new Date() >= new Date(enrollment.expiresAt)
  ) {
    const expiredEnrollment = await runAtomicTransaction((state) => {
      const target = state.enrollments.find(
        (e) => e.userId === cleanUserId && e.courseId === courseId
      );
      if (!target) return null;

      if (
        target.status === 'ACTIVE' &&
        target.expiresAt !== null &&
        new Date() >= new Date(target.expiresAt)
      ) {
        const now = new Date().toISOString();
        target.status = 'EXPIRED';
        target.revokedAt = now;
        target.revocationReason = 'Course access duration expired';
        target.accessTokenVersion = (target.accessTokenVersion || 1) + 1;
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: target.orderId,
          userId: target.userId,
          event: 'ENROLLMENT_AUTO_EXPIRED',
          details: {
            courseId,
            expiresAt: target.expiresAt,
          },
          createdAt: now,
        });
      }
      return target;
    });

    return {
      allowed: false,
      reason: 'EXPIRED',
      httpStatus: 403,
      message: 'এই কোর্সটির মেয়াদ শেষ হয়েছে।',
      enrollment: expiredEnrollment || { ...enrollment, status: 'EXPIRED' },
    };
  }

  return {
    allowed: true,
    reason: 'ACTIVE',
    httpStatus: 200,
    message: 'Access granted',
    enrollment,
  };
}

/**
 * Batch cron helper: transitions all expired ACTIVE enrollments to EXPIRED atomically.
 */
export async function expireDueEnrollmentsBatch(): Promise<{
  expiredCount: number;
  expiredEnrollmentIds: string[];
}> {
  return runAtomicTransaction((state) => {
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const expiredIds: string[] = [];

    for (const enr of state.enrollments) {
      if (
        enr.status === 'ACTIVE' &&
        enr.expiresAt !== null &&
        nowDate >= new Date(enr.expiresAt)
      ) {
        enr.status = 'EXPIRED';
        enr.revokedAt = now;
        enr.revocationReason = 'Batch expiration job';
        enr.accessTokenVersion = (enr.accessTokenVersion || 1) + 1;
        expiredIds.push(enr.id);

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: enr.userId,
          event: 'ENROLLMENT_BATCH_EXPIRED',
          details: {
            courseId: enr.courseId,
            expiresAt: enr.expiresAt,
          },
          createdAt: now,
        });
      }
    }

    return {
      expiredCount: expiredIds.length,
      expiredEnrollmentIds: expiredIds,
    };
  });
}
