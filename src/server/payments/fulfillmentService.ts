import {
  computeCourseExpiryDate,
  generateGroupJoinCode,
  generateId,
  getCourseFromCatalog,
  runAtomicTransaction,
  type PaymentDatabaseState,
} from './store.ts';
import type { Enrollment, PaymentOrder } from './types.ts';
import { broadcastNotification } from '../notifications/store.ts';

export interface FulfillmentGatewayInput {
  gatewayTransactionId: string;
  paidAmount: number;
  currency: string;
  bkashPaymentId?: string;
  sslTranId?: string;
  rawGatewayPayload?: Record<string, unknown>;
  source:
    | 'BKASH_EXECUTE'
    | 'BKASH_CALLBACK'
    | 'SSLCZ_IPN'
    | 'SSLCZ_SUCCESS'
    | 'FREE_COUPON'
    | 'AUTO_ENROLL'
    | 'INSTANT_BKASH'
    | 'INSTANT_NAGAD'
    | 'INSTANT_ATM_CARD'
    | 'INSTANT_BANK';
}

export interface FulfillmentResult {
  alreadyFulfilled: boolean;
  order: PaymentOrder;
  enrollment: Enrollment;
}

export interface RefundRevocationResult {
  alreadyRefunded: boolean;
  order: PaymentOrder;
  enrollment: Enrollment | null;
  reversedReferralCount: number;
}

/**
 * Reverses any credited referral bonuses tied to a refunded order inside the same transaction.
 */
export function reverseReferralOnRefund(
  state: PaymentDatabaseState,
  order: PaymentOrder,
  reason: string
): number {
  const now = new Date().toISOString();
  let reversedCount = 0;

  for (const reward of state.referralRewards) {
    if (reward.orderId === order.id && reward.status === 'CREDITED') {
      reward.status = 'REVERSED';
      reward.reversedAt = now;
      reward.reversalReason = reason;
      reversedCount += 1;

      state.auditLogs.push({
        id: generateId('aud'),
        orderId: order.id,
        userId: reward.referrerUserId,
        event: 'REFERRAL_REVERSED_ON_REFUND',
        details: {
          referralRewardId: reward.id,
          referredUserId: reward.referredUserId,
          amountBdt: reward.amountBdt,
          reason,
        },
        createdAt: now,
      });
    }
  }

  return reversedCount;
}

/**
 * Atomic, idempotent course enrollment fulfillment.
 * Safe against duplicate webhooks, simultaneous IPN + browser redirect, and delayed IPNs.
 */
export async function fulfillEnrollment(
  orderId: string,
  input: FulfillmentGatewayInput
): Promise<FulfillmentResult> {
  return runAtomicTransaction((state) => {
    const orderIdx = state.paymentOrders.findIndex((o) => o.id === orderId);
    if (orderIdx === -1) {
      throw new Error(`PaymentOrder not found: ${orderId}`);
    }

    const order = state.paymentOrders[orderIdx];
    const nowDate = new Date();
    const now = nowDate.toISOString();

    // 1. Idempotency check: if already fulfilled, ensure enrollment exists and return cleanly
    if (order.status === 'SUCCESS') {
      const existingEnrollment = state.enrollments.find(
        (e) => e.userId === order.userId && e.courseId === order.courseId
      );

      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        if (!existingEnrollment.groupJoinCode) {
          existingEnrollment.groupJoinCode = generateGroupJoinCode();
          existingEnrollment.groupVerificationStatus =
            existingEnrollment.groupVerificationStatus || 'PENDING';
        }
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: order.userId,
          event: 'DUPLICATE_FULFILLMENT_IGNORED',
          details: {
            source: input.source,
            gatewayTransactionId: input.gatewayTransactionId,
          },
          createdAt: now,
        });

        return {
          alreadyFulfilled: true,
          order,
          enrollment: existingEnrollment,
        };
      }
    }

    // 2. Reject refunded terminal orders
    if (order.status === 'REFUNDED') {
      throw new Error(`Cannot fulfill refunded order: ${order.id}`);
    }

    // 3. Verify currency & paid amount match server order amount (prevent tampering)
    if (input.currency.toUpperCase() !== 'BDT') {
      order.status = 'FAILED';
      order.updatedAt = now;
      state.auditLogs.push({
        id: generateId('aud'),
        orderId: order.id,
        userId: order.userId,
        event: 'CURRENCY_MISMATCH',
        details: { expected: 'BDT', received: input.currency, source: input.source },
        createdAt: now,
      });
      throw new Error(`Invalid currency: expected BDT, got ${input.currency}`);
    }

    if (Math.abs(Number(input.paidAmount) - Number(order.amount)) > 0.01) {
      order.status = 'FAILED';
      order.updatedAt = now;
      state.auditLogs.push({
        id: generateId('aud'),
        orderId: order.id,
        userId: order.userId,
        event: 'AMOUNT_MISMATCH',
        details: {
          expected: order.amount,
          received: input.paidAmount,
          source: input.source,
        },
        createdAt: now,
      });
      throw new Error(
        `Amount mismatch: expected ৳${order.amount}, received ৳${input.paidAmount}`
      );
    }

    // 4. Update PaymentOrder to SUCCESS atomically
    order.status = 'SUCCESS';
    order.gatewayTransactionId = input.gatewayTransactionId;
    if (input.bkashPaymentId) order.bkashPaymentId = input.bkashPaymentId;
    if (input.sslTranId) order.sslTranId = input.sslTranId;
    order.metadata = {
      ...order.metadata,
      fulfilledVia: input.source,
      gatewayResponse: input.rawGatewayPayload || {},
    };
    order.updatedAt = now;

    // 5. Compute expiry from Course configuration & upsert Enrollment
    const courseRecord = getCourseFromCatalog(
      order.courseId,
      order.courseTitle,
      order.amount
    );
    const computedExpiresAt = computeCourseExpiryDate(courseRecord, nowDate);

    const existingIdx = state.enrollments.findIndex(
      (e) => e.userId === order.userId && e.courseId === order.courseId
    );

    let enrollment: Enrollment;
    if (existingIdx !== -1) {
      const existing = state.enrollments[existingIdx];
      existing.status = 'ACTIVE';
      existing.orderId = order.id;
      existing.enrolledAt = now;
      existing.expiresAt = computedExpiresAt;
      existing.revokedAt = null;
      existing.revocationReason = null;
      existing.accessTokenVersion = (existing.accessTokenVersion || 1) + 1;
      existing.groupJoinCode = existing.groupJoinCode || generateGroupJoinCode();
      existing.groupVerificationStatus = existing.groupVerificationStatus || 'PENDING';
      enrollment = existing;
    } else {
      enrollment = {
        id: generateId('enr'),
        userId: order.userId,
        courseId: order.courseId,
        orderId: order.id,
        enrolledAt: now,
        expiresAt: computedExpiresAt,
        revokedAt: null,
        revocationReason: null,
        accessTokenVersion: 1,
        status: 'ACTIVE',
        groupJoinCode: generateGroupJoinCode(),
        groupVerificationStatus: 'PENDING',
      };
      state.enrollments.push(enrollment);
    }

    // 6. Record audit log
    state.auditLogs.push({
      id: generateId('aud'),
      orderId: order.id,
      userId: order.userId,
      event: 'ENROLLMENT_FULFILLED',
      details: {
        gateway: order.gateway,
        gatewayTransactionId: input.gatewayTransactionId,
        amount: order.amount,
        source: input.source,
        enrollmentId: enrollment.id,
        expiresAt: computedExpiresAt,
        groupJoinCode: enrollment.groupJoinCode,
      },
      createdAt: now,
    });

    broadcastNotification({
      type: 'ANNOUNCEMENT',
      title: `কোর্স ও গ্রুপ অ্যাক্সেস OTP: ${enrollment.groupJoinCode}`,
      message: `${order.courseTitle} কোর্সে আপনার এনরোলমেন্ট সম্পন্ন হয়েছে। প্রাইভেট FB/Telegram গ্রুপে জয়েন করতে আপনার OTP কোড: ${enrollment.groupJoinCode}`,
      courseId: order.courseId,
      courseTitle: order.courseTitle,
      targetUserId: order.userId,
      link: `/course/${encodeURIComponent(order.courseId)}`,
      dedupeKey: `enroll-otp:${enrollment.id}:${enrollment.groupJoinCode}`,
    });

    return {
      alreadyFulfilled: false,
      order,
      enrollment,
    };
  });
}

/**
 * Atomically marks a PaymentOrder REFUNDED, revokes the associated Enrollment,
 * rotates accessTokenVersion to invalidate signed media tokens, and reverses referrals.
 */
export async function refundOrderAndRevokeAccess(
  orderId: string,
  reason: string = 'Order refunded'
): Promise<RefundRevocationResult> {
  return runAtomicTransaction((state) => {
    const order = state.paymentOrders.find((o) => o.id === orderId);
    if (!order) {
      throw new Error(`PaymentOrder not found: ${orderId}`);
    }

    const now = new Date().toISOString();
    const cleanReason = reason.trim() || 'পেমেন্ট রিফান্ড করা হয়েছে';

    if (order.status === 'REFUNDED') {
      const existingEnrollment =
        state.enrollments.find(
          (e) => e.orderId === order.id || (e.userId === order.userId && e.courseId === order.courseId)
        ) || null;
      return {
        alreadyRefunded: true,
        order,
        enrollment: existingEnrollment,
        reversedReferralCount: 0,
      };
    }

    order.status = 'REFUNDED';
    order.updatedAt = now;
    order.metadata = {
      ...order.metadata,
      refundReason: cleanReason,
      refundedAt: now,
    };

    const enrollment =
      state.enrollments.find(
        (e) =>
          e.orderId === order.id ||
          (e.userId === order.userId && e.courseId === order.courseId)
      ) || null;

    if (enrollment) {
      enrollment.status = 'REFUNDED';
      enrollment.revokedAt = now;
      enrollment.revocationReason = cleanReason;
      enrollment.accessTokenVersion = (enrollment.accessTokenVersion || 1) + 1;
    }

    const reversedReferralCount = reverseReferralOnRefund(state, order, cleanReason);

    state.auditLogs.push({
      id: generateId('aud'),
      orderId: order.id,
      userId: order.userId,
      event: 'ORDER_REFUNDED_ACCESS_REVOKED',
      details: {
        reason: cleanReason,
        enrollmentId: enrollment?.id || null,
        reversedReferralCount,
      },
      createdAt: now,
    });

    return {
      alreadyRefunded: false,
      order,
      enrollment,
      reversedReferralCount,
    };
  });
}

export async function markOrderFailedOrCancelled(
  orderId: string,
  status: 'FAILED' | 'CANCELLED',
  reason: string,
  rawPayload?: Record<string, unknown>
): Promise<PaymentOrder | null> {
  return runAtomicTransaction((state) => {
    const order = state.paymentOrders.find((o) => o.id === orderId);
    if (!order) return null;

    // Never downgrade an already-succeeded or refunded order
    if (order.status === 'SUCCESS' || order.status === 'REFUNDED') {
      state.auditLogs.push({
        id: generateId('aud'),
        orderId: order.id,
        userId: order.userId,
        event: 'LATE_FAILURE_IGNORED',
        details: { attemptedStatus: status, reason },
        createdAt: new Date().toISOString(),
      });
      return order;
    }

    order.status = status;
    order.updatedAt = new Date().toISOString();
    order.metadata = {
      ...order.metadata,
      failureReason: reason,
      gatewayFailurePayload: rawPayload || {},
    };

    state.auditLogs.push({
      id: generateId('aud'),
      orderId: order.id,
      userId: order.userId,
      event: `PAYMENT_${status}`,
      details: { reason, rawPayload: rawPayload || {} },
      createdAt: order.updatedAt,
    });

    return order;
  });
}
