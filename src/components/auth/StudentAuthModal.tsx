import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mail,
  Phone,
  Lock,
  X,
  ArrowRight,
  ShieldCheck,
  Loader2,
  KeyRound,
  User as UserIcon,
  Eye,
  EyeOff,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { getLocalMaxStudentRoll, useAuth } from './AuthProvider';

interface StudentAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalMode = 'otp' | 'password' | 'forgot';
type OtpStep = 'TARGET' | 'VERIFY' | 'SETUP';
type ForgotStep = 'TARGET' | 'VERIFY' | 'NEW_PASS';

export default function StudentAuthModal({ isOpen, onClose }: StudentAuthModalProps) {
  const { setStudentAuthenticated } = useAuth();
  const [modalMode, setModalMode] = useState<ModalMode>('otp');
  const [channel, setChannel] = useState<'email' | 'phone'>('phone');
  const [otpStep, setOtpStep] = useState<OtpStep>('TARGET');
  const [forgotStep, setForgotStep] = useState<ForgotStep>('TARGET');

  // Target & OTP verification state
  const [identifier, setIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [maskedTarget, setMaskedTarget] = useState('');
  const [fromTarget, setFromTarget] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [deliveredVia, setDeliveredVia] = useState<string>('');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // Post-OTP User ID & Password Setup
  const [setupTicket, setSetupTicket] = useState('');
  const [customUserId, setCustomUserId] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showSetupPass, setShowSetupPass] = useState(false);

  // Forgot Password Reset
  const [resetTicket, setResetTicket] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);

  // Next-time Password Login
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'info' | 'success'; message: string } | null>(
    null
  );

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const resetModalState = () => {
    setOtpStep('TARGET');
    setForgotStep('TARGET');
    setChallengeId('');
    setFromTarget('');
    setOtpCode('');
    setPreviewCode(null);
    setSetupTicket('');
    setSetupPassword('');
    setSetupConfirmPassword('');
    setResetTicket('');
    setResetPassword('');
    setResetConfirmPassword('');
    setFeedback(null);
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFeedback(null);

    const target = identifier.trim();
    if (!target) {
      setFeedback({
        type: 'error',
        message:
          channel === 'email'
            ? 'অনুগ্রহ করে আপনার ইমেইল ঠিকানা লিখুন।'
            : 'অনুগ্রহ করে আপনার মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          identifier: target,
          fullName: fullName.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.challengeId) {
        setFeedback({ type: 'error', message: data.error || 'OTP পাঠানো যায়নি।' });
        return;
      }

      setChallengeId(data.challengeId);
      setMaskedTarget(data.maskedTarget || target);
      setFromTarget(data.fromTarget || '');
      setDeliveredVia(data.deliveredVia || 'PREVIEW_FALLBACK');
      setPreviewCode(data.previewCode || null);
      setOtpCode('');
      setCooldown(15);
      setOtpStep('VERIFY');
      setFeedback({
        type: 'info',
        message: `${data.maskedTarget || target} নম্বরে/ইমেইলে দ্রুত ৬-সংখ্যার OTP পাঠানো হয়েছে।`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (otpCode.trim().length !== 6) {
      setFeedback({ type: 'error', message: '৬-সংখ্যার OTP কোড লিখুন।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'OTP ভেরিফিকেশন ব্যর্থ হয়েছে।' });
        return;
      }

      if (data.needsPasswordSetup && data.setupTicket) {
        setSetupTicket(data.setupTicket);
        setCustomUserId(data.suggestedUserId || '');
        if (!fullName && data.fullNameHint) {
          setFullName(data.fullNameHint);
        }
        setOtpStep('SETUP');
        setFeedback({
          type: 'success',
          message: 'OTP সফলভাবে ভেরিফাই হয়েছে! পরবর্তী লগইনের জন্য আপনার User ID ও Password সেট করুন।',
        });
        return;
      }

      if (data.authenticated && data.user) {
        setStudentAuthenticated(data.token || '', data.user);
        resetModalState();
        onClose();
      }
    } catch {
      setFeedback({ type: 'error', message: 'OTP ভেরিফাই করা যায়নি।' });
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteCredentialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(customUserId.trim())) {
      setFeedback({
        type: 'error',
        message: 'User ID ৩ থেকে ৩২ অক্ষরের মধ্যে হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
      });
      return;
    }
    if (setupPassword.length < 6) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড দুটি মিলছে না।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/complete-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          setupTicket,
          userId: customUserId.trim(),
          password: setupPassword,
          fullName: fullName.trim() || undefined,
          clientMaxRoll: getLocalMaxStudentRoll(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.authenticated || !data.user) {
        setFeedback({ type: 'error', message: data.error || 'অ্যাকাউন্ট সেটআপ করা যায়নি।' });
        return;
      }

      setStudentAuthenticated(data.token || '', data.user);
      resetModalState();
      onClose();
    } catch {
      setFeedback({ type: 'error', message: 'অ্যাকাউন্ট সেটআপ করতে নেটওয়ার্ক সমস্যা হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/login-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          identifier: loginIdentifier.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.requiresOtp) {
          setModalMode('otp');
        }
        setFeedback({ type: 'error', message: data.error || 'লগইন তথ্য সঠিক নয়।' });
        return;
      }

      if (data.authenticated && data.user) {
        setStudentAuthenticated(data.token || '', data.user);
        resetModalState();
        onClose();
      }
    } catch {
      setFeedback({ type: 'error', message: 'লগইন সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleSendForgotOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFeedback(null);
    const target = identifier.trim();
    if (!target) {
      setFeedback({
        type: 'error',
        message:
          channel === 'email'
            ? 'পাসওয়ার্ড রিসেট করতে নিবন্ধিত ইমেইল লিখুন।'
            : 'পাসওয়ার্ড রিসেট করতে নিবন্ধিত মোবাইল নম্বর লিখুন।',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          identifier: target,
          purpose: 'reset',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.challengeId) {
        setFeedback({ type: 'error', message: data.error || 'রিসেট OTP পাঠানো যায়নি।' });
        return;
      }

      setChallengeId(data.challengeId);
      setMaskedTarget(data.maskedTarget || target);
      setFromTarget(data.fromTarget || '');
      setDeliveredVia(data.deliveredVia || 'PREVIEW_FALLBACK');
      setPreviewCode(data.previewCode || null);
      setOtpCode('');
      setCooldown(15);
      setForgotStep('VERIFY');
      setFeedback({
        type: 'info',
        message: `${data.maskedTarget || target} নম্বরে/ইমেইলে পাসওয়ার্ড রিসেট OTP পাঠানো হয়েছে।`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (otpCode.trim().length !== 6) {
      setFeedback({ type: 'error', message: '৬-সংখ্যার OTP কোড লিখুন।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.resetTicket) {
        setFeedback({ type: 'error', message: data.error || 'রিসেট OTP যাচাই ব্যর্থ হয়েছে।' });
        return;
      }

      setResetTicket(data.resetTicket);
      setForgotStep('NEW_PASS');
      setFeedback({
        type: 'success',
        message: 'OTP যাচাই সম্পন্ন হয়েছে! এখন নতুন পাসওয়ার্ড সেট করুন।',
      });
    } catch {
      setFeedback({ type: 'error', message: 'OTP যাচাই করা যায়নি।' });
    } finally {
      setLoading(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (resetPassword.length < 6) {
      setFeedback({ type: 'error', message: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (resetPassword !== resetConfirmPassword) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড দুটি মিলছে না।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          resetTicket,
          newPassword: resetPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.authenticated || !data.user) {
        setFeedback({ type: 'error', message: data.error || 'পাসওয়ার্ড রিসেট করা যায়নি।' });
        return;
      }

      setStudentAuthenticated(data.token || '', data.user);
      resetModalState();
      onClose();
    } catch {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড রিসেট করতে সমস্যা হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const modalTree = (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/80 backdrop-blur-md"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-md rounded-[2.5rem] shadow-2xl overflow-hidden my-6"
          >
            {/* Header */}
            <div className="relative bg-gradient-to-br from-blue-600 to-indigo-900 px-8 pt-10 pb-7 text-center">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close login modal"
                className="absolute top-5 right-5 p-2 bg-white/15 hover:bg-white/25 text-white rounded-full transition-colors"
              >
                <X size={18} />
              </button>

              <h2 className="text-2xl sm:text-3xl font-black text-white uppercase italic tracking-tight leading-none mb-2">
                {modalMode === 'forgot'
                  ? 'Reset Password'
                  : otpStep === 'SETUP'
                  ? 'Set User ID & Password'
                  : modalMode === 'otp'
                  ? 'Student OTP Access'
                  : 'Student Login'}
              </h2>
              <p className="text-blue-100/80 text-[11px] font-bold tracking-wide">
                {modalMode === 'forgot'
                  ? 'নিবন্ধিত ইমেইল বা ফোন নম্বরে OTP যাচাই করে নতুন পাসওয়ার্ড দিন'
                  : otpStep === 'SETUP'
                  ? 'ভবিষ্যতে দ্রুত লগইনের জন্য User ID ও Password সেট করুন'
                  : 'Email অথবা Phone Number + OTP ভেরিফিকেশনের মাধ্যমে প্রবেশ করুন'}
              </p>
            </div>

            <div className="p-7 sm:p-8 space-y-5">
              {/* Primary Auth Mode Switch (OTP Verification vs Password Login) */}
              {otpStep !== 'SETUP' && modalMode !== 'forgot' && (
                <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('otp');
                      setFeedback(null);
                    }}
                    className={`py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all ${
                      modalMode === 'otp'
                        ? 'bg-white dark:bg-slate-900 shadow-sm text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Email / Phone OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('password');
                      setFeedback(null);
                    }}
                    className={`py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all ${
                      modalMode === 'password'
                        ? 'bg-white dark:bg-slate-900 shadow-sm text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    User ID / Password
                  </button>
                </div>
              )}

              {feedback && (
                <div
                  role="alert"
                  className={`px-4 py-3 rounded-xl text-xs font-bold border ${
                    feedback.type === 'error'
                      ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                      : feedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {feedback.message}
                </div>
              )}

              {modalMode === 'otp' ? (
                otpStep === 'TARGET' ? (
                  <form onSubmit={handleSendOtp} className="space-y-4">
                    {/* Email vs Phone Selector */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('phone');
                          setIdentifier('');
                          setFeedback(null);
                        }}
                        className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                          channel === 'phone'
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Phone size={14} /> Phone
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('email');
                          setIdentifier('');
                          setFeedback(null);
                        }}
                        className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                          channel === 'email'
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Mail size={14} /> Email
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        {channel === 'phone' ? 'Student Phone Number' : 'Student Email Address'}
                      </label>
                      <div className="relative">
                        {channel === 'phone' ? (
                          <Phone
                            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                            size={17}
                          />
                        ) : (
                          <Mail
                            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                            size={17}
                          />
                        )}
                        <input
                          type={channel === 'email' ? 'email' : 'tel'}
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder={channel === 'phone' ? '017XXXXXXXX' : 'name@example.com'}
                          className="w-full pl-11 pr-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Full Name (নতুন হলে নাম লিখুন)
                      </label>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Arifur Rahman"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-semibold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <span>Send Fast OTP</span>
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  </form>
                ) : otpStep === 'VERIFY' ? (
                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
                      <p className="font-bold text-slate-700 dark:text-slate-200">
                        Verification Target:{' '}
                        <span className="font-mono text-blue-600 dark:text-blue-400">
                          {maskedTarget}
                        </span>
                      </p>
                      {fromTarget && (
                        <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          প্রেরক (From):{' '}
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            {fromTarget}
                          </span>
                        </p>
                      )}
                      {deliveredVia === 'PREVIEW_FALLBACK' && previewCode ? (
                        <p className="mt-1.5 font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                          Fast Preview OTP: {previewCode}
                        </p>
                      ) : deliveredVia === 'PREVIEW_FALLBACK' ? (
                        <p className="mt-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400 leading-relaxed">
                          লাইভ ইমেইল/SMS OTP পাঠানোর জন্য <span className="font-bold">Admin Panel &rarr; Site Settings &rarr; Fixed OTP Sender</span>-এ SMTP বা SMS Gateway সেট করুন (অথবা সার্ভার <code className="font-mono">.env</code>-এ যোগ করুন)।
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                          6-Digit OTP Code
                        </label>
                        {cooldown > 0 && (
                          <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                            Resend in {cooldown}s
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoFocus
                        required
                        value={otpCode}
                        onChange={(e) =>
                          setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                        }
                        placeholder="000000"
                        className="w-full px-4 py-4 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl outline-none font-mono font-black text-center text-2xl tracking-[0.45em] text-blue-600 dark:text-blue-400 tabular-nums"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading || otpCode.length !== 6}
                      className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <CheckCircle2 size={16} />
                          <span>Confirm OTP &amp; Continue</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setOtpStep('TARGET');
                          setOtpCode('');
                          setFeedback(null);
                        }}
                        className="font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        &larr; নম্বর/ইমেইল পরিবর্তন
                      </button>

                      <button
                        type="button"
                        disabled={cooldown > 0 || loading}
                        onClick={() => handleSendOtp()}
                        className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 disabled:opacity-40"
                      >
                        <RefreshCw size={12} />
                        <span>Resend OTP</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleCompleteCredentialSetup} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="আপনার পূর্ণ নাম"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Choose User ID (পরবর্তী লগইনের জন্য) *
                      </label>
                      <div className="relative">
                        <UserIcon
                          className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                          size={16}
                        />
                        <input
                          type="text"
                          required
                          value={customUserId}
                          onChange={(e) =>
                            setCustomUserId(e.target.value.replace(/[^a-zA-Z0-9_.-]/g, ''))
                          }
                          placeholder="e.g. rahim_hsc26"
                          className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-mono font-bold text-sm text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Set Password (কমপক্ষে ৬ অক্ষর) *
                      </label>
                      <div className="relative">
                        <Lock
                          className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                          size={16}
                        />
                        <input
                          type={showSetupPass ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={setupPassword}
                          onChange={(e) => setSetupPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-11 pr-11 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSetupPass((v) => !v)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showSetupPass ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Confirm Password *
                      </label>
                      <input
                        type={showSetupPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <KeyRound size={16} />
                          <span>Save Credentials &amp; Login</span>
                        </>
                      )}
                    </button>
                  </form>
                )
              ) : modalMode === 'forgot' ? (
                forgotStep === 'TARGET' ? (
                  <form onSubmit={handleSendForgotOtp} className="space-y-4">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('phone');
                          setIdentifier('');
                          setFeedback(null);
                        }}
                        className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                          channel === 'phone'
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Phone size={14} /> Phone
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('email');
                          setIdentifier('');
                          setFeedback(null);
                        }}
                        className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                          channel === 'email'
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Mail size={14} /> Email
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        {channel === 'phone' ? 'Registered Phone Number' : 'Registered Email Address'}
                      </label>
                      <input
                        type={channel === 'email' ? 'email' : 'tel'}
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={channel === 'phone' ? '017XXXXXXXX' : 'name@example.com'}
                        className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? <Loader2 className="animate-spin" size={18} /> : <span>Send Reset OTP</span>}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setModalMode('password');
                        setFeedback(null);
                      }}
                      className="w-full text-center text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      &larr; পাসওয়ার্ড লগইনে ফিরে যান
                    </button>
                  </form>
                ) : forgotStep === 'VERIFY' ? (
                  <form onSubmit={handleVerifyForgotOtp} className="space-y-4">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
                      <p className="font-bold text-slate-700 dark:text-slate-200">
                        Reset Target:{' '}
                        <span className="font-mono text-blue-600 dark:text-blue-400">{maskedTarget}</span>
                      </p>
                      {fromTarget && (
                        <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          প্রেরক (From):{' '}
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            {fromTarget}
                          </span>
                        </p>
                      )}
                      {deliveredVia === 'PREVIEW_FALLBACK' && previewCode ? (
                        <p className="mt-1.5 font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                          Fast Preview OTP: {previewCode}
                        </p>
                      ) : deliveredVia === 'PREVIEW_FALLBACK' ? (
                        <p className="mt-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400 leading-relaxed">
                          লাইভ ইমেইল/SMS OTP পাঠানোর জন্য <span className="font-bold">Admin Panel &rarr; Site Settings &rarr; Fixed OTP Sender</span>-এ SMTP বা SMS Gateway সেট করুন (অথবা সার্ভার <code className="font-mono">.env</code>-এ যোগ করুন)।
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                          6-Digit Reset OTP
                        </label>
                        {cooldown > 0 && (
                          <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                            Resend in {cooldown}s
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoFocus
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full px-4 py-4 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl outline-none font-mono font-black text-center text-2xl tracking-[0.45em] text-blue-600 dark:text-blue-400 tabular-nums"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading || otpCode.length !== 6}
                      className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? <Loader2 className="animate-spin" size={18} /> : <span>Verify OTP</span>}
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setForgotStep('TARGET');
                          setOtpCode('');
                          setFeedback(null);
                        }}
                        className="font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        &larr; নম্বর/ইমেইল পরিবর্তন
                      </button>
                      <button
                        type="button"
                        disabled={cooldown > 0 || loading}
                        onClick={() => handleSendForgotOtp()}
                        className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 disabled:opacity-40"
                      >
                        <RefreshCw size={12} />
                        <span>Resend OTP</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleCompletePasswordReset} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        New Password (কমপক্ষে ৬ অক্ষর) *
                      </label>
                      <div className="relative">
                        <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                        <input
                          type={showResetPass ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-11 pr-11 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPass((v) => !v)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showResetPass ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Confirm New Password *
                      </label>
                      <input
                        type={showResetPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <KeyRound size={16} />
                          <span>Save New Password &amp; Login</span>
                        </>
                      )}
                    </button>
                  </form>
                )
              ) : (
                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                      User ID, Email, or Phone Number
                    </label>
                    <div className="relative">
                      <UserIcon
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                        size={16}
                      />
                      <input
                        type="text"
                        required
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="user_id / email / 017XXXXXXXX"
                        className="w-full pl-11 pr-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setModalMode('forgot');
                          setForgotStep('TARGET');
                          setOtpCode('');
                          setPreviewCode(null);
                          setFeedback(null);
                        }}
                        className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        পাসওয়ার্ড ভুলে গেছেন? (Forgot Password)
                      </button>
                    </div>
                    <div className="relative">
                      <Lock
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                        size={16}
                      />
                      <input
                        type={showLoginPass ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-11 pr-11 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPass((v) => !v)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showLoginPass ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                  >
                    {loading ? (
                      <Loader2 className="animate-spin" size={18} />
                    ) : (
                      <>
                        <span>Login Now</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                    পাসওয়ার্ড সেট করা না থাকলে প্রথমে{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setModalMode('otp');
                        setOtpStep('TARGET');
                        setFeedback(null);
                      }}
                      className="text-blue-600 dark:text-blue-400 font-bold hover:underline"
                    >
                      OTP Verification
                    </button>{' '}
                    করুন।
                  </p>
                </form>
              )}

              <div className="flex items-center justify-center gap-2 py-3 px-4 bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700">
                <ShieldCheck className="text-emerald-500 shrink-0" size={14} />
                <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider leading-none">
                  OTP Verified &amp; Encrypted Student Access
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalTree, document.body);
}
