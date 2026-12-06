export type PaymentGateway =
  | 'BKASH'
  | 'NAGAD'
  | 'ATM_CARD'
  | 'BANK'
  | 'SSLCOMMERZ'
  | 'AUTO';

export type PaymentStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'REFUNDED';

export type EnrollmentStatus = 'ACTIVE' | 'EXPIRED' | 'REFUNDED' | 'REVOKED';

export type GroupVerificationStatus = 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';

export interface CourseRecord {
  id: string;
  slug: string;
  title: string;
  priceBdt: number;
  category: string;
  accessDurationDays?: number | null;
  accessExpiresAt?: string | null;
  fbGroupUrl?: string;
  telegramGroupUrl?: string;
}

export interface CouponRule {
  id: string;
  code: string;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  maxDiscountBdt?: number | null;
  appliesTo?: 'ALL' | 'COURSES' | 'BOOKS';
  courseIds?: string[];
  bookIds?: string[];
  label: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface PromoValidationResult {
  valid: boolean;
  couponsEnabled?: boolean;
  code: string;
  originalPrice: number;
  discountType?: 'PERCENT' | 'FIXED';
  discountValue?: number;
  discountAmount: number;
  payableAmount: number;
  label?: string;
  message: string;
}

export interface PaymentOrder {
  id: string;
  userId: string;
  courseId: string;
  courseSlug: string;
  courseTitle: string;
  amount: number;
  gateway: PaymentGateway;
  status: PaymentStatus;
  gatewayTransactionId: string | null;
  bkashPaymentId: string | null;
  sslTranId: string | null;
  promoCodeDiscount: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Enrollment {
  id: string;
  userId: string;
  courseId: string;
  orderId: string | null;
  enrolledAt: string;
  expiresAt: string | null;
  revokedAt?: string | null;
  revocationReason?: string | null;
  accessTokenVersion?: number;
  status: EnrollmentStatus;
  groupJoinCode?: string;
  groupVerificationStatus?: GroupVerificationStatus;
  groupSubmittedOtp?: string;
  groupMemberHandle?: string;
  groupPlatformSubmitted?: 'FACEBOOK' | 'TELEGRAM' | 'BOTH';
  groupSubmittedAt?: string;
  groupReviewedAt?: string;
  groupReviewNote?: string;
}

export interface ReferralReward {
  id: string;
  referrerUserId: string;
  referredUserId: string;
  orderId: string;
  amountBdt: number;
  status: 'CREDITED' | 'REVERSED';
  reversedAt?: string | null;
  reversalReason?: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  orderId: string | null;
  userId: string | null;
  event: string;
  details: Record<string, unknown>;
  createdAt: string;
}
