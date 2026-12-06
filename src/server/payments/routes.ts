import express, { type Request, type Response } from 'express';
import {
  calculatePromoPricing,
  computeCourseExpiryDate,
  deleteCouponRule,
  generateGroupJoinCode,
  generateId,
  getAllUserEnrollments,
  getCouponsState,
  getCourseFromCatalog,
  getEnrollmentByUserAndCourse,
  getOrderAuditLogs,
  getOrderByBkashPaymentId,
  getOrderById,
  getOrderBySslTranId,
  getUserEnrollments,
  listAllEnrollments,
  listAllOrders,
  runAtomicTransaction,
  setCouponsGlobalEnabled,
  toggleCouponRule,
  upsertCouponRule,
} from './store.ts';
import { extractAdminToken, requireFullAdminAuth } from '../admin/authRoutes.ts';
import { verifyAdminSessionToken } from '../admin/authStore.ts';
import {
  fulfillEnrollment,
  markOrderFailedOrCancelled,
  refundOrderAndRevokeAccess,
} from './fulfillmentService.ts';
import { verifyCourseAccess } from '../access/accessGuard.ts';
import {
  createBkashPayment,
  executeBkashPayment,
  grantBkashToken,
} from './bkashService.ts';
import {
  initSslCommerzSession,
  validateSslCommerzPayment,
} from './sslcommerzService.ts';
import type { Enrollment, PaymentOrder } from './types.ts';
import { broadcastNotification } from '../notifications/store.ts';
import { deleteStudentProgress, wipeAllProgress } from '../courses/routes.ts';
import {
  deleteStudentExamSubmissions,
  wipeAllExamSubmissions,
} from '../exams/store.ts';
import {
  deleteStudentAccountById,
  findStudentById,
  wipeAllStudentAccounts,
} from '../students/authStore.ts';
import {
  createGatewayPaymentChallenge,
  resendGatewayPaymentChallenge,
  verifyAndConsumeGatewayChallenge,
  type PaymentChannel,
} from './gatewayChallengeService.ts';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAppOrigin(req: Request): string {
  if (process.env.APP_URL?.trim()) {
    return process.env.APP_URL.trim().replace(/\/+$/, '');
  }
  const forwardedProto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export function createPaymentsRouter() {
  const router = express.Router();
  router.use(express.urlencoded({ extended: true }));

  // 1. Validate Promo Code (Server-side calculation)
  router.post('/validate-promo', (req: Request, res: Response) => {
    const { courseId, promoCode, fallbackTitle, fallbackPriceBdt } = req.body || {};
    if (!courseId || typeof courseId !== 'string') {
      return res.status(400).json({ error: 'courseId is required' });
    }

    const course = getCourseFromCatalog(
      courseId,
      typeof fallbackTitle === 'string' ? fallbackTitle : undefined,
      typeof fallbackPriceBdt === 'number' ? fallbackPriceBdt : undefined
    );

    if (!course) {
      return res.status(404).json({ error: 'Course not found' });
    }

    const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);
    return res.json({
      courseId: course.id,
      courseTitle: course.title,
      ...pricing,
    });
  });

  // 1b. Fetch Coupon Configuration (public active coupons or full admin list when authenticated)
  router.get('/coupons', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const state = getCouponsState();
    const token = extractAdminToken(req);
    const adminSession = verifyAdminSessionToken(token);
    const isVerifiedAdmin = adminSession?.role === 'FULL_ADMIN';
    const requestedCourseId =
      typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';

    if (isVerifiedAdmin) {
      return res.json({
        couponsEnabled: state.couponsEnabled,
        coupons: state.coupons,
      });
    }

    const filteredPublic = state.couponsEnabled
      ? state.coupons.filter((c) => {
          if (!c.isActive) return false;
          if (c.appliesTo === 'BOOKS') return false;
          if (!Array.isArray(c.courseIds) || c.courseIds.length === 0) return true;
          return requestedCourseId ? c.courseIds.includes(requestedCourseId) : false;
        })
      : [];

    return res.json({
      couponsEnabled: state.couponsEnabled,
      coupons: filteredPublic,
    });
  });

  // 1c. Admin: Global ON/OFF toggle for coupon system
  router.post('/coupons/global-toggle', requireFullAdminAuth, (req: Request, res: Response) => {
    const enabled = Boolean(req.body?.enabled);
    const updated = setCouponsGlobalEnabled(enabled);
    return res.json({
      saved: true,
      couponsEnabled: updated.couponsEnabled,
      coupons: updated.coupons,
    });
  });

  // 1d. Admin: Create or update custom coupon with % discount & course/book scope
  router.post('/coupons', requireFullAdminAuth, (req: Request, res: Response) => {
    try {
      const {
        id,
        code,
        discountType,
        discountValue,
        maxDiscountBdt,
        appliesTo,
        courseIds,
        bookIds,
        label,
        isActive,
      } = req.body || {};
      const coupon = upsertCouponRule({
        id: typeof id === 'string' ? id : undefined,
        code: String(code || ''),
        discountType: discountType === 'FIXED' ? 'FIXED' : 'PERCENT',
        discountValue: Number(discountValue),
        maxDiscountBdt:
          maxDiscountBdt !== null && maxDiscountBdt !== undefined && maxDiscountBdt !== ''
            ? Number(maxDiscountBdt)
            : null,
        appliesTo:
          appliesTo === 'COURSES' || appliesTo === 'BOOKS' ? appliesTo : 'ALL',
        courseIds: Array.isArray(courseIds) ? courseIds : undefined,
        bookIds: Array.isArray(bookIds) ? bookIds : undefined,
        label: typeof label === 'string' ? label : undefined,
        isActive: typeof isActive === 'boolean' ? isActive : true,
      });
      return res.json({ saved: true, coupon, state: getCouponsState() });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'কুপন সংরক্ষণ করা যায়নি।' });
    }
  });

  // 1e. Admin: Toggle individual coupon ON/OFF or adjust % or scope
  router.patch('/coupons/:id/toggle', requireFullAdminAuth, (req: Request, res: Response) => {
    const updated = toggleCouponRule(req.params.id, {
      isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
      discountValue:
        typeof req.body?.discountValue === 'number' ? req.body.discountValue : undefined,
      appliesTo:
        req.body?.appliesTo === 'ALL' ||
        req.body?.appliesTo === 'COURSES' ||
        req.body?.appliesTo === 'BOOKS'
          ? req.body.appliesTo
          : undefined,
      courseIds: Array.isArray(req.body?.courseIds) ? req.body.courseIds : undefined,
      bookIds: Array.isArray(req.body?.bookIds) ? req.body.bookIds : undefined,
    });
    if (!updated) {
      return res.status(404).json({ error: 'কুপন খুঁজে পাওয়া যায়নি।' });
    }
    return res.json({ updated: true, coupon: updated, state: getCouponsState() });
  });

  // 1f. Admin: Delete coupon
  router.delete('/coupons/:id', requireFullAdminAuth, (req: Request, res: Response) => {
    const deleted = deleteCouponRule(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'কুপন খুঁজে পাওয়া যায়নি।' });
    }
    return res.json({ deleted: true, state: getCouponsState() });
  });

  async function ensureJoinCodesForEnrollments(list: Enrollment[]): Promise<void> {
    const missingIds = list.filter((e) => !e.groupJoinCode).map((e) => e.id);
    if (missingIds.length === 0) return;
    await runAtomicTransaction((state) => {
      for (const id of missingIds) {
        const target = state.enrollments.find((e) => e.id === id);
        if (target && !target.groupJoinCode) {
          target.groupJoinCode = generateGroupJoinCode();
          target.groupVerificationStatus = target.groupVerificationStatus || 'PENDING';
        }
      }
    });
  }

  function enrichEnrollmentRecord(enr: Enrollment, ordersPool?: PaymentOrder[]) {
    const course = getCourseFromCatalog(enr.courseId);
    const matchedOrder =
      (enr.orderId ? getOrderById(enr.orderId) : null) ||
      ordersPool?.find((o) => o.id === enr.orderId || (o.userId === enr.userId && o.courseId === enr.courseId && o.status === 'SUCCESS')) ||
      null;
    return {
      ...enr,
      groupJoinCode: enr.groupJoinCode || '',
      groupVerificationStatus: enr.groupVerificationStatus || 'PENDING',
      courseTitle: matchedOrder?.courseTitle || course?.title || enr.courseId,
      fbGroupUrl: course?.fbGroupUrl || '',
      telegramGroupUrl: course?.telegramGroupUrl || '',
      amountPaidBdt: matchedOrder?.amount ?? course?.priceBdt ?? 0,
      gateway: matchedOrder?.gateway || 'AUTO',
      transactionId: matchedOrder?.gatewayTransactionId || matchedOrder?.id || enr.orderId || enr.id,
    };
  }

  // 2. Fetch real-time Order + Enrollment status (used by /payment/success & /payment/fail)
  router.get('/orders/:orderId', async (req: Request, res: Response) => {
    const { orderId } = req.params;
    const order = getOrderById(orderId);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    let enrollment = getEnrollmentByUserAndCourse(order.userId, order.courseId);
    if (enrollment) {
      await ensureJoinCodesForEnrollments([enrollment]);
      enrollment = getEnrollmentByUserAndCourse(order.userId, order.courseId);
    }
    const auditLogs = getOrderAuditLogs(order.id);

    return res.json({
      order,
      enrollment: enrollment ? enrichEnrollmentRecord(enrollment, [order]) : null,
      auditLogs,
    });
  });

  // 3. List enrollments for a user (supports includeAll=true for dashboard badges)
  router.get('/enrollments', async (req: Request, res: Response) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId : '';
    const includeAll = req.query.includeAll === 'true' || req.query.includeAll === '1';
    if (!userId) {
      return res.status(400).json({ error: 'userId query param is required' });
    }

    // Lazily verify any active enrollments with passed expiresAt so status is always fresh
    const allCurrent = getAllUserEnrollments(userId);
    for (const enr of allCurrent) {
      if (enr.status === 'ACTIVE' && enr.expiresAt && new Date() >= new Date(enr.expiresAt)) {
        await verifyCourseAccess(userId, enr.courseId);
      }
    }
    await ensureJoinCodesForEnrollments(allCurrent);

    const userOrders = listAllOrders(userId);
    const list = includeAll ? getAllUserEnrollments(userId) : getUserEnrollments(userId);

    return res.json({
      enrollments: list.map((e) => enrichEnrollmentRecord(e, userOrders)),
      orders: includeAll ? userOrders : undefined,
    });
  });

  // 3b. Single Source of Truth course access check endpoint
  router.get('/access/:courseId', async (req: Request, res: Response) => {
    const { courseId } = req.params;
    const userId = typeof req.query.userId === 'string' ? req.query.userId : '';
    const access = await verifyCourseAccess(userId, courseId);
    return res
      .status(access.httpStatus)
      .setHeader('Cache-Control', 'no-store, private')
      .json(access);
  });

  // 3c. List payment orders (admin for all orders, or scoped to specific userId)
  router.get('/orders', (req: Request, res: Response) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const token = extractAdminToken(req);
    const adminSession = verifyAdminSessionToken(token);
    const isVerifiedAdmin = adminSession?.role === 'FULL_ADMIN';
    if (!userId && !isVerifiedAdmin) {
      return res.status(401).json({ error: 'Unauthorized: Full Admin authentication required' });
    }
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ orders: listAllOrders(userId || undefined) });
  });

  // 3d. Refund payment order & immediately revoke course access + reverse referrals (Admin only)
  router.post('/orders/:orderId/refund', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const { orderId } = req.params;
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim()
          : 'পেমেন্ট রিফান্ড করা হয়েছে';
      const result = await refundOrderAndRevokeAccess(orderId, reason);
      return res.json({
        refunded: true,
        ...result,
      });
    } catch (err: any) {
      return res.status(404).json({
        error: err?.message || 'Failed to refund order',
      });
    }
  });

  // 3e. Delete a student and all server-side enrollments, orders, progress, and exam submissions
  router.delete('/students/:userId', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const cleanUserId = String(req.params.userId || '').trim();
      if (!cleanUserId) {
        return res.status(400).json({ error: 'userId is required' });
      }

      const paymentStats = await runAtomicTransaction((state) => {
        const prevOrders = state.paymentOrders.length;
        const prevEnrollments = state.enrollments.length;
        state.paymentOrders = state.paymentOrders.filter((o) => o.userId !== cleanUserId);
        state.enrollments = state.enrollments.filter((e) => e.userId !== cleanUserId);
        state.referralRewards = state.referralRewards.filter(
          (r) => r.referrerUserId !== cleanUserId && r.referredUserId !== cleanUserId
        );
        state.auditLogs = state.auditLogs.filter((l) => l.userId !== cleanUserId);
        return {
          removedOrders: prevOrders - state.paymentOrders.length,
          removedEnrollments: prevEnrollments - state.enrollments.length,
        };
      });

      const removedProgress = deleteStudentProgress(cleanUserId);
      const removedSubmissions = await deleteStudentExamSubmissions(cleanUserId);
      const removedAccount = await deleteStudentAccountById(cleanUserId);

      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        deleted: true,
        userId: cleanUserId,
        ...paymentStats,
        removedProgress,
        removedSubmissions,
        removedAccount,
      });
    } catch (err) {
      console.error('[Delete Student Error]', err);
      return res.status(500).json({ error: 'Failed to delete student records' });
    }
  });

  // 3f. Wipe all student records across payments, progress, and exam submissions
  router.post('/students/wipe-all', requireFullAdminAuth, async (_req: Request, res: Response) => {
    try {
      await runAtomicTransaction((state) => {
        state.paymentOrders = [];
        state.enrollments = [];
        state.referralRewards = [];
        state.auditLogs = [];
      });
      wipeAllProgress();
      await wipeAllExamSubmissions();
      await wipeAllStudentAccounts();
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({ wiped: true });
    } catch (err) {
      console.error('[Wipe Students Error]', err);
      return res.status(500).json({ error: 'Failed to wipe student records' });
    }
  });

  // 4. Instant automatic enrollment activation (ONLY for free courses or verified admin manual activation)
  router.post('/enroll-activate', async (req: Request, res: Response) => {
    try {
      const { userId, courseId, mode, courseTitle, priceBdt } = req.body || {};
      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId and courseId are required' });
      }

      if (mode === 'ADMIN_MANUAL') {
        const token = extractAdminToken(req);
        const adminSession = verifyAdminSessionToken(token);
        if (!adminSession || adminSession.role !== 'FULL_ADMIN') {
          return res.status(403).json({ error: 'Unauthorized: Valid Full Admin session required' });
        }
      }

      const course = getCourseFromCatalog(
        String(courseId),
        typeof courseTitle === 'string' ? courseTitle : undefined,
        typeof priceBdt === 'number' ? priceBdt : 0
      );

      const authoritativePrice = course?.priceBdt ?? Math.max(0, Number(priceBdt) || 0);
      if (mode !== 'ADMIN_MANUAL' && authoritativePrice > 0) {
        return res.status(403).json({
          error: 'পেইড কোর্সে অ্যাক্সেস পেতে পেমেন্ট সম্পন্ন করতে হবে। পেমেন্ট ছাড়া এনরোল করা যাবে না।',
        });
      }

      const nowDate = new Date();
      const now = nowDate.toISOString();
      const expiresAt = computeCourseExpiryDate(course, nowDate);
      const resolvedTitle = course?.title || String(courseTitle || 'Course');
      const resolvedAmount = authoritativePrice;

      const result = await runAtomicTransaction((state) => {
        const orderId = generateId(mode === 'ADMIN_MANUAL' ? 'man' : 'free');

        const order: PaymentOrder = {
          id: orderId,
          userId: String(userId),
          courseId: String(courseId),
          courseSlug: String(courseId),
          courseTitle: resolvedTitle,
          amount: resolvedAmount,
          gateway: 'AUTO',
          status: 'SUCCESS',
          gatewayTransactionId: `FREE_${orderId}`,
          bkashPaymentId: null,
          sslTranId: null,
          promoCodeDiscount: 0,
          metadata: {
            mode: mode || 'FREE',
            autoApproved: true,
          },
          createdAt: now,
          updatedAt: now,
        };
        state.paymentOrders.push(order);

        const existing = state.enrollments.find(
          (e) => e.userId === userId && e.courseId === courseId
        );
        let enrollment: Enrollment;
        if (existing) {
          existing.status = 'ACTIVE';
          existing.orderId = order.id;
          existing.enrolledAt = now;
          existing.expiresAt = expiresAt;
          existing.revokedAt = null;
          existing.revocationReason = null;
          existing.accessTokenVersion = (existing.accessTokenVersion || 1) + 1;
          existing.groupJoinCode = existing.groupJoinCode || generateGroupJoinCode();
          existing.groupVerificationStatus = existing.groupVerificationStatus || 'PENDING';
          enrollment = existing;
        } else {
          enrollment = {
            id: generateId('enr'),
            userId: String(userId),
            courseId: String(courseId),
            orderId: order.id,
            enrolledAt: now,
            expiresAt,
            revokedAt: null,
            revocationReason: null,
            accessTokenVersion: 1,
            status: 'ACTIVE' as const,
            groupJoinCode: generateGroupJoinCode(),
            groupVerificationStatus: 'PENDING',
          };
          state.enrollments.push(enrollment);
        }

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: String(userId),
          event: 'AUTO_ENROLLMENT_ACTIVATED',
          details: {
            courseId,
            mode: mode || 'FREE',
            expiresAt,
            groupJoinCode: enrollment.groupJoinCode,
          },
          createdAt: now,
        });

        broadcastNotification({
          type: 'ANNOUNCEMENT',
          title: `কোর্স ও গ্রুপ অ্যাক্সেস OTP: ${enrollment.groupJoinCode}`,
          message: `${resolvedTitle} কোর্সে আপনার এনরোলমেন্ট সম্পন্ন হয়েছে। প্রাইভেট FB/Telegram গ্রুপে জয়েন করতে আপনার OTP কোড: ${enrollment.groupJoinCode}`,
          courseId: String(courseId),
          courseTitle: resolvedTitle,
          targetUserId: String(userId),
          link: `/course/${encodeURIComponent(String(courseId))}`,
          dedupeKey: `enroll-otp:${enrollment.id}:${enrollment.groupJoinCode}`,
        });

        return { order, enrollment };
      });

      return res.json({
        activated: true,
        order: result.order,
        enrollment: enrichEnrollmentRecord(result.enrollment, [result.order]),
      });
    } catch (err) {
      console.error('[Enroll Activate Error]', err);
      return res.status(500).json({ error: 'Failed to activate enrollment' });
    }
  });

  // 4a-1. Student submits their Group Join OTP after clicking FB / Telegram link
  router.post('/enrollments/:enrollmentId/submit-group-otp', async (req: Request, res: Response) => {
    try {
      const { enrollmentId } = req.params;
      const userId = String(req.body?.userId || '').trim();
      const submittedOtp = String(req.body?.submittedOtp || '').trim();
      const memberHandle = String(req.body?.memberHandle || '').trim().slice(0, 120);
      const rawPlatform = String(req.body?.platform || 'BOTH').toUpperCase();
      const platform: 'FACEBOOK' | 'TELEGRAM' | 'BOTH' =
        rawPlatform === 'FACEBOOK' || rawPlatform === 'TELEGRAM' ? rawPlatform : 'BOTH';

      if (!userId || !submittedOtp) {
        return res.status(400).json({
          error: 'আপনার OTP কোড এবং প্রোফাইল তথ্য লিখুন।',
        });
      }

      const outcome = await runAtomicTransaction((state) => {
        const enr = state.enrollments.find((e) => e.id === enrollmentId);
        if (!enr || enr.userId !== userId) {
          return { error: 'এনরোলমেন্ট রেকর্ড পাওয়া যায়নি।', status: 404 as const };
        }
        if (enr.status !== 'ACTIVE') {
          return { error: 'শুধুমাত্র সক্রিয় এনরোলমেন্টের জন্য গ্রুপ ভেরিফিকেশন করা যাবে।', status: 403 as const };
        }
        if (!enr.groupJoinCode) {
          enr.groupJoinCode = generateGroupJoinCode();
        }
        if (submittedOtp !== enr.groupJoinCode) {
          return {
            error: 'প্রদত্ত OTP কোডটি আপনার অটো-জেনারেটেড গ্রুপ কোডের সাথে মেলেনি। সঠিক ৬-সংখ্যার OTP দিন।',
            status: 400 as const,
          };
        }

        const now = new Date().toISOString();
        enr.groupSubmittedOtp = submittedOtp;
        enr.groupMemberHandle = memberHandle || enr.groupMemberHandle || '';
        enr.groupPlatformSubmitted = platform;
        enr.groupSubmittedAt = now;
        if (enr.groupVerificationStatus !== 'APPROVED') {
          enr.groupVerificationStatus = 'SUBMITTED';
        }

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: enr.userId,
          event: 'GROUP_OTP_SUBMITTED_BY_STUDENT',
          details: {
            enrollmentId: enr.id,
            courseId: enr.courseId,
            platform,
            memberHandle: enr.groupMemberHandle,
          },
          createdAt: now,
        });

        return { ok: true as const, enrollment: enr };
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      return res.json({
        submitted: true,
        enrollment: enrichEnrollmentRecord(outcome.enrollment),
        message: 'আপনার গ্রুপ OTP যাচাইয়ের জন্য পাঠানো হয়েছে। অ্যাডমিন শীঘ্রই অ্যাপ্রুভ করবেন।',
      });
    } catch (err) {
      console.error('[Submit Group OTP Error]', err);
      return res.status(500).json({ error: 'OTP জমা দিতে সমস্যা হয়েছে।' });
    }
  });

  // 4a-2. Admin: List all Group OTP verification requests & codes
  router.get('/admin/group-verifications', requireFullAdminAuth, async (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, private');
      const all = listAllEnrollments();
      await ensureJoinCodesForEnrollments(all);
      const refreshed = listAllEnrollments();
      const orders = listAllOrders();

      const items = refreshed.map((enr) => {
        const enriched = enrichEnrollmentRecord(enr, orders);
        const std = findStudentById(enr.userId);
        return {
          ...enriched,
          studentName: std?.full_name || 'Student',
          studentRoll: std?.studentId || 'N/A',
          studentEmail: std?.email || '',
          studentPhone: std?.phone || '',
        };
      });

      return res.json({ items });
    } catch (err) {
      console.error('[Admin Group Verifications Error]', err);
      return res.status(500).json({ error: 'Failed to load group verifications' });
    }
  });

  // 4a-3. Admin: Verify & Approve or Reject student group join OTP
  router.patch('/admin/group-verifications/:enrollmentId', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const { enrollmentId } = req.params;
      const action = String(req.body?.action || '').toUpperCase();
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : '';

      if (action !== 'APPROVE' && action !== 'REJECT') {
        return res.status(400).json({ error: 'action must be APPROVE or REJECT' });
      }

      const outcome = await runAtomicTransaction((state) => {
        const enr = state.enrollments.find((e) => e.id === enrollmentId);
        if (!enr) {
          return { error: 'Enrollment not found', status: 404 as const };
        }
        const now = new Date().toISOString();
        enr.groupVerificationStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
        enr.groupReviewedAt = now;
        enr.groupReviewNote = note || (action === 'APPROVE' ? 'অ্যাডমিন কর্তৃক ভেরিফায়েড ও অ্যাপ্রুভড' : 'তথ্য মেলেনি, পুনরায় যাচাই করুন');

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: enr.userId,
          event: action === 'APPROVE' ? 'GROUP_OTP_APPROVED' : 'GROUP_OTP_REJECTED',
          details: {
            enrollmentId: enr.id,
            courseId: enr.courseId,
            groupJoinCode: enr.groupJoinCode,
            note: enr.groupReviewNote,
          },
          createdAt: now,
        });

        return { ok: true as const, enrollment: enr };
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      const enriched = enrichEnrollmentRecord(outcome.enrollment);
      broadcastNotification({
        type: 'ANNOUNCEMENT',
        title:
          action === 'APPROVE'
            ? `গ্রুপ ভেরিফিকেশন অনুমোদিত: ${enriched.courseTitle}`
            : `গ্রুপ ভেরিফিকেশন আপডেট: ${enriched.courseTitle}`,
        message:
          action === 'APPROVE'
            ? `${enriched.courseTitle} কোর্সের প্রাইভেট FB/Telegram গ্রুপ OTP (${enriched.groupJoinCode}) অ্যাডমিন কর্তৃক ভেরিফাই ও অ্যাপ্রুভ হয়েছে!`
            : `${enriched.courseTitle} কোর্সের গ্রুপ OTP ভেরিফিকেশন বাতিল হয়েছে। ${enriched.groupReviewNote || ''}`,
        courseId: enriched.courseId,
        courseTitle: enriched.courseTitle,
        targetUserId: enriched.userId,
        link: `/course/${encodeURIComponent(enriched.courseId)}`,
        dedupeKey: `group-review:${enriched.id}:${action}`,
      });

      return res.json({
        updated: true,
        item: enriched,
      });
    } catch (err) {
      console.error('[Admin Group Review Error]', err);
      return res.status(500).json({ error: 'Failed to update group verification status' });
    }
  });

  // 4b. Gateway Verification Code (OTP) + Account Validation Step 1
  router.post('/gateway/initiate-challenge', async (req: Request, res: Response) => {
    try {
      const {
        userId,
        courseId,
        channel,
        promoCode,
        notifyEmail,
        accountNumber,
        cardNumber,
        cardExpiry,
        cardCvc,
        cardHolderName,
        bankName,
        accountHolderName,
        fallbackTitle,
        fallbackPriceBdt,
      } = req.body || {};

      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId and courseId are required' });
      }

      const allowedChannels = ['BKASH', 'NAGAD', 'ATM_CARD', 'BANK'] as const;
      const upperChannel = String(channel || '').toUpperCase();
      if (!allowedChannels.includes(upperChannel as PaymentChannel)) {
        return res.status(400).json({
          error: 'সঠিক পেমেন্ট মাধ্যম (bKash, Nagad, ATM Card অথবা Bank) নির্বাচন করুন।',
        });
      }
      const cleanChannel = upperChannel as PaymentChannel;

      const course = getCourseFromCatalog(
        String(courseId),
        typeof fallbackTitle === 'string' ? fallbackTitle : undefined,
        typeof fallbackPriceBdt === 'number' ? fallbackPriceBdt : undefined
      );

      if (!course) {
        return res.status(404).json({ error: 'Course not found' });
      }

      const existingEnrollment = getEnrollmentByUserAndCourse(String(userId), course.id);
      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        const notExpired =
          !existingEnrollment.expiresAt ||
          new Date() < new Date(existingEnrollment.expiresAt);
        if (notExpired) {
          return res.status(409).json({
            error: 'আপনি ইতিমধ্যেই এই কোর্সে এনরোল করা আছেন।',
            alreadyEnrolled: true,
            courseSlug: course.slug,
          });
        }
      }

      const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);
      if (pricing.payableAmount <= 0) {
        return res.status(400).json({
          error: 'এই কোর্সটি ফ্রি; সরাসরি ফ্রি এনরোল ব্যবহার করুন।',
        });
      }

      const studentRecord = findStudentById(String(userId));
      const resolvedEmail =
        (typeof notifyEmail === 'string' && notifyEmail.trim()) ||
        studentRecord?.email ||
        undefined;

      const challenge = await createGatewayPaymentChallenge({
        userId: String(userId),
        courseId: course.id,
        courseTitle: course.title,
        channel: cleanChannel,
        promoCode: pricing.valid ? pricing.code : undefined,
        payableAmount: pricing.payableAmount,
        notifyEmail: resolvedEmail,
        accountNumber: typeof accountNumber === 'string' ? accountNumber : undefined,
        cardNumber: typeof cardNumber === 'string' ? cardNumber : undefined,
        cardExpiry: typeof cardExpiry === 'string' ? cardExpiry : undefined,
        cardCvc: typeof cardCvc === 'string' ? cardCvc : undefined,
        cardHolderName: typeof cardHolderName === 'string' ? cardHolderName : undefined,
        bankName: typeof bankName === 'string' ? bankName : undefined,
        accountHolderName: typeof accountHolderName === 'string' ? accountHolderName : undefined,
      });

      if ('error' in challenge) {
        return res.status(400).json({ error: challenge.error });
      }

      res.setHeader('Cache-Control', 'no-store, private');
      return res.json(challenge);
    } catch (err: any) {
      console.error('[Gateway Initiate Challenge Error]', err);
      return res.status(500).json({
        error: err?.message || 'ভেরিফিকেশন কোড পাঠানো যায়নি।',
      });
    }
  });

  // 4c. Gateway Resend Verification Code
  router.post('/gateway/resend-code', async (req: Request, res: Response) => {
    try {
      const challengeId = String(req.body?.challengeId || '').trim();
      const courseTitle = String(req.body?.courseTitle || 'Course').trim();
      if (!challengeId) {
        return res.status(400).json({ error: 'challengeId is required' });
      }
      const outcome = await resendGatewayPaymentChallenge(challengeId, courseTitle);
      if ('error' in outcome) {
        return res.status(outcome.retryAfterSec ? 429 : 400).json({ error: outcome.error });
      }
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json(outcome);
    } catch (err: any) {
      console.error('[Gateway Resend Error]', err);
      return res.status(500).json({ error: 'কোড পুনরায় পাঠানো যায়নি।' });
    }
  });

  // 4d. Gateway Confirm Payment — Requires BOTH 6-digit Verification Code & Channel PIN/Password
  router.post('/gateway/confirm-payment', async (req: Request, res: Response) => {
    try {
      const {
        challengeId,
        userId,
        courseId,
        verificationCode,
        pinOrPassword,
        fallbackTitle,
        fallbackPriceBdt,
      } = req.body || {};

      if (!challengeId || !userId || !courseId) {
        return res.status(400).json({
          error: 'challengeId, userId এবং courseId প্রয়োজন।',
        });
      }

      const verified = verifyAndConsumeGatewayChallenge({
        challengeId: String(challengeId).trim(),
        userId: String(userId).trim(),
        courseId: String(courseId).trim(),
        verificationCode: String(verificationCode || ''),
        pinOrPassword: String(pinOrPassword || ''),
      });

      if ('error' in verified) {
        return res.status(verified.status).json({ error: verified.error });
      }

      const challenge = verified.record;
      const course = getCourseFromCatalog(
        challenge.courseId,
        typeof fallbackTitle === 'string' ? fallbackTitle : undefined,
        typeof fallbackPriceBdt === 'number' ? fallbackPriceBdt : undefined
      );

      if (!course) {
        return res.status(404).json({ error: 'Course not found' });
      }

      const existingEnrollment = getEnrollmentByUserAndCourse(challenge.userId, course.id);
      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        const notExpired =
          !existingEnrollment.expiresAt ||
          new Date() < new Date(existingEnrollment.expiresAt);
        if (notExpired) {
          return res.status(409).json({
            error: 'আপনি ইতিমধ্যেই এই কোর্সে এনরোল করা আছেন।',
            alreadyEnrolled: true,
            courseSlug: course.slug,
          });
        }
      }

      const pricing = calculatePromoPricing(course.priceBdt, challenge.promoCode, course.id);
      const payableAmount = pricing.payableAmount;
      const now = new Date().toISOString();
      const orderId = generateId('ord');
      const autoRef = `${challenge.channel}_${Date.now().toString(36).toUpperCase()}`;

      const order: PaymentOrder = {
        id: orderId,
        userId: challenge.userId,
        courseId: course.id,
        courseSlug: course.slug,
        courseTitle: course.title,
        amount: payableAmount,
        gateway: challenge.channel,
        status: 'PENDING',
        gatewayTransactionId: null,
        bkashPaymentId: null,
        sslTranId: null,
        promoCodeDiscount: pricing.discountAmount,
        metadata: {
          originalPrice: course.priceBdt,
          promoCode: pricing.valid ? pricing.code : null,
          channel: challenge.channel,
          payerReference: challenge.payerLabel.slice(0, 80),
          otpAndPinVerified: true,
        },
        createdAt: now,
        updatedAt: now,
      };

      await runAtomicTransaction((state) => {
        state.paymentOrders.push(order);
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: order.userId,
          event: 'ORDER_CREATED',
          details: {
            gateway: challenge.channel,
            amount: payableAmount,
            maskedTarget: challenge.maskedTarget,
            otpAndPinVerified: true,
          },
          createdAt: now,
        });
      });

      const fulfillmentSourceMap: Record<
        PaymentChannel,
        'INSTANT_BKASH' | 'INSTANT_NAGAD' | 'INSTANT_ATM_CARD' | 'INSTANT_BANK'
      > = {
        BKASH: 'INSTANT_BKASH',
        NAGAD: 'INSTANT_NAGAD',
        ATM_CARD: 'INSTANT_ATM_CARD',
        BANK: 'INSTANT_BANK',
      };

      const fulfillment = await fulfillEnrollment(order.id, {
        gatewayTransactionId: autoRef,
        paidAmount: payableAmount,
        currency: 'BDT',
        source: fulfillmentSourceMap[challenge.channel],
        rawGatewayPayload: {
          channel: challenge.channel,
          maskedTarget: challenge.maskedTarget,
          otpAndPinVerified: true,
          confirmedAt: now,
        },
      });

      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        paid: true,
        activated: true,
        order: fulfillment.order,
        enrollment: enrichEnrollmentRecord(fulfillment.enrollment, [fulfillment.order]),
        courseSlug: course.slug,
      });
    } catch (err: any) {
      console.error('[Gateway Confirm Payment Error]', err);
      return res.status(500).json({
        error: err?.message || 'পেমেন্ট যাচাই ও সম্পন্ন করতে সমস্যা হয়েছে।',
      });
    }
  });

  // 4e. Legacy instant-pay route locked down to require verified OTP & PIN challenge
  router.post('/instant-pay', (_req: Request, res: Response) => {
    return res.status(403).json({
      error: 'পেমেন্ট সম্পন্ন করতে অ্যাকাউন্ট নম্বর, ৬-সংখ্যার ভেরিফিকেশন কোড এবং পিন/পাসওয়ার্ড যাচাই করা বাধ্যতামূলক।',
    });
  });

  // =========================================================================
  // bKash Tokenized Checkout API Endpoints
  // =========================================================================

  // POST /api/payments/bkash/grant-token
  router.post('/bkash/grant-token', async (req: Request, res: Response) => {
    try {
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const token = await grantBkashToken(forceRefresh);
      return res.json({
        tokenReady: true,
        expiresAt: token.expiresAt,
        mode: token.mode,
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Failed to acquire bKash token',
      });
    }
  });

  // POST /api/payments/bkash/create
  router.post('/bkash/create', async (req: Request, res: Response) => {
    try {
      const { userId, courseId, promoCode, payerReference, fallbackTitle, fallbackPriceBdt } =
        req.body || {};

      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId and courseId are required' });
      }

      const course = getCourseFromCatalog(
        String(courseId),
        typeof fallbackTitle === 'string' ? fallbackTitle : undefined,
        typeof fallbackPriceBdt === 'number' ? fallbackPriceBdt : undefined
      );

      if (!course) {
        return res.status(404).json({ error: 'Course not found' });
      }

      const existingEnrollment = getEnrollmentByUserAndCourse(String(userId), course.id);
      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        return res.status(409).json({
          error: 'আপনি ইতিমধ্যেই এই কোর্সে এনরোল করা আছেন।',
          alreadyEnrolled: true,
          courseSlug: course.slug,
        });
      }

      const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);
      const now = new Date().toISOString();
      const orderId = generateId('ord');

      const order: PaymentOrder = {
        id: orderId,
        userId: String(userId),
        courseId: course.id,
        courseSlug: course.slug,
        courseTitle: course.title,
        amount: pricing.payableAmount,
        gateway: 'BKASH',
        status: 'PENDING',
        gatewayTransactionId: null,
        bkashPaymentId: null,
        sslTranId: null,
        promoCodeDiscount: pricing.discountAmount,
        metadata: {
          originalPrice: course.priceBdt,
          promoCode: pricing.valid ? pricing.code : null,
        },
        createdAt: now,
        updatedAt: now,
      };

      await runAtomicTransaction((state) => {
        state.paymentOrders.push(order);
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: order.userId,
          event: 'ORDER_CREATED',
          details: { gateway: 'BKASH', amount: order.amount },
          createdAt: now,
        });
      });

      // Edge case: 100% promo discount
      if (pricing.payableAmount <= 0) {
        await fulfillEnrollment(order.id, {
          gatewayTransactionId: `FREE_${order.id}`,
          paidAmount: 0,
          currency: 'BDT',
          source: 'FREE_COUPON',
        });
        return res.json({
          orderId: order.id,
          bkashURL: `/payment/success?orderId=${encodeURIComponent(order.id)}`,
          freeEnrollment: true,
        });
      }

      const origin = getAppOrigin(req);
      const callbackURL = `${origin}/api/payments/bkash/callback?orderId=${encodeURIComponent(
        order.id
      )}`;

      const bkashResult = await createBkashPayment({
        orderId: order.id,
        amount: pricing.payableAmount,
        payerReference: String(payerReference || userId),
        callbackURL,
        origin,
      });

      await runAtomicTransaction((state) => {
        const stored = state.paymentOrders.find((o) => o.id === order.id);
        if (stored) {
          stored.bkashPaymentId = bkashResult.paymentID;
          stored.metadata = {
            ...stored.metadata,
            merchantInvoiceNumber: bkashResult.merchantInvoiceNumber,
            gatewayMode: bkashResult.mode,
          };
          stored.updatedAt = new Date().toISOString();
        }
      });

      return res.json({
        orderId: order.id,
        paymentID: bkashResult.paymentID,
        bkashURL: bkashResult.bkashURL,
        amount: pricing.payableAmount,
        mode: bkashResult.mode,
      });
    } catch (err: any) {
      console.error('[bKash Create Error]', err);
      return res.status(500).json({
        error: err?.message || 'Failed to initiate bKash payment',
      });
    }
  });

  // POST /api/payments/bkash/execute
  router.post('/bkash/execute', async (req: Request, res: Response) => {
    try {
      const { paymentID, orderId } = req.body || {};
      if (!paymentID) {
        return res.status(400).json({ error: 'paymentID is required' });
      }

      const order =
        (orderId ? getOrderById(String(orderId)) : null) ||
        getOrderByBkashPaymentId(String(paymentID));

      if (!order) {
        return res.status(404).json({ error: 'PaymentOrder not found' });
      }

      const execution = await executeBkashPayment(String(paymentID), order.amount);
      if (execution.transactionStatus !== 'Completed') {
        await markOrderFailedOrCancelled(
          order.id,
          'FAILED',
          `bKash transactionStatus: ${execution.transactionStatus}`,
          execution.rawPayload
        );
        return res.status(400).json({ error: 'Payment was not completed' });
      }

      const result = await fulfillEnrollment(order.id, {
        gatewayTransactionId: execution.trxID,
        paidAmount: execution.amount,
        currency: execution.currency,
        bkashPaymentId: execution.paymentID,
        source: 'BKASH_EXECUTE',
        rawGatewayPayload: execution.rawPayload,
      });

      return res.json(result);
    } catch (err: any) {
      console.error('[bKash Execute Error]', err);
      return res.status(500).json({
        error: err?.message || 'bKash execute failed',
      });
    }
  });

  // GET /api/payments/bkash/callback
  router.get('/bkash/callback', async (req: Request, res: Response) => {
    const paymentID = String(req.query.paymentID || '');
    const status = String(req.query.status || '').toLowerCase();
    const orderIdParam = String(req.query.orderId || '');

    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (paymentID ? getOrderByBkashPaymentId(paymentID) : null);

    if (!order) {
      return res.redirect('/payment/fail?reason=order_not_found');
    }

    if (status !== 'success') {
      const mappedStatus = status === 'cancel' ? 'CANCELLED' : 'FAILED';
      await markOrderFailedOrCancelled(
        order.id,
        mappedStatus,
        `bKash callback status: ${status || 'unknown'}`,
        { paymentID, status }
      );
      return res.redirect(
        `/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=${encodeURIComponent(
          status || 'failed'
        )}`
      );
    }

    try {
      const execution = await executeBkashPayment(
        paymentID || order.bkashPaymentId || '',
        order.amount
      );

      if (execution.transactionStatus !== 'Completed') {
        await markOrderFailedOrCancelled(
          order.id,
          'FAILED',
          `bKash status: ${execution.transactionStatus}`,
          execution.rawPayload
        );
        return res.redirect(
          `/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=not_completed`
        );
      }

      await fulfillEnrollment(order.id, {
        gatewayTransactionId: execution.trxID,
        paidAmount: execution.amount,
        currency: execution.currency,
        bkashPaymentId: execution.paymentID,
        source: 'BKASH_CALLBACK',
        rawGatewayPayload: execution.rawPayload,
      });

      return res.redirect(`/payment/success?orderId=${encodeURIComponent(order.id)}`);
    } catch (err: any) {
      console.error('[bKash Callback Error]', err);
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        err?.message || 'Execution failed'
      );
      return res.redirect(
        `/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=execute_error`
      );
    }
  });

  // Sandbox Interactive bKash Checkout Page (Active when BKASH_APP_KEY is not configured)
  router.get('/bkash/sandbox-checkout', (req: Request, res: Response) => {
    const orderId = String(req.query.orderId || '');
    const paymentID = String(req.query.paymentID || '');
    const order = getOrderById(orderId);

    if (!order) {
      return res.status(404).send('Order not found');
    }

    const safeTitle = escapeHtml(order.courseTitle);
    const safeOrderId = escapeHtml(order.id);
    const safePaymentId = escapeHtml(paymentID || order.bkashPaymentId || '');
    const amountText = escapeHtml(order.amount.toFixed(2));

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>bKash Sandbox Checkout - Unknown Of Physics</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #fdf2f8; margin: 0; display: grid; place-items: center; min-height: 100vh; padding: 16px; }
    .card { background: #fff; border-radius: 24px; max-width: 420px; width: 100%; overflow: hidden; box-shadow: 0 20px 50px rgba(226,19,110,0.18); border: 1px solid #fbcfe8; }
    .hdr { background: #E2136E; color: #fff; padding: 24px; text-align: center; }
    .hdr h1 { margin: 0; font-size: 22px; font-weight: 800; }
    .hdr p { margin: 6px 0 0; font-size: 12px; opacity: 0.9; }
    .body { padding: 24px; }
    .row { display: flex; justify-content: space-between; font-size: 14px; margin-bottom: 12px; color: #334155; }
    .amt { font-size: 28px; font-weight: 900; color: #0f172a; text-align: center; margin: 18px 0; }
    .actions { display: grid; gap: 10px; margin-top: 20px; }
    a.btn { display: block; text-align: center; padding: 14px; border-radius: 14px; font-weight: 700; text-decoration: none; font-size: 14px; }
    .ok { background: #E2136E; color: #fff; }
    .fail { background: #fee2e2; color: #b91c1c; }
    .cancel { background: #f1f5f9; color: #475569; }
    .badge { display: inline-block; background: rgba(255,255,255,0.2); padding: 4px 10px; border-radius: 999px; font-size: 11px; margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="hdr">
      <span class="badge">SANDBOX TEST GATEWAY</span>
      <h1>bKash Tokenized Checkout</h1>
      <p>Payment ID: ${safePaymentId}</p>
    </div>
    <div class="body">
      <div class="row"><span>কোর্স (Course)</span><strong>${safeTitle}</strong></div>
      <div class="row"><span>অর্ডার আইডি (Order ID)</span><strong>${safeOrderId}</strong></div>
      <div class="amt">৳${amountText} BDT</div>
      <div class="actions">
        <a class="btn ok" href="/api/payments/bkash/callback?paymentID=${encodeURIComponent(safePaymentId)}&orderId=${encodeURIComponent(safeOrderId)}&status=success">✓ Confirm Payment (Success)</a>
        <a class="btn fail" href="/api/payments/bkash/callback?paymentID=${encodeURIComponent(safePaymentId)}&orderId=${encodeURIComponent(safeOrderId)}&status=failure">✕ Simulate Failed Payment</a>
        <a class="btn cancel" href="/api/payments/bkash/callback?paymentID=${encodeURIComponent(safePaymentId)}&orderId=${encodeURIComponent(safeOrderId)}&status=cancel">← Cancel & Return</a>
      </div>
    </div>
  </div>
</body>
</html>`);
  });

  // =========================================================================
  // SSLCommerz Payment Gateway Endpoints
  // =========================================================================

  // POST /api/payments/sslcommerz/init
  router.post('/sslcommerz/init', async (req: Request, res: Response) => {
    try {
      const {
        userId,
        courseId,
        promoCode,
        customerName,
        customerEmail,
        customerPhone,
        fallbackTitle,
        fallbackPriceBdt,
      } = req.body || {};

      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId and courseId are required' });
      }

      const course = getCourseFromCatalog(
        String(courseId),
        typeof fallbackTitle === 'string' ? fallbackTitle : undefined,
        typeof fallbackPriceBdt === 'number' ? fallbackPriceBdt : undefined
      );

      if (!course) {
        return res.status(404).json({ error: 'Course not found' });
      }

      const existingEnrollment = getEnrollmentByUserAndCourse(String(userId), course.id);
      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        return res.status(409).json({
          error: 'আপনি ইতিমধ্যেই এই কোর্সে এনরোল করা আছেন।',
          alreadyEnrolled: true,
          courseSlug: course.slug,
        });
      }

      const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);
      const now = new Date().toISOString();
      const orderId = generateId('ord');
      const tranId = `UOPSSL${Date.now()}${Math.floor(100 + Math.random() * 900)}`;

      const order: PaymentOrder = {
        id: orderId,
        userId: String(userId),
        courseId: course.id,
        courseSlug: course.slug,
        courseTitle: course.title,
        amount: pricing.payableAmount,
        gateway: 'SSLCOMMERZ',
        status: 'PENDING',
        gatewayTransactionId: null,
        bkashPaymentId: null,
        sslTranId: tranId,
        promoCodeDiscount: pricing.discountAmount,
        metadata: {
          originalPrice: course.priceBdt,
          promoCode: pricing.valid ? pricing.code : null,
        },
        createdAt: now,
        updatedAt: now,
      };

      await runAtomicTransaction((state) => {
        state.paymentOrders.push(order);
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: order.userId,
          event: 'ORDER_CREATED',
          details: { gateway: 'SSLCOMMERZ', tranId, amount: order.amount },
          createdAt: now,
        });
      });

      if (pricing.payableAmount <= 0) {
        await fulfillEnrollment(order.id, {
          gatewayTransactionId: `FREE_${order.id}`,
          paidAmount: 0,
          currency: 'BDT',
          source: 'FREE_COUPON',
        });
        return res.json({
          orderId: order.id,
          tranId,
          GatewayPageURL: `/payment/success?orderId=${encodeURIComponent(order.id)}`,
          freeEnrollment: true,
        });
      }

      const origin = getAppOrigin(req);
      const session = await initSslCommerzSession({
        orderId: order.id,
        tranId,
        amount: pricing.payableAmount,
        courseTitle: course.title,
        courseCategory: course.category,
        customerName: String(customerName || 'Student'),
        customerEmail: String(customerEmail || 'student@uop.edu'),
        customerPhone: String(customerPhone || '01700000000'),
        origin,
      });

      return res.json({
        orderId: order.id,
        tranId,
        GatewayPageURL: session.GatewayPageURL,
        amount: pricing.payableAmount,
        mode: session.mode,
      });
    } catch (err: any) {
      console.error('[SSLCommerz Init Error]', err);
      return res.status(500).json({
        error: err?.message || 'Failed to initialize SSLCommerz payment',
      });
    }
  });

  // Shared validation + fulfillment helper for SSLCommerz IPN & Success callback
  async function handleSslCommerzValidation(
    payload: Record<string, any>,
    source: 'SSLCZ_IPN' | 'SSLCZ_SUCCESS'
  ) {
    const tranId = String(payload.tran_id || payload.tranId || '');
    const valId = String(payload.val_id || payload.valId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');

    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    if (!order) {
      throw new Error('Matching PaymentOrder not found');
    }

    const validation = await validateSslCommerzPayment(
      valId,
      order.sslTranId || tranId,
      order.amount
    );

    if (!validation.valid) {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        `SSLCommerz validation failed: ${validation.status}`,
        validation.rawPayload
      );
      throw new Error(`Invalid SSLCommerz status: ${validation.status}`);
    }

    if (validation.tranId && order.sslTranId && validation.tranId !== order.sslTranId) {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        'SSLCommerz tran_id mismatch',
        validation.rawPayload
      );
      throw new Error('Transaction ID mismatch');
    }

    return fulfillEnrollment(order.id, {
      gatewayTransactionId: validation.bankTranId || validation.valId,
      paidAmount: validation.amount,
      currency: validation.currency,
      sslTranId: order.sslTranId || tranId,
      source,
      rawGatewayPayload: validation.rawPayload,
    });
  }

  // POST /api/payments/sslcommerz/ipn (Instant Payment Notification webhook)
  router.post('/sslcommerz/ipn', async (req: Request, res: Response) => {
    try {
      const result = await handleSslCommerzValidation(req.body || {}, 'SSLCZ_IPN');
      return res.status(200).json({
        received: true,
        alreadyFulfilled: result.alreadyFulfilled,
        orderId: result.order.id,
        enrollmentId: result.enrollment.id,
      });
    } catch (err: any) {
      console.error('[SSLCommerz IPN Error]', err);
      return res.status(400).json({ error: err?.message || 'IPN validation failed' });
    }
  });

  // POST or GET /api/payments/sslcommerz/success
  const sslSuccessHandler = async (req: Request, res: Response) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const tranId = String(payload.tran_id || payload.tranId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');
    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    try {
      const result = await handleSslCommerzValidation(payload, 'SSLCZ_SUCCESS');
      return res.redirect(
        `/payment/success?orderId=${encodeURIComponent(result.order.id)}`
      );
    } catch (err: any) {
      console.error('[SSLCommerz Success Callback Error]', err);
      return res.redirect(
        `/payment/fail?orderId=${encodeURIComponent(order?.id || '')}&reason=validation_failed`
      );
    }
  };
  router.post('/sslcommerz/success', sslSuccessHandler);
  router.get('/sslcommerz/success', sslSuccessHandler);

  // POST or GET /api/payments/sslcommerz/fail
  const sslFailHandler = async (req: Request, res: Response) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const tranId = String(payload.tran_id || payload.tranId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');
    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    if (order) {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        String(payload.error || 'SSLCommerz payment failed'),
        payload
      );
    }

    return res.redirect(
      `/payment/fail?orderId=${encodeURIComponent(order?.id || '')}&reason=failed`
    );
  };
  router.post('/sslcommerz/fail', sslFailHandler);
  router.get('/sslcommerz/fail', sslFailHandler);

  // POST or GET /api/payments/sslcommerz/cancel
  const sslCancelHandler = async (req: Request, res: Response) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const tranId = String(payload.tran_id || payload.tranId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');
    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    if (order) {
      await markOrderFailedOrCancelled(
        order.id,
        'CANCELLED',
        'User cancelled payment on SSLCommerz',
        payload
      );
    }

    return res.redirect(
      `/payment/fail?orderId=${encodeURIComponent(order?.id || '')}&reason=cancelled`
    );
  };
  router.post('/sslcommerz/cancel', sslCancelHandler);
  router.get('/sslcommerz/cancel', sslCancelHandler);

  // Sandbox Interactive SSLCommerz Gateway (Active when SSLCZ_STORE_ID is not configured)
  router.get('/sslcommerz/sandbox-checkout', (req: Request, res: Response) => {
    const orderId = String(req.query.orderId || '');
    const tranId = String(req.query.tranId || '');
    const order = getOrderById(orderId);

    if (!order) {
      return res.status(404).send('Order not found');
    }

    const safeTitle = escapeHtml(order.courseTitle);
    const safeOrderId = escapeHtml(order.id);
    const safeTranId = escapeHtml(tranId || order.sslTranId || '');
    const amountText = escapeHtml(order.amount.toFixed(2));
    const valId = `VAL_${Date.now()}`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SSLCommerz Sandbox Gateway - Unknown Of Physics</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #eff6ff; margin: 0; display: grid; place-items: center; min-height: 100vh; padding: 16px; }
    .card { background: #fff; border-radius: 24px; max-width: 440px; width: 100%; overflow: hidden; box-shadow: 0 20px 50px rgba(30,58,138,0.16); border: 1px solid #bfdbfe; }
    .hdr { background: linear-gradient(135deg, #0f172a, #1d4ed8); color: #fff; padding: 24px; text-align: center; }
    .hdr h1 { margin: 0; font-size: 20px; font-weight: 800; }
    .hdr p { margin: 6px 0 0; font-size: 12px; opacity: 0.85; }
    .body { padding: 24px; }
    .methods { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; margin-bottom: 18px; }
    .chip { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 10px; padding: 6px 12px; font-size: 12px; font-weight: 700; color: #334155; }
    .row { display: flex; justify-content: space-between; font-size: 14px; margin-bottom: 10px; color: #334155; }
    .amt { font-size: 28px; font-weight: 900; color: #1d4ed8; text-align: center; margin: 16px 0; }
    .actions { display: grid; gap: 10px; margin-top: 16px; }
    form { margin: 0; }
    button { width: 100%; border: 0; padding: 14px; border-radius: 14px; font-weight: 700; font-size: 14px; cursor: pointer; }
    .ok { background: #16a34a; color: #fff; }
    .fail { background: #fee2e2; color: #b91c1c; }
    .cancel { background: #f1f5f9; color: #475569; }
    .badge { display: inline-block; background: rgba(255,255,255,0.15); padding: 4px 10px; border-radius: 999px; font-size: 11px; margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="hdr">
      <span class="badge">SANDBOX TEST GATEWAY</span>
      <h1>SSLCommerz Multi-Channel Checkout</h1>
      <p>Tran ID: ${safeTranId}</p>
    </div>
    <div class="body">
      <div class="methods">
        <span class="chip">Nagad</span>
        <span class="chip">Rocket</span>
        <span class="chip">VISA / Mastercard</span>
        <span class="chip">Net Banking</span>
      </div>
      <div class="row"><span>কোর্স (Course)</span><strong>${safeTitle}</strong></div>
      <div class="row"><span>অর্ডার আইডি (Order ID)</span><strong>${safeOrderId}</strong></div>
      <div class="amt">৳${amountText} BDT</div>
      <div class="actions">
        <form method="POST" action="/api/payments/sslcommerz/success">
          <input type="hidden" name="tran_id" value="${safeTranId}" />
          <input type="hidden" name="val_id" value="${valId}" />
          <input type="hidden" name="value_a" value="${safeOrderId}" />
          <button class="ok" type="submit">✓ Complete Payment (VALID)</button>
        </form>
        <form method="POST" action="/api/payments/sslcommerz/fail">
          <input type="hidden" name="tran_id" value="${safeTranId}" />
          <input type="hidden" name="value_a" value="${safeOrderId}" />
          <input type="hidden" name="error" value="Insufficient balance (Simulated)" />
          <button class="fail" type="submit">✕ Simulate Payment Failure</button>
        </form>
        <form method="POST" action="/api/payments/sslcommerz/cancel">
          <input type="hidden" name="tran_id" value="${safeTranId}" />
          <input type="hidden" name="value_a" value="${safeOrderId}" />
          <button class="cancel" type="submit">← Cancel Payment</button>
        </form>
      </div>
    </div>
  </div>
</body>
</html>`);
  });

  return router;
}
