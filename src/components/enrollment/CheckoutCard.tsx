import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  Tag,
  AlertCircle,
  ArrowRight,
  Landmark,
  Wallet,
  ArrowLeft,
  KeyRound,
  Eye,
  EyeOff,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { safeJsonParse, safeSetLocal } from '../../lib/catalogSync';

export type PaymentChannel = 'BKASH' | 'NAGAD' | 'ATM_CARD' | 'BANK';

export interface CheckoutCourse {
  id: string;
  slug?: string;
  title: string;
  price: string | number;
  accessDurationDays?: number | null;
}

interface CheckoutCardProps {
  course: CheckoutCourse;
  onAlreadyEnrolled?: (courseSlug: string) => void;
  onEnrolledSuccess?: (courseSlug: string) => void;
}

interface ChannelMeta {
  id: PaymentChannel;
  label: string;
  sublabel: string;
  badgeText: string;
  accentBg: string;
  accentBorder: string;
  accentSoft: string;
  dotColor: string;
  pinLabel: string;
  pinPlaceholder: string;
  pinHint: string;
  pinMaxLength?: number;
}

const BD_BANKS = [
  'Dutch-Bangla Bank (DBBL)',
  'Islami Bank Bangladesh',
  'BRAC Bank',
  'The City Bank',
  'Eastern Bank (EBL)',
  'Prime Bank',
  'Pubali Bank',
  'Sonali Bank',
  'Mutual Trust Bank (MTB)',
  'Bank Asia',
];

const PAYMENT_CHANNELS: ChannelMeta[] = [
  {
    id: 'BKASH',
    label: 'বিকাশ (bKash)',
    sublabel: 'বিকাশ নম্বর, ৬-সংখ্যার ভেরিফিকেশন কোড ও ৫-সংখ্যার পিন যাচাই',
    badgeText: 'bKash Wallet',
    accentBg: 'bg-[#E2136E] hover:bg-[#c80f60]',
    accentBorder: 'border-[#E2136E]',
    accentSoft: 'bg-pink-50/50 dark:bg-pink-950/25',
    dotColor: 'bg-[#E2136E]',
    pinLabel: 'বিকাশ পিন (bKash 5-Digit PIN)',
    pinPlaceholder: '•••••',
    pinHint: 'আপনার বিকাশ অ্যাকাউন্টের ৫-সংখ্যার গোপন পিন দিন',
    pinMaxLength: 5,
  },
  {
    id: 'NAGAD',
    label: 'নগদ (Nagad)',
    sublabel: 'নগদ নম্বর, ৬-সংখ্যার ভেরিফিকেশন কোড ও ৪-সংখ্যার পিন যাচাই',
    badgeText: 'Nagad Wallet',
    accentBg: 'bg-[#F26522] hover:bg-[#d95417]',
    accentBorder: 'border-[#F26522]',
    accentSoft: 'bg-orange-50/50 dark:bg-orange-950/25',
    dotColor: 'bg-[#F26522]',
    pinLabel: 'নগদ পিন (Nagad 4-Digit PIN)',
    pinPlaceholder: '••••',
    pinHint: 'আপনার নগদ অ্যাকাউন্টের ৪-সংখ্যার গোপন পিন দিন',
    pinMaxLength: 4,
  },
  {
    id: 'ATM_CARD',
    label: 'ATM / ডেবিট / ক্রেডিট কার্ড',
    sublabel: 'Visa, Mastercard, NexusPay — OTP কোড ও ATM/3DS পাসওয়ার্ড যাচাই',
    badgeText: 'ATM / Card',
    accentBg: 'bg-blue-600 hover:bg-blue-700',
    accentBorder: 'border-blue-600',
    accentSoft: 'bg-blue-50/50 dark:bg-blue-950/25',
    dotColor: 'bg-blue-600',
    pinLabel: 'ATM PIN / 3D-Secure কার্ড পাসওয়ার্ড',
    pinPlaceholder: '••••',
    pinHint: 'কার্ডের ৪-সংখ্যার ATM পিন বা ব্যাংক প্রদত্ত 3DS পাসওয়ার্ড দিন',
  },
  {
    id: 'BANK',
    label: 'ব্যাংক ট্রান্সফার (Bank)',
    sublabel: 'অনলাইন ব্যাংকিং / NPSB — OTP কোড ও ব্যাংকিং পাসওয়ার্ড / T-PIN যাচাই',
    badgeText: 'Bank Transfer',
    accentBg: 'bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700',
    accentBorder: 'border-slate-900 dark:border-emerald-500',
    accentSoft: 'bg-slate-100/80 dark:bg-slate-800/60',
    dotColor: 'bg-slate-900 dark:bg-emerald-500',
    pinLabel: 'অনলাইন ব্যাংকিং পাসওয়ার্ড / T-PIN',
    pinPlaceholder: 'আপনার ব্যাংকিং পাসওয়ার্ড বা T-PIN',
    pinHint: 'আপনার ইন্টারনেট ব্যাংকিং পাসওয়ার্ড বা ট্রানজেকশন পিন দিন',
  },
];

function parsePriceBdt(rawPrice: string | number): number {
  if (typeof rawPrice === 'number') return Math.max(0, rawPrice);
  const normalized = (rawPrice || '').replace(/[০-৯]/g, (d) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(d))
  );
  if (normalized.trim().toLowerCase() === 'free') return 0;
  return parseInt(normalized.replace(/[^0-9]/g, ''), 10) || 0;
}

function formatCardDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

function formatExpiryDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export default function CheckoutCard({
  course,
  onAlreadyEnrolled,
  onEnrolledSuccess,
}: CheckoutCardProps) {
  const { user } = useAuth();
  const originalPrice = useMemo(() => parsePriceBdt(course.price), [course.price]);

  const [channel, setChannel] = useState<PaymentChannel>('BKASH');
  const [step, setStep] = useState<'SELECT' | 'ACCOUNT' | 'VERIFY'>('SELECT');

  // Channel account inputs
  const [walletAccount, setWalletAccount] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [cardHolderName, setCardHolderName] = useState('');
  const [bankName, setBankName] = useState(BD_BANKS[0]);
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankHolderName, setBankHolderName] = useState('');

  // Challenge & OTP / PIN state
  const [challengeId, setChallengeId] = useState('');
  const [maskedTarget, setMaskedTarget] = useState('');
  const [deliveredVia, setDeliveredVia] = useState<'SMS_GATEWAY' | 'SMTP' | 'PREVIEW_FALLBACK' | null>(null);
  const [previewOtpCode, setPreviewOtpCode] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState(300);
  const [verificationCode, setVerificationCode] = useState('');
  const [pinOrPassword, setPinOrPassword] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [resendingCode, setResendingCode] = useState(false);

  // Promo state
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<string>('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [promoFeedback, setPromoFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [couponsEnabled, setCouponsEnabled] = useState(true);
  const [availableCoupons, setAvailableCoupons] = useState<
    Array<{
      id: string;
      code: string;
      discountType: 'PERCENT' | 'FIXED';
      discountValue: number;
      label?: string;
    }>
  >([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/payments/coupons?courseId=${encodeURIComponent(course.id)}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setCouponsEnabled(data.couponsEnabled !== false);
        setAvailableCoupons(Array.isArray(data.coupons) ? data.coupons : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [course.id]);

  // Countdown timer during VERIFY step
  useEffect(() => {
    if (step !== 'VERIFY' || remainingSec <= 0) return;
    const timer = setInterval(() => {
      setRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step, remainingSec]);

  const payableAmount = Math.max(0, originalPrice - discountAmount);
  const activeChannel =
    PAYMENT_CHANNELS.find((c) => c.id === channel) || PAYMENT_CHANNELS[0];

  const clearSensitiveInputs = () => {
    setCardNumber('');
    setCardCvc('');
    setPinOrPassword('');
    setVerificationCode('');
    setPreviewOtpCode(null);
  };

  const syncLocalEnrollment = (courseId: string, courseTitle: string, price: string | number) => {
    if (!user) return;
    const enrollList = safeJsonParse<string[]>(
      localStorage.getItem(`enrollments_${user.id}`),
      []
    );
    if (!enrollList.includes(courseId)) {
      safeSetLocal(`enrollments_${user.id}`, [...enrollList, courseId]);
    }
    const globalEnrollments = safeJsonParse<any[]>(
      localStorage.getItem('global_enrollments'),
      []
    );
    if (!globalEnrollments.some((e) => e.user_id === user.id && e.course_id === courseId)) {
      safeSetLocal('global_enrollments', [
        {
          id: `${user.id}_${courseId}`,
          user_id: user.id,
          user_email: user.email,
          course_id: courseId,
          course_title: courseTitle,
          price: String(price || '0'),
          status: 'ACTIVE',
          enrolled_at: new Date().toISOString(),
        },
        ...globalEnrollments,
      ]);
    }
  };

  const handleApplyPromo = async (codeOverride?: string) => {
    const code = (codeOverride ?? promoInput).trim().toUpperCase();
    if (!code) {
      setPromoFeedback({
        type: 'error',
        message: 'অনুগ্রহ করে একটি প্রোমো কোড লিখুন (Enter a Promo Code)।',
      });
      return;
    }

    setValidatingPromo(true);
    setPromoFeedback(null);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/validate-promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: course.id,
          promoCode: code,
          fallbackTitle: course.title,
          fallbackPriceBdt: originalPrice,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Promo validation failed');
      }

      if (data.valid) {
        setAppliedPromo(data.code);
        setPromoInput(data.code);
        setDiscountAmount(Number(data.discountAmount) || 0);
        setPromoFeedback({
          type: 'success',
          message: data.label ? `${data.message} (${data.label})` : data.message,
        });
      } else {
        setAppliedPromo('');
        setDiscountAmount(0);
        setPromoFeedback({
          type: 'error',
          message: data.message || 'প্রোমো কোডটি সঠিক নয়।',
        });
      }
    } catch (err: any) {
      setPromoFeedback({
        type: 'error',
        message: err?.message || 'প্রোমো কোড যাচাই করা যায়নি।',
      });
    } finally {
      setValidatingPromo(false);
    }
  };

  const handleFreeEnroll = async () => {
    if (!user) {
      setErrorMsg('এনরোল করার আগে অনুগ্রহ করে লগইন করুন (Login Required)।');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/enroll-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          courseTitle: course.title,
          priceBdt: 0,
          mode: 'FREE',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'অ্যাক্সেস চালু করা যায়নি।');
      }

      syncLocalEnrollment(course.id, course.title, 0);
      const slug = course.slug || course.id;
      if (onEnrolledSuccess) {
        onEnrolledSuccess(slug);
      } else {
        window.location.assign(`/dashboard/courses/${slug}`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'এনরোল করতে সমস্যা হয়েছে।');
      setSubmitting(false);
    }
  };

  const handleInitiateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setErrorMsg('পেমেন্ট করার আগে অনুগ্রহ করে লগইন করুন (Login Required)।');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/gateway/initiate-challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          channel,
          promoCode: appliedPromo || undefined,
          notifyEmail: user.email,
          accountNumber: channel === 'BANK' ? bankAccountNumber : walletAccount,
          cardNumber: channel === 'ATM_CARD' ? cardNumber : undefined,
          cardExpiry: channel === 'ATM_CARD' ? cardExpiry : undefined,
          cardCvc: channel === 'ATM_CARD' ? cardCvc : undefined,
          cardHolderName: channel === 'ATM_CARD' ? cardHolderName : undefined,
          bankName: channel === 'BANK' ? bankName : undefined,
          accountHolderName: channel === 'BANK' ? bankHolderName : undefined,
          fallbackTitle: course.title,
          fallbackPriceBdt: originalPrice,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.alreadyEnrolled) {
        if (onAlreadyEnrolled) {
          onAlreadyEnrolled(data.courseSlug || course.slug || course.id);
          return;
        }
        window.location.assign(`/dashboard/courses/${data.courseSlug || course.id}`);
        return;
      }

      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'ভেরিফিকেশন কোড পাঠানো যায়নি।');
      }

      setChallengeId(data.challengeId);
      setMaskedTarget(data.maskedTarget || '');
      setDeliveredVia(data.deliveredVia || 'PREVIEW_FALLBACK');
      setPreviewOtpCode(data.previewCode || null);
      setRemainingSec(Number(data.expiresInSeconds) || 300);
      setVerificationCode('');
      setPinOrPassword('');
      setStep('VERIFY');
    } catch (err: any) {
      setErrorMsg(err?.message || 'ভেরিফিকেশন কোড পাঠাতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendCode = async () => {
    if (!challengeId || resendingCode) return;
    setResendingCode(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/gateway/resend-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          courseTitle: course.title,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'নতুন কোড পাঠানো যায়নি।');
      }
      setDeliveredVia(data.deliveredVia || 'PREVIEW_FALLBACK');
      setPreviewOtpCode(data.previewCode || null);
      setRemainingSec(Number(data.expiresInSeconds) || 300);
    } catch (err: any) {
      setErrorMsg(err?.message || 'নতুন কোড পাঠানো যায়নি।');
    } finally {
      setResendingCode(false);
    }
  };

  const handleConfirmVerifiedPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setErrorMsg('পেমেন্ট করার আগে অনুগ্রহ করে লগইন করুন।');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/gateway/confirm-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId,
          userId: user.id,
          courseId: course.id,
          verificationCode: verificationCode.trim(),
          pinOrPassword,
          fallbackTitle: course.title,
          fallbackPriceBdt: originalPrice,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && data.alreadyEnrolled) {
        clearSensitiveInputs();
        if (onAlreadyEnrolled) {
          onAlreadyEnrolled(data.courseSlug || course.slug || course.id);
          return;
        }
        window.location.assign(`/dashboard/courses/${data.courseSlug || course.id}`);
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || 'পেমেন্ট যাচাই সম্পন্ন করা যায়নি।');
      }

      clearSensitiveInputs();
      syncLocalEnrollment(course.id, course.title, payableAmount);
      const slug = data.courseSlug || course.slug || course.id;
      if (onEnrolledSuccess) {
        onEnrolledSuccess(slug);
      } else {
        window.location.assign(`/dashboard/courses/${slug}`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'পেমেন্ট সম্পন্ন করতে সমস্যা হয়েছে।');
      setSubmitting(false);
    }
  };

  const renderChannelIcon = (id: PaymentChannel) => {
    if (id === 'BKASH') return <Smartphone className="w-5 h-5" />;
    if (id === 'NAGAD') return <Wallet className="w-5 h-5" />;
    if (id === 'ATM_CARD') return <CreditCard className="w-5 h-5" />;
    return <Landmark className="w-5 h-5" />;
  };

  const formatClock = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="bg-slate-900 dark:bg-slate-950 text-white px-6 py-5 flex items-center justify-between border-b border-slate-800 gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-blue-400">
            Verified Payment Gateway
          </p>
          <h3 className="text-lg font-extrabold mt-0.5 leading-snug">
            {step === 'SELECT'
              ? 'কোর্স পেমেন্ট চেকআউট'
              : step === 'ACCOUNT'
              ? `${activeChannel.badgeText} — অ্যাকাউন্ট তথ্য`
              : `${activeChannel.badgeText} — OTP ও পিন যাচাই`}
          </h3>
        </div>
        <div className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 text-emerald-400" />
          OTP + PIN Secured
        </div>
      </div>

      <div className="p-6 space-y-5">
        {/* Course & Pricing Summary */}
        <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-4 border border-slate-200/70 dark:border-slate-700 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Course Title
              </span>
              <p className="font-bold text-slate-900 dark:text-white text-base mt-0.5">
                {course.title}
              </p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 shrink-0 whitespace-nowrap">
              {course.accessDurationDays && course.accessDurationDays > 0
                ? `${course.accessDurationDays} Days Access`
                : 'Full Access'}
            </span>
          </div>

          <div className="border-t border-slate-200/80 dark:border-slate-700 pt-3 space-y-2 text-sm">
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>কোর্স ফি (Course Fee)</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {originalPrice === 0 ? 'Free' : `৳${originalPrice.toLocaleString('en-US')}`}
              </span>
            </div>

            {discountAmount > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>প্রোমো ডিসকাউন্ট ({appliedPromo})</span>
                <span className="font-bold tabular-nums">
                  -৳{discountAmount.toLocaleString('en-US')}
                </span>
              </div>
            )}

            <div className="flex justify-between items-baseline pt-2 border-t border-slate-200/80 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white">
                পরিশোধযোগ্য (Payable Amount)
              </span>
              <span className="text-2xl font-black text-blue-600 dark:text-blue-400 tabular-nums">
                {payableAmount === 0 ? 'Free' : `৳${payableAmount.toLocaleString('en-US')}`}
              </span>
            </div>
          </div>
        </div>

        {step === 'SELECT' && (
          <>
            {/* Coupon Input */}
            {originalPrice > 0 && couponsEnabled && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  কুপন / প্রোমো কোড (Coupon Code)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="কুপন কোড লিখুন"
                    className="flex-1 px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold uppercase tracking-wider focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 outline-none"
                  />
                  <button
                    type="button"
                    disabled={validatingPromo}
                    onClick={() => handleApplyPromo()}
                    className="px-5 py-2.5 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {validatingPromo ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Apply'}
                  </button>
                </div>

                {availableCoupons.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                      সক্রিয় কুপন:
                    </span>
                    {availableCoupons.map((cpn) => (
                      <button
                        key={cpn.id || cpn.code}
                        type="button"
                        onClick={() => {
                          setPromoInput(cpn.code);
                          handleApplyPromo(cpn.code);
                        }}
                        className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors tabular-nums"
                      >
                        {cpn.code} ·{' '}
                        {cpn.discountType === 'PERCENT'
                          ? `${cpn.discountValue}% OFF`
                          : `৳${cpn.discountValue} OFF`}
                      </button>
                    ))}
                  </div>
                )}

                {promoFeedback && (
                  <p
                    className={`text-xs font-semibold flex items-center gap-1.5 pt-1 ${
                      promoFeedback.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {promoFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    {promoFeedback.message}
                  </p>
                )}
              </div>
            )}

            {/* Payment Channel Selector */}
            {payableAmount > 0 && (
              <div className="space-y-2.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  পেমেন্ট মাধ্যম নির্বাচন করুন (Select Payment Method)
                </label>

                <div className="grid grid-cols-1 gap-2">
                  {PAYMENT_CHANNELS.map((ch) => {
                    const selected = channel === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setChannel(ch.id)}
                        className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 ${
                          selected
                            ? `${ch.accentBorder} ${ch.accentSoft} shadow-sm`
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl ${ch.accentBg} text-white flex items-center justify-center shrink-0`}
                          >
                            {renderChannelIcon(ch.id)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                              {ch.label}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {ch.sublabel}
                            </p>
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            selected ? ch.accentBorder : 'border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {selected && <div className={`w-2.5 h-2.5 rounded-full ${ch.dotColor}`} />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {payableAmount <= 0 ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleFreeEnroll}
                className="w-full py-4 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg transition-all disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>অ্যাক্সেস চালু হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <span>ফ্রি এনরোল করুন (Unlock Now)</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    setErrorMsg('পেমেন্ট করার আগে অনুগ্রহ করে লগইন করুন (Login Required)।');
                    return;
                  }
                  if ((channel === 'BKASH' || channel === 'NAGAD') && !walletAccount && user.user_metadata?.mobile) {
                    setWalletAccount(String(user.user_metadata.mobile));
                  }
                  if (channel === 'ATM_CARD' && !cardHolderName && user.user_metadata?.full_name) {
                    setCardHolderName(String(user.user_metadata.full_name));
                  }
                  if (channel === 'BANK' && !bankHolderName && user.user_metadata?.full_name) {
                    setBankHolderName(String(user.user_metadata.full_name));
                  }
                  setErrorMsg(null);
                  setStep('ACCOUNT');
                }}
                className={`w-full py-4 px-6 rounded-2xl text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg transition-all ${activeChannel.accentBg}`}
              >
                <span>
                  {activeChannel.badgeText} পেমেন্ট শুরু করুন (৳{payableAmount.toLocaleString('en-US')})
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </>
        )}

        {step === 'ACCOUNT' && (
          <form onSubmit={handleInitiateChallenge} className="space-y-4">
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-xl ${activeChannel.accentBg} text-white flex items-center justify-center shrink-0`}
                  >
                    {renderChannelIcon(activeChannel.id)}
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {activeChannel.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      ধাপ ১/২: অ্যাকাউন্ট নম্বর ও তথ্য দিন
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('SELECT');
                    setErrorMsg(null);
                  }}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> পরিবর্তন
                </button>
              </div>

              {(channel === 'BKASH' || channel === 'NAGAD') && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                    আপনার {channel === 'BKASH' ? 'বিকাশ (bKash)' : 'নগদ (Nagad)'} অ্যাকাউন্ট নম্বর <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={walletAccount}
                    onChange={(e) => setWalletAccount(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold tabular-nums outline-none focus:border-blue-600"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    পরবর্তী ধাপে ৬-সংখ্যার ভেরিফিকেশন কোড ও আপনার {channel === 'BKASH' ? '৫-সংখ্যার বিকাশ পিন' : '৪-সংখ্যার নগদ পিন'} লাগবে।
                  </p>
                </div>
              )}

              {channel === 'ATM_CARD' && (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      কার্ড নম্বর (Card Number) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="off"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(formatCardDisplay(e.target.value))}
                      placeholder="4532 XXXX XXXX 1234"
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-mono font-bold tabular-nums outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        মেয়াদ (MM/YY) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={5}
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(formatExpiryDisplay(e.target.value))}
                        placeholder="MM/YY"
                        className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-mono font-bold tabular-nums outline-none focus:border-blue-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        CVC / CVV <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="password"
                        required
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={4}
                        value={cardCvc}
                        onChange={(e) => setCardCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="•••"
                        className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-mono font-bold tabular-nums outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      কার্ড হোল্ডারের নাম <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={cardHolderName}
                      onChange={(e) => setCardHolderName(e.target.value)}
                      placeholder="Card Holder Name"
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {channel === 'BANK' && (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      ব্যাংক নির্বাচন করুন <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none focus:border-blue-600"
                    >
                      {BD_BANKS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      ব্যাংক অ্যাকাউন্ট নম্বর / অনলাইন ইউজার আইডি <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value)}
                      placeholder="e.g. 1051070012345"
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-mono font-bold outline-none focus:border-blue-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      অ্যাকাউন্ট হোল্ডারের নাম <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={bankHolderName}
                      onChange={(e) => setBankHolderName(e.target.value)}
                      placeholder="Account Holder Name"
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-semibold outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`w-full py-4 px-6 rounded-2xl text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg transition-all disabled:opacity-60 ${activeChannel.accentBg}`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>ভেরিফিকেশন কোড পাঠানো হচ্ছে...</span>
                </>
              ) : (
                <>
                  <span>ভেরিফিকেশন কোড পাঠান (Send Code)</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}

        {step === 'VERIFY' && (
          <form onSubmit={handleConfirmVerifiedPayment} className="space-y-4">
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl ${activeChannel.accentBg} text-white flex items-center justify-center shrink-0`}
                  >
                    {renderChannelIcon(activeChannel.id)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {maskedTarget || activeChannel.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      ধাপ ২/২: ভেরিফিকেশন কোড ও পিন যাচাই ({formatClock(remainingSec)})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('ACCOUNT');
                    setErrorMsg(null);
                  }}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> পেছনে
                </button>
              </div>

              {/* Delivery Status / Preview Verification Code */}
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/80 space-y-2">
                <p className="text-xs font-semibold text-blue-800 dark:text-blue-200 leading-relaxed">
                  {deliveredVia === 'SMS_GATEWAY'
                    ? 'আপনার মোবাইল নম্বরে ৬-সংখ্যার ভেরিফিকেশন কোড (OTP) পাঠানো হয়েছে।'
                    : deliveredVia === 'SMTP'
                    ? 'আপনার রেজিস্টার্ড ইমেইলে ৬-সংখ্যার ভেরিফিকেশন কোড (OTP) পাঠানো হয়েছে।'
                    : 'ভেরিফিকেশন কোড তৈরি হয়েছে — নিচের ৬-সংখ্যার কোডটি ব্যবহার করুন:'}
                </p>

                {previewOtpCode && (
                  <div className="flex items-center justify-between gap-3 bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-blue-200 dark:border-blue-700">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        Verification Code:
                      </span>
                      <span className="font-mono text-base font-black tracking-[0.2em] text-blue-700 dark:text-blue-300 tabular-nums">
                        {previewOtpCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setVerificationCode(previewOtpCode)}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
                    >
                      Auto Fill
                    </button>
                  </div>
                )}
              </div>

              {/* Verification Code (OTP) Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    ৬-সংখ্যার ভেরিফিকেশন কোড (Verification Code) <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    disabled={resendingCode}
                    onClick={handleResendCode}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${resendingCode ? 'animate-spin' : ''}`} />
                    পুনরায় কোড পাঠান
                  </button>
                </div>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="• • • • • •"
                  className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-center font-mono text-lg font-extrabold tracking-[0.35em] tabular-nums outline-none focus:border-blue-600"
                />
              </div>

              {/* Channel PIN / Password Input */}
              <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  {activeChannel.pinLabel} <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPin ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    inputMode={channel === 'BKASH' || channel === 'NAGAD' ? 'numeric' : 'text'}
                    maxLength={activeChannel.pinMaxLength}
                    value={pinOrPassword}
                    onChange={(e) => {
                      const val =
                        channel === 'BKASH' || channel === 'NAGAD'
                          ? e.target.value.replace(/\D/g, '').slice(0, activeChannel.pinMaxLength)
                          : e.target.value;
                      setPinOrPassword(val);
                    }}
                    placeholder={activeChannel.pinPlaceholder}
                    className="w-full pl-4 pr-11 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-mono font-bold tracking-widest outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeChannel.pinHint}
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`w-full py-4 px-6 rounded-2xl text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg transition-all disabled:opacity-60 ${activeChannel.accentBg}`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>কোড ও পিন যাচাই করে কোর্স আনলক হচ্ছে...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  <span>
                    ভেরিফাই ও ৳{payableAmount.toLocaleString('en-US')} পেমেন্ট কনফার্ম করুন
                  </span>
                </>
              )}
            </button>
          </form>
        )}

        <div className="flex items-center justify-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pt-1">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>OTP ভেরিফিকেশন ও পিন/পাসওয়ার্ড যাচাইয়ের সাথে সাথেই কোর্স আনলক হবে</span>
        </div>
      </div>
    </div>
  );
}
