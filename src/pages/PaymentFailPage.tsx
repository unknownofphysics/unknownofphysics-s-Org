import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { XCircle, RotateCcw, ArrowLeft, Loader2 } from 'lucide-react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';

export default function PaymentFailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const orderId = searchParams.get('orderId') || '';
  const reason = searchParams.get('reason') || 'failed';

  const [checking, setChecking] = useState(Boolean(orderId));
  const [orderInfo, setOrderInfo] = useState<any>(null);

  useEffect(() => {
    if (!orderId) return;

    fetch(`/api/payments/orders/${encodeURIComponent(orderId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        // Edge case: Delayed IPN succeeded just after redirect
        if (json?.order?.status === 'SUCCESS') {
          navigate(`/payment/success?orderId=${encodeURIComponent(orderId)}`, {
            replace: true,
          });
          return;
        }
        if (json?.order) {
          setOrderInfo(json.order);
        }
      })
      .catch(() => undefined)
      .finally(() => setChecking(false));
  }, [orderId, navigate]);

  const isCancelled =
    reason === 'cancel' ||
    reason === 'cancelled' ||
    orderInfo?.status === 'CANCELLED';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />
      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl p-8 text-center">
          {checking ? (
            <div className="py-12 space-y-3">
              <Loader2 className="w-10 h-10 text-slate-400 animate-spin mx-auto" />
              <p className="text-sm text-slate-500 dark:text-slate-400">Checking order status...</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="w-16 h-16 rounded-2xl bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto border border-red-200 dark:border-red-800">
                <XCircle className="w-9 h-9" />
              </div>

              <div>
                <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                  {isCancelled ? 'Payment Cancelled' : 'Payment Failed'}
                </span>
                <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white mt-3">
                  {isCancelled
                    ? 'পেমেন্ট বাতিল করা হয়েছে'
                    : 'পেমেন্ট সম্পন্ন করা যায়নি'}
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  {isCancelled
                    ? 'আপনি পেমেন্ট প্রক্রিয়াটি বাতিল করেছেন। কোনো টাকা কেটে নেওয়া হয়নি।'
                    : 'লেনদেনটি সম্পন্ন হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'}
                </p>
              </div>

              {orderInfo && (
                <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-4 border border-slate-100 dark:border-slate-700 text-left space-y-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Order ID</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{orderInfo.id}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Course</span>
                    <span className="font-bold text-slate-900 dark:text-white">{orderInfo.courseTitle}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Gateway</span>
                    <span className="font-bold text-slate-900 dark:text-white">{orderInfo.gateway}</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => navigate('/courses')}
                  className="py-3.5 px-5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>আবার চেষ্টা করুন (Retry)</span>
                </button>
                <button
                  onClick={() => navigate('/')}
                  className="py-3.5 px-5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>হোমে ফিরে যান</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
