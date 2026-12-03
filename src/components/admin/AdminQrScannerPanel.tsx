import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  Camera,
  CameraOff,
  CheckCircle2,
  Droplets,
  Hash,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  QrCode,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { decodeQrFromImageData, decodeQrFromImageFile } from '../../lib/qrUtils';

interface VerifiedStudentPayload {
  id: string;
  email: string;
  user_metadata: {
    full_name: string;
    avatar_url: string;
    studentId: string;
    mobile: string;
    address: string;
    fatherName: string;
    motherName: string;
    gender: string;
    bloodGroup: string;
    parentPhone: string;
    institute: string;
    studentClass: string;
  };
}

interface VerifiedEnrollmentItem {
  courseId: string;
  courseTitle: string;
  enrolledAt: string;
  expiresAt?: string | null;
}

interface AdminQrScannerPanelProps {
  adminToken: string | null;
}

export default function AdminQrScannerPanel({ adminToken }: AdminQrScannerPanelProps) {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [scanResult, setScanResult] = useState<
    | {
        valid: true;
        student: VerifiedStudentPayload;
        enrollments: VerifiedEnrollmentItem[];
        verifiedAt: string;
      }
    | {
        valid: false;
        code?: string;
        error: string;
      }
    | null
  >(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const lastVerifiedTokenRef = useRef<string>('');

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const verifyQrPayload = useCallback(
    async (rawPayload: string) => {
      const clean = rawPayload.trim();
      if (!clean) {
        setScanResult({
          valid: false,
          error: 'QR কোড খালি। অনুগ্রহ করে একটি ভেরিফায়েড Student ID Card QR স্ক্যান করুন।',
        });
        return;
      }

      setVerifying(true);
      setCameraError(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (adminToken) {
          headers['Authorization'] = `Bearer ${adminToken}`;
        }
        const res = await fetch('/api/admin/auth/qr/verify', {
          method: 'POST',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify({ qrPayload: clean }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.valid || !data.student) {
          setScanResult({
            valid: false,
            code: data.code,
            error:
              data.error ||
              'ভুয়া বা ডুপ্লিকেট QR কোড! এটি কোনো বৈধ শিক্ষার্থীর ID কার্ডের সাথে মেলেনি।',
          });
          return;
        }

        setScanResult({
          valid: true,
          student: data.student,
          enrollments: Array.isArray(data.enrollments) ? data.enrollments : [],
          verifiedAt: data.verifiedAt || new Date().toISOString(),
        });
      } catch {
        setScanResult({
          valid: false,
          error: 'QR কোড যাচাই করার সময় নেটওয়ার্ক সমস্যা হয়েছে।',
        });
      } finally {
        setVerifying(false);
      }
    },
    [adminToken]
  );

  const startCamera = async () => {
    setCameraError(null);
    setScanResult(null);
    lastVerifiedTokenRef.current = '';

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('আপনার ব্রাউজারে ক্যামেরা সাপোর্ট পাওয়া যায়নি। ছবি আপলোড বা টোকেন দিয়ে যাচাই করুন।');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      }, 60);

      scanTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) return;

        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = decodeQrFromImageData(imageData);

        if (decoded && decoded !== lastVerifiedTokenRef.current) {
          lastVerifiedTokenRef.current = decoded;
          stopCamera();
          setManualInput(decoded);
          verifyQrPayload(decoded);
        }
      }, 180);
    } catch (err: any) {
      stopCamera();
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'ক্যামেরা ব্যবহারের অনুমতি (Permission) দেওয়া হয়নি। নিচে QR কোডের ছবি আপলোড করেও যাচাই করতে পারবেন।'
          : 'ক্যামেরা চালু করা যায়নি। নিচে QR কোডের ছবি আপলোড বা কোড পেস্ট করে যাচাই করুন।'
      );
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError(null);
    setVerifying(true);
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setScanResult({
          valid: false,
          error: 'আপলোড করা ছবিতে কোনো স্পষ্ট QR কোড পাওয়া যায়নি। অনুগ্রহ করে স্পষ্ট ছবি দিন।',
        });
        setVerifying(false);
        return;
      }
      setManualInput(decoded);
      await verifyQrPayload(decoded);
    } catch {
      setScanResult({
        valid: false,
        error: 'ছবিটি প্রসেস করা যায়নি। অনুগ্রহ করে PNG/JPG ফরম্যাটে আবার চেষ্টা করুন।',
      });
      setVerifying(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    verifyQrPayload(manualInput);
  };

  const studentMeta = scanResult && scanResult.valid ? scanResult.student.user_metadata : null;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-600/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <QrCode size={24} />
          </div>
          <div>
            <h2 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
              Student ID Card QR Code Scanner
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              শিক্ষার্থীর অফিসিয়াল ID কার্ডের QR কোড স্ক্যান করলে সম্পূর্ণ ভেরিফায়েড তথ্য দেখাবে। ভুয়া বা ডুপ্লিকেট QR কোড স্বয়ংক্রিয়ভাবে বাতিল হবে।
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-2 shadow-sm transition-colors"
            >
              <Camera size={16} />
              Start Live Camera Scan
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center gap-2 shadow-sm transition-colors"
            >
              <CameraOff size={16} />
              Stop Camera
            </button>
          )}

          <label className="px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-2 cursor-pointer transition-colors">
            <Upload size={15} />
            Upload QR Image
            <input
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Live Camera / Upload / Manual Input */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-slate-950 rounded-3xl border border-slate-800 overflow-hidden shadow-lg">
            <div className="relative aspect-[4/3] w-full flex items-center justify-center bg-slate-950">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-52 h-52 rounded-2xl border-2 border-blue-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
                  </div>
                  <span className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-slate-900/90 border border-slate-700 text-[11px] font-bold text-blue-300">
                    ID কার্ডের QR কোড ফ্রেমের মধ্যে ধরুন...
                  </span>
                </>
              ) : (
                <div className="p-8 text-center space-y-3">
                  <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto text-blue-400">
                    <QrCode size={32} />
                  </div>
                  <p className="text-sm font-bold text-slate-200">
                    ক্যামেরা প্রস্তুত রয়েছে
                  </p>
                  <p className="text-xs text-slate-400 max-w-xs mx-auto">
                    &ldquo;Start Live Camera Scan&rdquo; চাপুন অথবা ID কার্ড/QR কোডের ছবি আপলোড করুন।
                  </p>
                </div>
              )}
              <canvas ref={canvasRef} className="hidden" />
            </div>

            {cameraError && (
              <div className="p-3.5 bg-amber-950/70 border-t border-amber-800/70 text-xs font-semibold text-amber-200 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-400" />
                <span>{cameraError}</span>
              </div>
            )}
          </div>

          {/* Manual / Barcode Scanner Token or Roll Verification */}
          <form
            onSubmit={handleManualSubmit}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-sm"
          >
            <label className="block text-[11px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
              Verify by QR Token or Verified Roll Number
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="যেমন: UOP-00001 অথবা UOP1.xxxx.yyyy"
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={verifying || !manualInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                {verifying ? <Loader2 size={14} className="animate-spin" /> : 'Verify'}
              </button>
            </div>
          </form>
        </div>

        {/* Right: Verification Result Display */}
        <div className="lg:col-span-7">
          {verifying ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-16 text-center space-y-3">
              <Loader2 className="w-10 h-10 text-blue-600 animate-spin mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                ডিজিটাল সিগনেচার ও শিক্ষার্থীর তথ্য যাচাই করা হচ্ছে...
              </p>
            </div>
          ) : !scanResult ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800 p-14 text-center space-y-3">
              <ShieldCheck className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto" />
              <h3 className="text-lg font-black text-slate-700 dark:text-slate-200">
                স্ক্যান ফলাফল এখানে প্রদর্শিত হবে
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                সঠিক শিক্ষার্থী ID কার্ড স্ক্যান করলে তার নাম, রোল, পিতা-মাতার নাম, অভিভাবক ও নিজের মোবাইল নম্বর, প্রতিষ্ঠান এবং অ্যাক্টিভ কোর্সের তালিকা দেখা যাবে। ভুয়া বা পরিবর্তিত QR কোড সাথে সাথে ব্লক হবে।
              </p>
            </div>
          ) : !scanResult.valid ? (
            <div className="bg-rose-50 dark:bg-rose-950/35 rounded-3xl border-2 border-rose-300 dark:border-rose-800 p-8 space-y-5 shadow-sm">
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-md">
                  <ShieldAlert size={28} />
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">
                    Verification Failed · {scanResult.code || 'REJECTED'}
                  </p>
                  <h3 className="text-xl font-black text-rose-950 dark:text-rose-100">
                    অবৈধ / ডুপ্লিকেট QR কোড!
                  </h3>
                  <p className="text-sm font-semibold text-rose-800 dark:text-rose-200 leading-relaxed pt-1">
                    {scanResult.error}
                  </p>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setScanResult(null);
                    setManualInput('');
                    startCamera();
                  }}
                  className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center gap-2"
                >
                  <RotateCcw size={14} />
                  পুনরায় স্ক্যান করুন
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-emerald-500/70 overflow-hidden shadow-lg">
              {/* Verified Banner */}
              <div className="bg-emerald-600 text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 size={22} />
                  <div>
                    <p className="text-xs font-black uppercase tracking-widest">
                      Authentic Student ID Verified
                    </p>
                    <p className="text-[11px] text-emerald-100">
                      যাচাই সময়: {new Date(scanResult.verifiedAt).toLocaleString('bn-BD')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setScanResult(null);
                    setManualInput('');
                    startCamera();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  <RotateCcw size={13} />
                  Next Scan
                </button>
              </div>

              {/* Student Particulars */}
              <div className="p-6 sm:p-7 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-5 border-b border-slate-100 dark:border-slate-800">
                  <img
                    src={studentMeta?.avatar_url}
                    alt={studentMeta?.full_name || 'Student'}
                    className="w-20 h-20 rounded-2xl object-cover border-2 border-emerald-500/40 bg-slate-100 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 text-xs font-black tabular-nums">
                        {studentMeta?.studentId || 'UOP-00000'}
                      </span>
                      {studentMeta?.studentClass && (
                        <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold">
                          {studentMeta.studentClass}
                        </span>
                      )}
                    </div>
                    <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-1.5 tracking-tight">
                      {studentMeta?.full_name || 'Student'}
                    </h3>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-1">
                      <Building2 size={13} className="text-blue-500" />
                      {studentMeta?.institute || 'প্রতিষ্ঠানের নাম যুক্ত করা হয়নি'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Users size={11} /> Father&apos;s Name
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {studentMeta?.fatherName || 'Not provided'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Users size={11} /> Mother&apos;s Name
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {studentMeta?.motherName || 'Not provided'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Phone size={11} className="text-emerald-500" /> Parents Phone Number
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {studentMeta?.parentPhone || 'Not provided'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Phone size={11} className="text-cyan-500" /> Student Mobile Number
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {studentMeta?.mobile || 'Not provided'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <UserIcon size={11} /> Gender &amp; Blood Group
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 flex items-center gap-2">
                      <span>{studentMeta?.gender || 'N/A'}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-rose-500 font-black inline-flex items-center gap-1">
                        <Droplets size={12} /> {studentMeta?.bloodGroup || 'N/A'}
                      </span>
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Mail size={11} /> Email &amp; Roll
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                      {scanResult.student.email?.endsWith('@uop-mobile.com')
                        ? studentMeta?.studentId
                        : scanResult.student.email}
                    </p>
                  </div>
                </div>

                {/* Active Enrolled Courses */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-[11px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <BookOpen size={13} className="text-blue-500" /> Active Course Enrollments ({scanResult.enrollments.length})
                  </p>
                  {scanResult.enrollments.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {scanResult.enrollments.map((enr) => (
                        <span
                          key={enr.courseId}
                          className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-700 dark:text-blue-300"
                        >
                          {enr.courseTitle}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 font-semibold">
                      এই মুহূর্তে কোনো সক্রিয় কোর্স এনরোলমেন্ট নেই।
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
