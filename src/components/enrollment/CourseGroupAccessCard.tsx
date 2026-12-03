import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { sanitizeExternalUrl } from '../../lib/catalogSync';

export type GroupVerificationStatus = 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';

export interface CourseGroupAccessData {
  enrollmentId: string;
  courseTitle?: string;
  fbGroupUrl?: string;
  telegramGroupUrl?: string;
  groupJoinCode?: string | null;
  groupVerificationStatus?: GroupVerificationStatus;
  groupMemberHandle?: string | null;
  groupPlatformSubmitted?: 'FACEBOOK' | 'TELEGRAM' | null;
  groupSubmittedAt?: string | null;
  groupReviewedAt?: string | null;
  groupReviewNote?: string | null;
}

interface Props {
  userId: string;
  access: CourseGroupAccessData;
  compact?: boolean;
  onUpdated?: (updated: Partial<CourseGroupAccessData>) => void;
}

export default function CourseGroupAccessCard({
  userId,
  access,
  compact = false,
  onUpdated,
}: Props) {
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [platform, setPlatform] = useState<'FACEBOOK' | 'TELEGRAM'>(
    access.groupPlatformSubmitted || (access.fbGroupUrl ? 'FACEBOOK' : 'TELEGRAM')
  );
  const [handleInput, setHandleInput] = useState(access.groupMemberHandle || '');
  const [otpInput, setOtpInput] = useState(access.groupJoinCode || '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const safeFbUrl = sanitizeExternalUrl(access.fbGroupUrl);
  const safeTgUrl = sanitizeExternalUrl(access.telegramGroupUrl);
  const status: GroupVerificationStatus = access.groupVerificationStatus || 'PENDING';
  const otp = access.groupJoinCode || '';

  const handleCopyOtp = () => {
    if (!otp) return;
    navigator.clipboard?.writeText(otp).catch(() => {});
    setCopiedOtp(true);
    setTimeout(() => setCopiedOtp(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!handleInput.trim()) {
      setErrorMsg('আপনার Facebook বা Telegram প্রোফাইল নাম / ইউজারনেম লিখুন।');
      return;
    }
    if (!otpInput.trim()) {
      setErrorMsg('ভেরিফিকেশন OTP কোড লিখুন।');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/payments/enrollments/${encodeURIComponent(access.enrollmentId)}/submit-group-otp`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId,
            submittedOtp: otpInput.trim(),
            memberHandle: handleInput.trim(),
            platform,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'OTP সাবমিট করা যায়নি।');
        return;
      }

      setSuccessMsg(
        data.message || 'আপনার গ্রুপ OTP যাচাইয়ের জন্য অ্যাডমিনের কাছে পাঠানো হয়েছে!'
      );
      if (onUpdated && data.enrollment) {
        onUpdated({
          groupVerificationStatus: data.enrollment.groupVerificationStatus || 'SUBMITTED',
          groupMemberHandle: data.enrollment.groupMemberHandle || handleInput.trim(),
          groupPlatformSubmitted: data.enrollment.groupPlatformSubmitted || platform,
          groupSubmittedAt: data.enrollment.groupSubmittedAt || new Date().toISOString(),
        });
      }
    } catch {
      setErrorMsg('নেটওয়ার্ক ত্রুটির কারণে সাবমিট করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${
        compact ? 'p-4 space-y-4' : 'p-5 sm:p-6 space-y-5'
      }`}
    >
      {/* Header + Verification State */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
              প্রাইভেট কোর্স গ্রুপ অ্যাক্সেস ও OTP ভেরিফিকেশন
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              নিচের গ্রুপ লিংকে গিয়ে জয়েন রিকোয়েস্ট দিন এবং আপনার অটো-জেনারেটেড OTP কোড দিয়ে ভেরিফাই করুন।
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {status === 'APPROVED' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
              <ShieldCheck className="w-4 h-4" />
              অ্যাডমিন অনুমোদিত (Verified)
            </span>
          ) : status === 'SUBMITTED' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-bold">
              <Clock className="w-4 h-4" />
              যাচাইয়ের অপেক্ষায় (Pending Review)
            </span>
          ) : status === 'REJECTED' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-bold">
              <ShieldAlert className="w-4 h-4" />
              পুনরায় সাবমিট করুন
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-xs font-bold">
              <Clock className="w-4 h-4" />
              OTP ভেরিফিকেশন বাকি
            </span>
          )}
        </div>
      </div>

      {/* OTP Code + Group Links Row */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
        <div className="md:col-span-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              আপনার গ্রুপ OTP কোড
            </p>
            <p className="text-2xl font-mono font-extrabold text-slate-900 dark:text-white tracking-[0.22em] tabular-nums mt-0.5">
              {otp || '------'}
            </p>
          </div>
          {otp && (
            <button
              type="button"
              onClick={handleCopyOtp}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-500 inline-flex items-center gap-1.5 shrink-0"
            >
              {copiedOtp ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {safeFbUrl ? (
            <a
              href={safeFbUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl bg-[#1877F2] hover:bg-[#1464cf] text-white px-4 py-3 flex items-center justify-between gap-2 text-xs font-bold transition-colors"
            >
              <span>Facebook Private Group-এ যান</span>
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          ) : (
            <div className="rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-4 py-3 text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center">
              Facebook গ্রুপ লিংক এখনো সেট করা হয়নি
            </div>
          )}

          {safeTgUrl ? (
            <a
              href={safeTgUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl bg-[#229ED9] hover:bg-[#1b87bc] text-white px-4 py-3 flex items-center justify-between gap-2 text-xs font-bold transition-colors"
            >
              <span>Telegram Private Group-এ যান</span>
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          ) : (
            <div className="rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-4 py-3 text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center">
              Telegram গ্রুপ লিংক এখনো সেট করা হয়নি
            </div>
          )}
        </div>
      </div>

      {/* Review Note if Rejected */}
      {status === 'REJECTED' && access.groupReviewNote && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
          অ্যাডমিন নোট: {access.groupReviewNote}
        </div>
      )}

      {/* Submission / Verified State */}
      {status === 'APPROVED' ? (
        <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            অভিনন্দন! আপনার গ্রুপ রিকোয়েস্ট ({access.groupMemberHandle || 'Verified Member'}) অ্যাডমিন কর্তৃক ভেরিফাই ও অনুমোদিত হয়েছে।
          </span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                কোন গ্রুপে জয়েন করেছেন?
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as 'FACEBOOK' | 'TELEGRAM')}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
              >
                <option value="FACEBOOK">Facebook Group</option>
                <option value="TELEGRAM">Telegram Group</option>
              </select>
            </div>

            <div className="sm:col-span-5">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                আপনার FB / Telegram নাম বা @username *
              </label>
              <input
                type="text"
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="যেমন: Md. Tariqul / @tariq_science"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                OTP কোড *
              </label>
              <input
                type="text"
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white tabular-nums outline-none focus:border-blue-600"
              />
            </div>

            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={submitting || !otp}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{status === 'SUBMITTED' ? 'আপডেট' : 'ভেরিফাই দিন'}</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs font-bold text-red-600 dark:text-red-400">{errorMsg}</p>
          )}
          {successMsg && (
            <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
              {successMsg}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
