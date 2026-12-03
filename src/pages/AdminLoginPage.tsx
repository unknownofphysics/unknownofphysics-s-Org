import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../components/auth/AuthProvider';
import {
  ShieldCheck,
  Lock,
  User,
  ArrowRight,
  ArrowLeft,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Mail,
  Phone,
  KeyRound,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { DEFAULT_SITE_SETTINGS, loadSettingsSynced } from '../lib/catalogSync';

type LoginPhase = 'LOADING' | 'SETUP' | 'CREDENTIALS' | 'EMAIL_OTP';

export default function AdminLoginPage() {
  const [phase, setPhase] = useState<LoginPhase>('LOADING');
  const [adminEmail, setAdminEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupEmail, setSetupEmail] = useState('msmehedihasan67.edu@gmail.com');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // OTP channel & capabilities from server status
  const [otpChannel, setOtpChannel] = useState<'email' | 'phone'>('email');
  const [activeOtpChannel, setActiveOtpChannel] = useState<'email' | 'phone'>('email');
  const [email2faEnabled, setEmail2faEnabled] = useState(true);
  const [phone2faEnabled, setPhone2faEnabled] = useState(false);
  const [hasAdminPhone, setHasAdminPhone] = useState(false);
  const [maskedPhone, setMaskedPhone] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [senderPhone, setSenderPhone] = useState('');

  // Step 2: Email / Phone 2FA OTP state
  const [challengeId, setChallengeId] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [fromTarget, setFromTarget] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [deliveredVia, setDeliveredVia] = useState<'SMTP' | 'SMS_GATEWAY' | 'PREVIEW_FALLBACK'>('SMTP');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);

  const [error, setError] = useState('');
  const [isBlockedError, setIsBlockedError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_SITE_SETTINGS);
  const { setAdminAuthenticated, isAdmin, user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    let mounted = true;
    loadSettingsSynced().then((loaded) => {
      if (mounted && loaded) {
        setSettings({ ...DEFAULT_SITE_SETTINGS, ...loaded });
      }
    });

    fetch('/api/admin/auth/status', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => res.json())
      .then((data) => {
        if (!mounted) return;
        setPhase(data.setupRequired ? 'SETUP' : 'CREDENTIALS');
        if (data.usernameHint && !username) {
          setUsername(data.usernameHint);
        }
        if (data.maskedEmail) {
          setMaskedEmail(data.maskedEmail);
        }
        setEmail2faEnabled(
          typeof data.emailVerificationEnabled === 'boolean' ? data.emailVerificationEnabled : true
        );
        setPhone2faEnabled(Boolean(data.phoneVerificationEnabled));
        setHasAdminPhone(Boolean(data.hasAdminPhone));
        setMaskedPhone(data.maskedPhone || '');
        setSenderEmail(data.senderEmail || '');
        setSenderPhone(data.senderPhone || '');
        if (data.defaultOtpChannel === 'phone' && data.hasAdminPhone) {
          setOtpChannel('phone');
        } else if (data.phoneVerificationEnabled && !data.emailVerificationEnabled && data.hasAdminPhone) {
          setOtpChannel('phone');
        } else {
          setOtpChannel('email');
        }
      })
      .catch(() => {
        if (mounted) setPhase('CREDENTIALS');
      });

    return () => {
      mounted = false;
    };
  }, []);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Admin password must be at least 8 characters long.');
      return;
    }
    if (password !== setupConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: username.trim(),
          adminEmail: setupEmail.trim(),
          adminPhone: setupPhone.trim() || undefined,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to complete admin setup.');
        setSubmitting(false);
        return;
      }

      if (data.authenticated && data.token && data.admin) {
        setAdminAuthenticated(data.token, data.admin);
        navigate('/admin');
        return;
      }

      setChallengeId(data.challengeId);
      setActiveOtpChannel(data.channel === 'phone' ? 'phone' : 'email');
      setMaskedEmail(data.maskedTarget || data.maskedEmail || '');
      setFromTarget(data.fromTarget || '');
      setDeliveredVia(data.deliveredVia || 'SMTP');
      setPreviewCode(data.previewCode || null);
      setOtpCode('');
      setPhase('EMAIL_OTP');
    } catch {
      setError('Network error while saving admin security.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsBlockedError(false);
    setSubmitting(true);

    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: adminEmail.trim(),
          username: username.trim(),
          password,
          otpChannel,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.setupRequired) {
          setPhase('SETUP');
        }
        setIsBlockedError(Boolean(data.blocked || res.status === 403));
        setError(data.error || 'Invalid Admin credentials.');
        setSubmitting(false);
        return;
      }

      if (data.authenticated && data.token && data.admin) {
        setAdminAuthenticated(data.token, data.admin);
        navigate('/admin');
        return;
      }

      if ((data.requiresEmailVerification || data.requiresOtpVerification) && data.challengeId) {
        setChallengeId(data.challengeId);
        setActiveOtpChannel(data.channel === 'phone' ? 'phone' : 'email');
        setMaskedEmail(data.maskedTarget || data.maskedEmail || '');
        setFromTarget(data.fromTarget || '');
        setDeliveredVia(data.deliveredVia || 'SMTP');
        setPreviewCode(data.previewCode || null);
        setOtpCode('');
        setPhase('EMAIL_OTP');
      }
    } catch {
      setError('Unable to reach verification server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/admin/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Verification code mismatch.');
        setSubmitting(false);
        return;
      }

      if (data.authenticated && data.token && data.admin) {
        setAdminAuthenticated(data.token, data.admin);
        navigate('/admin');
        return;
      }
      setError('Authentication response incomplete.');
    } catch {
      setError('Failed to verify email code. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!challengeId || resendLoading) return;
    setResendLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/auth/resend-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not resend verification code.');
      } else {
        setDeliveredVia(data.deliveredVia || 'SMTP');
        setPreviewCode(data.previewCode || null);
        if (data.fromTarget) setFromTarget(data.fromTarget);
        if (data.maskedTarget) setMaskedEmail(data.maskedTarget);
      }
    } catch {
      setError('Network error while resending code.');
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060911] text-slate-100 relative overflow-hidden flex flex-col justify-between selection:bg-blue-500/30 selection:text-white">
      {/* Subtle Architectural Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_-10%,rgba(37,99,235,0.16),transparent_65%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Minimal Header Strip */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 pt-8 flex items-center justify-between gap-6">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg px-2 py-1.5 -ml-2"
        >
          <ArrowLeft size={15} />
          <span>Back to {settings.ownerOrganization || 'Unknown Of Physics'}</span>
        </Link>

        <span className="text-xs font-medium text-slate-500 tracking-wide whitespace-nowrap shrink-0">
          2-Factor Administrative Portal
        </span>
      </header>

      {/* Main Centered Split Canvas */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 sm:px-10 py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          {/* Left Column: Brand & Governance Overview */}
          <motion.section
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 space-y-8"
          >
            <div className="flex items-center gap-4">
              {settings.logoUrl ? (
                <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={settings.logoUrl}
                    alt={settings.ownerOrganization || 'Unknown Of Physics'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-white/10 flex items-center justify-center text-blue-400 shrink-0">
                  <ShieldCheck size={24} />
                </div>
              )}

              <div>
                <p className="text-base font-bold text-white tracking-tight">
                  {settings.ownerOrganization || 'Unknown Of Physics'}
                </p>
                <p className="text-[11px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
                  EDUCATION FOR THE NEXT GENERATION
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <h1
                className="font-bold text-white tracking-tight leading-[1.12] [text-wrap:balance]"
                style={{ fontSize: 'clamp(2rem, 3.4vw, 2.85rem)' }}
              >
                Executive control with email-verified security.
              </h1>
              <p className="text-sm sm:text-base text-slate-400 leading-relaxed max-w-lg">
                Administrator sessions are protected by server-side credential verification and one-time email verification codes before unlocking console controls.
              </p>
            </div>

            <div className="divide-y divide-white/[0.08] border-t border-b border-white/[0.08] max-w-lg">
              <div className="py-4 flex items-baseline gap-4">
                <span className="font-mono text-xs text-blue-400 tabular-nums shrink-0">01</span>
                <div>
                  <p className="text-sm font-semibold text-slate-200">Two-Step Verification</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Server-hashed credentials paired with a 6-digit verification code sent to your admin email.
                  </p>
                </div>
              </div>
              <div className="py-4 flex items-baseline gap-4">
                <span className="font-mono text-xs text-blue-400 tabular-nums shrink-0">02</span>
                <div>
                  <p className="text-sm font-semibold text-slate-200">Exam &amp; Coupon Governance</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Publish high-concurrency live exams, toggle coupon campaigns, and adjust percentage discounts.
                  </p>
                </div>
              </div>
              <div className="py-4 flex items-baseline gap-4">
                <span className="font-mono text-xs text-blue-400 tabular-nums shrink-0">03</span>
                <div>
                  <p className="text-sm font-semibold text-slate-200">Curriculum &amp; Access Control</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Manage subjects, video lectures, PDFs, student records, and automated enrollment orders.
                  </p>
                </div>
              </div>
            </div>
          </motion.section>

          {/* Right Column: Dark Entrance Surface */}
          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6"
          >
            <div className="w-full max-w-md mx-auto lg:ml-auto bg-[#0C1220] border border-white/[0.09] rounded-3xl p-8 sm:p-10 shadow-2xl shadow-black/70">
              {isAdmin && user ? (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400">
                      <CheckCircle2 size={15} />
                      <span>Verified Session</span>
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                      Admin Entrance
                    </h2>
                  </div>

                  <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-3">
                    <CheckCircle2 size={18} className="text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-emerald-200">
                        Active Admin Session
                      </p>
                      <p className="text-xs text-emerald-300/80 mt-0.5">
                        Signed in as {user.email}. You can enter the dashboard directly.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('/admin')}
                    className="w-full py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-all duration-150 flex items-center justify-center gap-2.5 whitespace-nowrap"
                  >
                    <span>Open Admin Console</span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              ) : phase === 'LOADING' ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3">
                  <Loader2 className="w-7 h-7 text-blue-400 animate-spin" />
                  <p className="text-xs text-slate-400">Checking security status...</p>
                </div>
              ) : phase === 'SETUP' ? (
                <>
                  <div className="mb-7 space-y-2">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-400">
                      <ShieldCheck size={15} />
                      <span>Initial Security Setup</span>
                    </div>
                    <h2 className="text-2xl font-bold text-white tracking-tight">
                      Claim Admin Access
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-400">
                      Set your administrator password and verification email. This one-time setup locks automatically afterward.
                    </p>
                  </div>

                  <form onSubmit={handleSetupSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="setup-username" className="text-xs font-medium text-slate-300 flex items-center gap-2">
                        <User size={13} className="text-slate-400" />
                        <span>Admin ID</span>
                      </label>
                      <input
                        id="setup-username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                        placeholder="admin"
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="setup-email" className="text-xs font-medium text-slate-300 flex items-center gap-2">
                        <Mail size={13} className="text-slate-400" />
                        <span>Verification Email</span>
                      </label>
                      <input
                        id="setup-email"
                        type="email"
                        value={setupEmail}
                        onChange={(e) => setSetupEmail(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                        placeholder="admin@domain.com"
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="setup-phone" className="text-xs font-medium text-slate-300 flex items-center gap-2">
                        <Phone size={13} className="text-slate-400" />
                        <span>Verification Phone Number (Optional SMS OTP)</span>
                      </label>
                      <input
                        id="setup-phone"
                        type="tel"
                        value={setupPhone}
                        onChange={(e) => setSetupPhone(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                        placeholder="017XXXXXXXX"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="setup-pass" className="text-xs font-medium text-slate-300 flex items-center gap-2">
                        <Lock size={13} className="text-slate-400" />
                        <span>Create Strong Password (min 8 chars)</span>
                      </label>
                      <div className="relative">
                        <input
                          id="setup-pass"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full pl-4 pr-11 py-3 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 outline-none font-mono"
                          placeholder="••••••••"
                          required
                          minLength={8}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          aria-label="Toggle password"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1"
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="setup-pass-confirm" className="text-xs font-medium text-slate-300 flex items-center gap-2">
                        <Lock size={13} className="text-slate-400" />
                        <span>Confirm Password</span>
                      </label>
                      <input
                        id="setup-pass-confirm"
                        type={showPassword ? 'text' : 'password'}
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        className="w-full px-4 py-3 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 outline-none font-mono"
                        placeholder="••••••••"
                        required
                        minLength={8}
                      />
                    </div>

                    {error && (
                      <div role="alert" className="flex items-start gap-2.5 text-xs font-medium text-red-200 bg-red-500/10 border border-red-500/25 px-3.5 py-3 rounded-xl">
                        <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold transition-all flex items-center justify-center gap-2"
                    >
                      <span>{submitting ? 'Securing Account...' : 'Save & Send Verification Code'}</span>
                      <ArrowRight size={16} />
                    </button>
                  </form>
                </>
              ) : phase === 'EMAIL_OTP' ? (
                <>
                  <div className="mb-7 space-y-2">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-400">
                      {activeOtpChannel === 'phone' ? <Phone size={15} /> : <Mail size={15} />}
                      <span>
                        Step 2 · {activeOtpChannel === 'phone' ? 'Number (SMS) Verification' : 'Email Verification'}
                      </span>
                    </div>
                    <h2 className="text-2xl font-bold text-white tracking-tight">
                      {activeOtpChannel === 'phone' ? 'Verify Your Phone Number' : 'Verify Your Email'}
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-400">
                      Enter the 6-digit security code sent to{' '}
                      <span className="text-slate-200 font-semibold font-mono">{maskedEmail}</span>.
                    </p>
                    {fromTarget && (
                      <p className="text-[11px] text-slate-400">
                        From (Fixed Sender):{' '}
                        <span className="font-mono text-emerald-400 font-semibold">{fromTarget}</span>
                      </p>
                    )}
                  </div>

                  {deliveredVia === 'PREVIEW_FALLBACK' && (
                    <div className="mb-5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 space-y-1">
                      <p className="font-semibold">
                        {activeOtpChannel === 'phone'
                          ? 'SMS Gateway Not Configured Yet'
                          : 'SMTP Email Not Configured in Environment'}
                      </p>
                      <p className="text-amber-300/80">
                        {activeOtpChannel === 'phone'
                          ? 'Configure SMS Gateway inside Admin Panel -> OTP Sender Settings or set SMS_WEBHOOK_URL / SMS_API_KEY in server .env.'
                          : 'Configure Fixed SMTP inside Admin Panel -> OTP Sender Settings or add SMTP_HOST, SMTP_USER, SMTP_PASS in server .env.'}
                      </p>
                      {previewCode && (
                        <p className="pt-1 font-mono text-sm font-bold text-white tracking-[0.2em]">
                          Preview Code: {previewCode}
                        </p>
                      )}
                    </div>
                  )}

                  <form onSubmit={handleVerifyOtp} className="space-y-5">
                    <div className="space-y-2">
                      <label htmlFor="admin-otp" className="text-xs font-medium text-slate-300 flex items-center gap-2">
                        <KeyRound size={13} className="text-slate-400" />
                        <span>6-Digit Verification Code</span>
                      </label>
                      <input
                        id="admin-otp"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoFocus
                        value={otpCode}
                        onChange={(e) => {
                          setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                          if (error) setError('');
                        }}
                        className="w-full px-4 py-4 bg-slate-950/80 border border-white/10 rounded-xl text-center text-2xl font-bold font-mono tracking-[0.45em] text-white placeholder:text-slate-600 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none tabular-nums"
                        placeholder="000000"
                        required
                      />
                    </div>

                    {error && (
                      <div role="alert" className="flex items-start gap-2.5 text-xs font-medium text-red-200 bg-red-500/10 border border-red-500/25 px-3.5 py-3 rounded-xl">
                        <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting || otpCode.length !== 6}
                      className="w-full py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold transition-all flex items-center justify-center gap-2"
                    >
                      <span>{submitting ? 'Verifying Code...' : 'Verify & Open Console'}</span>
                      <ArrowRight size={16} />
                    </button>

                    <div className="flex items-center justify-between pt-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setPhase('CREDENTIALS');
                          setError('');
                          setOtpCode('');
                        }}
                        className="text-slate-400 hover:text-white transition-colors"
                      >
                        &larr; Change Credentials
                      </button>

                      <button
                        type="button"
                        disabled={resendLoading}
                        onClick={handleResendOtp}
                        className="inline-flex items-center gap-1.5 text-blue-400 hover:text-blue-300 font-medium disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={resendLoading ? 'animate-spin' : ''} />
                        <span>Resend Code</span>
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <>
                  <div className="mb-8 space-y-2">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-400">
                      <ShieldCheck size={15} />
                      <span>Step 1 · Allowlist &amp; Credential Check</span>
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                      Admin Entrance
                    </h2>
                    <p className="text-sm text-slate-400">
                      শুধুমাত্র অ্যাডমিন অনুমোদিত ইমেইল দিয়ে প্রবেশ করা যাবে। অননুমোদিত ইমেইল সাথে সাথে ব্লক হবে।
                    </p>
                  </div>

                  <form onSubmit={handleCredentialsSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-email"
                        className="text-xs font-medium text-slate-300 flex items-center gap-2"
                      >
                        <Mail size={13} className="text-slate-400" />
                        <span>Approved Admin Email</span>
                      </label>
                      <input
                        id="admin-email"
                        type="email"
                        autoComplete="email"
                        value={adminEmail}
                        onChange={(e) => {
                          setAdminEmail(e.target.value);
                          if (error) {
                            setError('');
                            setIsBlockedError(false);
                          }
                        }}
                        className="w-full px-4 py-3.5 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all outline-none"
                        placeholder="approved-admin@domain.com"
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-username"
                        className="text-xs font-medium text-slate-300 flex items-center gap-2"
                      >
                        <User size={13} className="text-slate-400" />
                        <span>Admin ID</span>
                      </label>
                      <input
                        id="admin-username"
                        type="text"
                        autoComplete="username"
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                          if (error) {
                            setError('');
                            setIsBlockedError(false);
                          }
                        }}
                        className="w-full px-4 py-3.5 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all outline-none"
                        placeholder="Enter admin username"
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-password"
                        className="text-xs font-medium text-slate-300 flex items-center gap-2"
                      >
                        <Lock size={13} className="text-slate-400" />
                        <span>Key Code</span>
                      </label>
                      <div className="relative">
                        <input
                          id="admin-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (error) {
                              setError('');
                              setIsBlockedError(false);
                            }
                          }}
                          className="w-full pl-4 pr-12 py-3.5 bg-slate-950/80 border border-white/10 rounded-xl text-sm font-medium text-white placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all outline-none font-mono tracking-wide"
                          placeholder="••••••••"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide key code' : 'Show key code'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-200 transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    {(email2faEnabled || phone2faEnabled || hasAdminPhone) && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-300 flex items-center justify-between gap-2">
                          <span>OTP Verification Channel</span>
                          {(otpChannel === 'email' ? senderEmail : senderPhone) && (
                            <span className="text-[10px] font-mono text-emerald-400">
                              From: {otpChannel === 'email' ? senderEmail : senderPhone}
                            </span>
                          )}
                        </label>
                        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-950/90 border border-white/10">
                          <button
                            type="button"
                            onClick={() => setOtpChannel('email')}
                            className={`py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                              otpChannel === 'email'
                                ? 'bg-blue-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Mail size={14} />
                            <span>Email OTP</span>
                          </button>
                          <button
                            type="button"
                            disabled={!hasAdminPhone}
                            onClick={() => setOtpChannel('phone')}
                            title={
                              hasAdminPhone
                                ? `Send SMS OTP to ${maskedPhone}`
                                : 'অ্যাডমিন প্যানেল থেকে Verification Phone যোগ করলে Number OTP ব্যবহার করা যাবে'
                            }
                            className={`py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                              otpChannel === 'phone'
                                ? 'bg-emerald-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Phone size={14} />
                            <span>Number OTP</span>
                          </button>
                        </div>
                        {!hasAdminPhone && (
                          <p className="text-[11px] text-slate-500">
                            Number OTP ব্যবহার করতে লগইন করে Admin Panel থেকে Verification Phone সেভ করুন।
                          </p>
                        )}
                      </div>
                    )}

                    {error && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        role="alert"
                        className={`flex items-start gap-2.5 text-xs font-medium px-3.5 py-3 rounded-xl border ${
                          isBlockedError
                            ? 'text-red-100 bg-red-600/20 border-red-500/50'
                            : 'text-red-200 bg-red-500/10 border-red-500/25'
                        }`}
                      >
                        <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
                        <div>
                          {isBlockedError && (
                            <p className="text-[10px] font-bold uppercase tracking-widest text-red-300 mb-0.5">
                              Access Blocked Pending Admin Approval
                            </p>
                          )}
                          <span>{error}</span>
                        </div>
                      </motion.div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold transition-all duration-150 active:scale-[0.99] flex items-center justify-center gap-2.5 mt-2 whitespace-nowrap shadow-lg shadow-blue-950/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0C1220]"
                    >
                      <span>
                        {submitting
                          ? 'Verifying...'
                          : otpChannel === 'phone'
                          ? 'Continue to Number OTP'
                          : 'Continue to Email Verification'}
                      </span>
                      <ArrowRight size={16} />
                    </button>
                  </form>
                </>
              )}
            </div>
          </motion.section>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 pb-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          © {new Date().getFullYear()} {settings.ownerOrganization || 'Unknown Of Physics'}
        </span>
        <span>Protected Administrative Environment</span>
      </footer>
    </div>
  );
}
