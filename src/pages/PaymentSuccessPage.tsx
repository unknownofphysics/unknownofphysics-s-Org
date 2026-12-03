import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Loader2,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  Download,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { useAuth } from '../components/auth/AuthProvider';
import CourseGroupAccessCard, {
  GroupVerificationStatus,
} from '../components/enrollment/CourseGroupAccessCard';
import { InvoiceTemplate } from '../components/profile/DocumentTemplates';
import { downloadAsPdf } from '../lib/pdfUtils';
import { DEFAULT_SITE_SETTINGS, loadSettingsSynced } from '../lib/catalogSync';

interface OrderStatusResponse {
  order: {
    id: string;
    userId: string;
    courseId: string;
    courseSlug: string;
    courseTitle: string;
    amount: number;
    gateway: 'BKASH' | 'NAGAD' | 'ATM_CARD' | 'BANK' | 'SSLCOMMERZ' | 'FREE_ENROLL';
    status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
    gatewayTransactionId: string | null;
    promoCodeDiscount: number;
    createdAt: string;
  };
  enrollment: {
    id: string;
    status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
    enrolledAt: string;
    groupJoinCode?: string | null;
    groupVerificationStatus?: GroupVerificationStatus;
    groupMemberHandle?: string | null;
    groupPlatformSubmitted?: 'FACEBOOK' | 'TELEGRAM' | null;
    groupSubmittedAt?: string | null;
    groupReviewedAt?: string | null;
    groupReviewNote?: string | null;
    fbGroupUrl?: string;
    telegramGroupUrl?: string;
  } | null;
}

export default function PaymentSuccessPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const orderId = searchParams.get('orderId') || '';

  const [data, setData] = useState<OrderStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);

  useEffect(() => {
    let active = true;
    loadSettingsSynced().then((s) => {
      if (active && s) setSiteSettings({ ...DEFAULT_SITE_SETTINGS, ...s });
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!orderId) {
      setError('Order ID পাওয়া যায়নি।');
      setLoading(false);
      return;
    }

    let cancelled = false;
    let attempts = 0;

    const fetchOrderStatus = async () => {
      try {
        const res = await fetch(`/api/payments/orders/${encodeURIComponent(orderId)}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error('অর্ডার তথ্য পাওয়া যায়নি।');
        }
        const json: OrderStatusResponse = await res.json();
        if (cancelled) return;

        // If gateway failed/cancelled, route to fail page
        if (json.order.status === 'FAILED' || json.order.status === 'CANCELLED') {
          navigate(
            `/payment/fail?orderId=${encodeURIComponent(orderId)}&reason=${json.order.status.toLowerCase()}`,
            { replace: true }
          );
          return;
        }

        // If IPN is still settling briefly, poll up to 5 times
        if (json.order.status === 'PENDING' && attempts < 5) {
          attempts += 1;
          setTimeout(fetchOrderStatus, 1000);
          return;
        }

        setData(json);
        setLoading(false);

        if (json.order.status === 'SUCCESS' && json.enrollment?.status === 'ACTIVE') {
          const userKey = `enrollments_${json.order.userId}`;
          const existingList: string[] = JSON.parse(localStorage.getItem(userKey) || '[]');
          if (!existingList.includes(json.order.courseId)) {
            existingList.push(json.order.courseId);
            localStorage.setItem(userKey, JSON.stringify(existingList));
          }

          const globalList: any[] = JSON.parse(localStorage.getItem('global_enrollments') || '[]');
          const alreadyGlobal = globalList.some(
            (e) => e.user_id === json.order.userId && e.course_id === json.order.courseId
          );
          if (!alreadyGlobal) {
            globalList.push({
              user_id: json.order.userId,
              course_id: json.order.courseId,
              order_id: json.order.id,
              enrolled_at: json.enrollment.enrolledAt,
            });
            localStorage.setItem('global_enrollments', JSON.stringify(globalList));
          }

          try {
            confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
          } catch {
            // Ignore confetti errors in headless browsers
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'অর্ডার যাচাই করতে সমস্যা হয়েছে।');
          setLoading(false);
        }
      }
    };

    fetchOrderStatus();

    return () => {
      cancelled = true;
    };
  }, [orderId, navigate]);

  const handleDownloadInvoice = async () => {
    if (!data) return;
    setDownloadingInvoice(true);
    await downloadAsPdf(
      'invoice-success-wrap',
      `INVOICE_${data.enrollment?.id || data.order.id}`
    );
    setDownloadingInvoice(false);
  };

  const studentName = user?.user_metadata?.full_name || 'Student';
  const studentRoll = user?.user_metadata?.studentId || data?.order.userId || 'UOP-STUDENT';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="max-w-3xl w-full bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 sm:p-10">
          {loading ? (
            <div className="py-12 space-y-4 text-center">
              <Loader2 className="w-12 h-12 text-blue-600 animate-spin mx-auto" />
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                পেমেন্ট যাচাই করা হচ্ছে...
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Verifying transaction &amp; activating course enrollment
              </p>
            </div>
          ) : error || !data ? (
            <div className="py-8 space-y-4 text-center">
              <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto" />
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                অর্ডার যাচাই করা যায়নি
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">{error}</p>
              <button
                onClick={() => navigate('/courses')}
                className="mt-4 px-6 py-3 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-sm font-bold"
              >
                কোর্স তালিকায় ফিরে যান
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="text-center space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle2 className="w-9 h-9" />
                </div>

                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Enrollment Active
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-3">
                    অভিনন্দন! পেমেন্ট ও এনরোলমেন্ট সফল হয়েছে
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    আপনার কোর্স অ্যাক্সেস চালু হয়েছে এবং প্রাইভেট গ্রুপের OTP ইনভয়েসে যুক্ত করা হয়েছে।
                  </p>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 text-left space-y-2.5 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">কোর্স (Course)</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {data.order.courseTitle}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">গেটওয়ে (Gateway)</span>
                  <span className="font-bold text-slate-900 dark:text-white">{data.order.gateway}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">TRX ID</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {data.order.gatewayTransactionId || data.order.id}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <span className="text-slate-600 dark:text-slate-300 font-semibold">
                    পরিশোধিত (Amount Paid)
                  </span>
                  <span className="font-extrabold text-emerald-600 dark:text-emerald-400 text-lg tabular-nums">
                    ৳{data.order.amount.toLocaleString('en-US')}
                  </span>
                </div>
              </div>

              {data.enrollment && (
                <CourseGroupAccessCard
                  userId={data.order.userId}
                  access={{
                    enrollmentId: data.enrollment.id,
                    courseTitle: data.order.courseTitle,
                    fbGroupUrl: data.enrollment.fbGroupUrl,
                    telegramGroupUrl: data.enrollment.telegramGroupUrl,
                    groupJoinCode: data.enrollment.groupJoinCode,
                    groupVerificationStatus: data.enrollment.groupVerificationStatus,
                    groupMemberHandle: data.enrollment.groupMemberHandle,
                    groupPlatformSubmitted: data.enrollment.groupPlatformSubmitted,
                    groupSubmittedAt: data.enrollment.groupSubmittedAt,
                    groupReviewedAt: data.enrollment.groupReviewedAt,
                    groupReviewNote: data.enrollment.groupReviewNote,
                  }}
                  onUpdated={(patch) =>
                    setData((prev) =>
                      prev && prev.enrollment
                        ? { ...prev, enrollment: { ...prev.enrollment, ...patch } }
                        : prev
                    )
                  }
                />
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleDownloadInvoice}
                  disabled={downloadingInvoice}
                  className="sm:flex-1 py-3.5 px-5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  {downloadingInvoice ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>ইনভয়েস ও OTP ডাউনলোড (PDF)</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/dashboard/courses/${data.order.courseSlug}`)}
                  className="sm:flex-1 py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 transition-all"
                >
                  <span>কোর্স ড্যাশবোর্ডে যান</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="fixed -left-[99999px] top-0 pointer-events-none">
                <div id="invoice-success-wrap" className="inline-block">
                  <InvoiceTemplate
                    id={data.enrollment?.id || data.order.id}
                    studentName={studentName}
                    studentId={studentRoll}
                    courseName={data.order.courseTitle}
                    amount={String(data.order.amount)}
                    date={String(data.order.createdAt).split('T')[0]}
                    transactionId={data.order.gatewayTransactionId || data.order.id}
                    gateway={data.order.gateway}
                    fbGroupUrl={data.enrollment?.fbGroupUrl}
                    telegramGroupUrl={data.enrollment?.telegramGroupUrl}
                    groupJoinCode={data.enrollment?.groupJoinCode}
                    groupVerificationStatus={data.enrollment?.groupVerificationStatus}
                    logoUrl={siteSettings.logoUrl}
                    officialEmail={siteSettings.officialEmail}
                    officialPhone={siteSettings.officialPhone}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
