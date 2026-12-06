import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileText,
  GraduationCap,
  Loader2,
  Lock,
  MapPin,
  Package,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Truck,
  Unlock,
  X,
} from 'lucide-react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import StudentAuthModal from '../components/auth/StudentAuthModal';
import { useAuth } from '../components/auth/AuthProvider';
import { DEFAULT_SITE_SETTINGS, loadSettingsSynced } from '../lib/catalogSync';

type BookClassCategory =
  | 'CLASS_6'
  | 'CLASS_7'
  | 'CLASS_8'
  | 'SSC'
  | 'HSC_SCIENCE'
  | 'ADMISSION';

type BookFormatMode = 'HARD_COPY' | 'EBOOK' | 'BOTH';
type BookOrderFormat = 'HARD_COPY' | 'EBOOK';
type BookPaymentMethod = 'BKASH' | 'NAGAD' | 'ROCKET' | 'COD';
type BookTrackingStage =
  | 'ORDER_PLACED'
  | 'PAYMENT_VERIFIED'
  | 'PACKED'
  | 'COURIER_BOOKED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED';

interface PublicBook {
  id: string;
  title: string;
  subtitle?: string;
  author: string;
  description: string;
  classCategory: BookClassCategory;
  formatMode: BookFormatMode;
  originalPriceBdt: number;
  priceBdt: number;
  ebookPriceBdt?: number;
  discountPercent: number;
  deliveryChargeBdt: number;
  coverUrl: string;
  previewImages: string[];
  hasEbookPdf: boolean;
  ebookPdfName?: string;
  totalPages?: number;
  stock: number;
  featured: boolean;
}

interface BookOrderItem {
  id: string;
  bookId: string;
  bookTitle: string;
  bookCoverUrl?: string;
  userId: string;
  studentId: string;
  studentName: string;
  studentPhone: string;
  format: BookOrderFormat;
  quantity: number;
  unitPriceBdt: number;
  promoCode?: string;
  promoDiscountBdt: number;
  deliveryFeeBdt: number;
  amountBdt: number;
  paymentMethod: string;
  paymentStatus: 'PENDING' | 'PAID';
  transactionId: string;
  senderNumber?: string;
  shippingAddress: string;
  trackingStage: BookTrackingStage;
  courierName?: string;
  parcelBookingNumber?: string;
  courierNote?: string;
  createdAt: string;
  updatedAt: string;
}

interface BookCouponHint {
  id: string;
  code: string;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  label?: string;
}

const CLASS_TABS: { id: 'ALL' | BookClassCategory; label: string; bn: string }[] = [
  { id: 'ALL', label: 'All Classes', bn: 'সকল ক্লাস' },
  { id: 'CLASS_6', label: 'Class 6', bn: 'ষষ্ঠ শ্রেণি' },
  { id: 'CLASS_7', label: 'Class 7', bn: 'সপ্তম শ্রেণি' },
  { id: 'CLASS_8', label: 'Class 8', bn: 'অষ্টম শ্রেণি' },
  { id: 'SSC', label: 'SSC (9-10)', bn: 'এসএসসি' },
  { id: 'HSC_SCIENCE', label: 'HSC Science', bn: 'এইচএসসি বিজ্ঞান' },
  { id: 'ADMISSION', label: 'Admission', bn: 'ভর্তি প্রস্তুতি' },
];

const TRACKING_STEPS: { key: BookTrackingStage; label: string }[] = [
  { key: 'ORDER_PLACED', label: 'Order Placed' },
  { key: 'PAYMENT_VERIFIED', label: 'Payment Verified' },
  { key: 'PACKED', label: 'Packed' },
  { key: 'COURIER_BOOKED', label: 'Courier Booked' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { key: 'DELIVERED', label: 'Delivered' },
];

function mapStudentClassToCategory(raw?: string): BookClassCategory | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('admission') || s.includes('varsity') || s.includes('medical') || s.includes('buet')) {
    return 'ADMISSION';
  }
  if (s.includes('hsc') || s.includes('11') || s.includes('12') || s.includes('inter')) {
    return 'HSC_SCIENCE';
  }
  if (s.includes('ssc') || s.includes('9') || s.includes('10') || s.includes('nine') || s.includes('ten')) {
    return 'SSC';
  }
  if (s.includes('8') || s.includes('eight')) return 'CLASS_8';
  if (s.includes('7') || s.includes('seven')) return 'CLASS_7';
  if (s.includes('6') || s.includes('six')) return 'CLASS_6';
  return null;
}

export default function ShopPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = searchParams.get('tab') === 'orders' ? 'ORDERS' : 'BROWSE';
  const initialClassParam = searchParams.get('class') as BookClassCategory | null;

  const [activeView, setActiveView] = useState<'BROWSE' | 'ORDERS'>(initialTab);
  const [selectedClass, setSelectedClass] = useState<'ALL' | BookClassCategory>(
    initialClassParam && CLASS_TABS.some((t) => t.id === initialClassParam) ? initialClassParam : 'ALL'
  );
  const [userPickedClassManually, setUserPickedClassManually] = useState(Boolean(initialClassParam));
  const [selectedFormat, setSelectedFormat] = useState<'ALL' | 'HARD_COPY' | 'EBOOK'>('ALL');

  const [books, setBooks] = useState<PublicBook[]>([]);
  const [loadingBooks, setLoadingBooks] = useState(true);
  const [coupons, setCoupons] = useState<BookCouponHint[]>([]);
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);

  const [orders, setOrders] = useState<BookOrderItem[]>([]);
  const [unlockedBookIds, setUnlockedBookIds] = useState<string[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  // Sample Reader Modal State
  const [previewBook, setPreviewBook] = useState<PublicBook | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);

  // E-Book PDF Reader Modal State
  const [readingEbook, setReadingEbook] = useState<{ bookId: string; title: string } | null>(null);

  // Checkout Modal State
  const [checkoutBook, setCheckoutBook] = useState<PublicBook | null>(null);
  const [checkoutFormat, setCheckoutFormat] = useState<BookOrderFormat>('HARD_COPY');
  const [quantity, setQuantity] = useState(1);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoState, setPromoState] = useState<{
    applied: boolean;
    valid: boolean;
    code?: string;
    discountAmount: number;
    message?: string;
  }>({ applied: false, valid: false, discountAmount: 0 });
  const [validatingPromo, setValidatingPromo] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState<BookPaymentMethod>('BKASH');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [orderSuccessMsg, setOrderSuccessMsg] = useState('');

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const detectedStudentClass = useMemo(
    () => mapStudentClassToCategory(user?.user_metadata?.studentClass),
    [user?.user_metadata?.studentClass]
  );

  // Automatically align shelf with logged-in student's class if they haven't manually picked a filter
  useEffect(() => {
    if (!userPickedClassManually && detectedStudentClass) {
      setSelectedClass(detectedStudentClass);
    }
  }, [detectedStudentClass, userPickedClassManually]);

  useEffect(() => {
    if (searchParams.get('tab') === 'orders') {
      setActiveView('ORDERS');
    }
  }, [searchParams]);

  const switchView = (next: 'BROWSE' | 'ORDERS') => {
    setActiveView(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'ORDERS') {
      nextParams.set('tab', 'orders');
    } else {
      nextParams.delete('tab');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const fetchCatalog = useCallback(async () => {
    setLoadingBooks(true);
    try {
      const [booksRes, couponsRes, settingsData] = await Promise.all([
        fetch('/api/shop/books', { cache: 'no-store' }),
        fetch('/api/shop/coupons', { cache: 'no-store' }),
        loadSettingsSynced(),
      ]);
      if (booksRes.ok) {
        const bJson = await booksRes.json();
        setBooks(Array.isArray(bJson?.books) ? bJson.books : []);
      }
      if (couponsRes.ok) {
        const cJson = await couponsRes.json();
        setCoupons(Array.isArray(cJson?.coupons) ? cJson.coupons : []);
      }
      if (settingsData) {
        setSiteSettings(settingsData);
      }
    } catch {
      // keep existing state
    } finally {
      setLoadingBooks(false);
    }
  }, []);

  const fetchMyOrders = useCallback(async () => {
    if (!user?.id) {
      setOrders([]);
      setUnlockedBookIds([]);
      return;
    }
    setLoadingOrders(true);
    try {
      const res = await fetch(`/api/shop/my-orders?userId=${encodeURIComponent(user.id)}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        setOrders(Array.isArray(data?.orders) ? data.orders : []);
        setUnlockedBookIds(Array.isArray(data?.unlockedBookIds) ? data.unlockedBookIds : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingOrders(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    fetchMyOrders();
  }, [fetchMyOrders]);

  const filteredBooks = useMemo(() => {
    return books.filter((b) => {
      if (selectedClass !== 'ALL' && b.classCategory !== selectedClass) return false;
      if (selectedFormat === 'EBOOK' && b.formatMode === 'HARD_COPY') return false;
      if (selectedFormat === 'HARD_COPY' && b.formatMode === 'EBOOK') return false;
      return true;
    });
  }, [books, selectedClass, selectedFormat]);

  const openCheckout = (book: PublicBook, preferredFormat?: BookOrderFormat) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const defaultFmt: BookOrderFormat =
      preferredFormat &&
      ((preferredFormat === 'EBOOK' && book.formatMode !== 'HARD_COPY') ||
        (preferredFormat === 'HARD_COPY' && book.formatMode !== 'EBOOK'))
        ? preferredFormat
        : book.formatMode === 'EBOOK'
        ? 'EBOOK'
        : 'HARD_COPY';

    setCheckoutBook(book);
    setCheckoutFormat(defaultFmt);
    setQuantity(1);
    setPromoCodeInput('');
    setPromoState({ applied: false, valid: false, discountAmount: 0 });
    setPaymentMethod('BKASH');
    setSenderNumber(user.user_metadata?.mobile || '');
    setStudentPhone(user.user_metadata?.mobile || '');
    setShippingAddress(user.user_metadata?.address || '');
    setTransactionId('');
    setOrderError('');
  };

  const applyPromoCode = async (overrideCode?: string) => {
    if (!checkoutBook) return;
    const codeToTry = (overrideCode ?? promoCodeInput).trim().toUpperCase();
    if (!codeToTry) {
      setPromoState({ applied: false, valid: false, discountAmount: 0 });
      return;
    }
    setValidatingPromo(true);
    try {
      const res = await fetch('/api/shop/validate-promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: checkoutBook.id,
          promoCode: codeToTry,
          format: checkoutFormat,
          quantity: checkoutFormat === 'EBOOK' ? 1 : quantity,
        }),
      });
      const data = await res.json();
      setPromoState({
        applied: true,
        valid: Boolean(data?.valid),
        code: data?.code,
        discountAmount: Number(data?.discountAmount || 0),
        message: data?.message,
      });
      if (overrideCode) setPromoCodeInput(codeToTry);
    } catch {
      setPromoState({
        applied: true,
        valid: false,
        discountAmount: 0,
        message: 'কুপন যাচাই করা যায়নি।',
      });
    } finally {
      setValidatingPromo(false);
    }
  };

  // Revalidate applied coupon when format or quantity changes inside checkout modal
  useEffect(() => {
    if (checkoutBook && promoState.applied && promoCodeInput.trim()) {
      applyPromoCode(promoCodeInput);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutFormat, quantity]);

  const checkoutPricing = useMemo(() => {
    if (!checkoutBook) {
      return { unitPrice: 0, qty: 1, subtotal: 0, discount: 0, deliveryFee: 0, total: 0 };
    }
    const unitPrice =
      checkoutFormat === 'EBOOK' && typeof checkoutBook.ebookPriceBdt === 'number'
        ? checkoutBook.ebookPriceBdt
        : checkoutBook.priceBdt;
    const qty = checkoutFormat === 'EBOOK' ? 1 : quantity;
    const subtotal = unitPrice * qty;
    const discount = promoState.valid ? promoState.discountAmount : 0;
    const deliveryFee = checkoutFormat === 'HARD_COPY' ? checkoutBook.deliveryChargeBdt || 0 : 0;
    const total = Math.max(0, subtotal - discount + deliveryFee);
    return { unitPrice, qty, subtotal, discount, deliveryFee, total };
  }, [checkoutBook, checkoutFormat, quantity, promoState]);

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutBook || !user) return;
    setOrderError('');
    setSubmittingOrder(true);

    try {
      const res = await fetch('/api/shop/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          bookId: checkoutBook.id,
          format: checkoutFormat,
          quantity: checkoutFormat === 'EBOOK' ? 1 : quantity,
          promoCode: promoState.valid ? promoState.code || promoCodeInput : undefined,
          paymentMethod,
          senderNumber,
          transactionId,
          studentPhone,
          shippingAddress: checkoutFormat === 'HARD_COPY' ? shippingAddress : 'Digital E-Book Delivery',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrderError(data?.error || 'অর্ডার সাবমিট করা যায়নি।');
        setSubmittingOrder(false);
        return;
      }

      setOrderSuccessMsg(
        data?.ebookUnlocked
          ? `অভিনন্দন! "${checkoutBook.title}" E-Book আনলক হয়েছে।`
          : `অর্ডার সম্পন্ন হয়েছে! পেমেন্ট ভেরিফাই ও কুরিয়ার ট্র্যাকিং নিচে দেখতে পাবেন।`
      );
      setCheckoutBook(null);
      await Promise.all([fetchMyOrders(), fetchCatalog()]);
      switchView('ORDERS');
    } catch {
      setOrderError('নেটওয়ার্ক সমস্যার কারণে অর্ডার সম্পন্ন হয়নি।');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleCopyBooking = (id: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    });
  };

  const activeGatewayNumber =
    paymentMethod === 'BKASH'
      ? siteSettings.bkashNumber
      : paymentMethod === 'NAGAD'
      ? siteSettings.nagadNumber
      : siteSettings.rocketNumber;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />

      <main className="flex-1 pt-24 pb-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-8">
          {/* Header Banner */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.2em] text-rose-600 dark:text-rose-400">
                <ShoppingBag className="w-4 h-4" /> Unknown Of Physics Book Store
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                অফিশিয়াল বই ও ডিজিটাল E-Book স্টোর
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                প্রতিটি ক্লাসের জন্য সাজানো প্রিন্টেড হার্ড কপি বই ও তাৎক্ষণিক আনলকযোগ্য লকড E-Book PDF। কেনার আগে ফ্রি স্যাম্পল পেজ পড়ে দেখুন এবং অর্ডারের পার্সেল ট্র্যাকিং সরাসরি এখান থেকে ফলো করুন।
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => switchView('BROWSE')}
                className={`px-5 py-3 rounded-xl font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeView === 'BROWSE'
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <BookOpen className="w-4 h-4" /> বই স্টোর
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    setAuthModalOpen(true);
                  } else {
                    switchView('ORDERS');
                  }
                }}
                className={`px-5 py-3 rounded-xl font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeView === 'ORDERS'
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Truck className="w-4 h-4" /> আমার অর্ডার ও ট্র্যাকিং
                {orders.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-black tabular-nums">
                    {orders.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {orderSuccessMsg && (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-4 text-sm font-bold">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{orderSuccessMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setOrderSuccessMsg('')}
                className="p-1 rounded-lg hover:bg-emerald-200/50 dark:hover:bg-emerald-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeView === 'BROWSE' ? (
            <div className="space-y-6">
              {/* Class Bookshelf Selector + Format Filter */}
              <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <GraduationCap className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    ক্লাসভিত্তিক বই শেলফ (Class-wise Bookshelf)
                    {detectedStudentClass && (
                      <span className="px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 normal-case">
                        আপনার ক্লাস: {CLASS_TABS.find((t) => t.id === detectedStudentClass)?.label}
                      </span>
                    )}
                  </div>

                  {/* Format Filter: All / Hard Copy / E-Book */}
                  <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-800">
                    {(
                      [
                        { id: 'ALL', label: 'সব ফরম্যাট' },
                        { id: 'HARD_COPY', label: 'Hard Copy' },
                        { id: 'EBOOK', label: 'E-Book (PDF)' },
                      ] as const
                    ).map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => setSelectedFormat(fmt.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                          selectedFormat === fmt.id
                            ? 'bg-slate-900 dark:bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Class Tabs */}
                <div className="flex flex-wrap gap-2">
                  {CLASS_TABS.map((cls) => {
                    const isActive = selectedClass === cls.id;
                    const countInClass =
                      cls.id === 'ALL'
                        ? books.length
                        : books.filter((b) => b.classCategory === cls.id).length;
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => {
                          setSelectedClass(cls.id);
                          setUserPickedClassManually(true);
                        }}
                        className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                        }`}
                      >
                        <span>{cls.label}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-black tabular-nums ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {countInClass}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Coupons Banner */}
              {coupons.length > 0 && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-200">
                    <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    বুক শপ প্রোমো কুপন ব্যবহার করে ডিসকাউন্ট পান:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {coupons.map((cp) => (
                      <button
                        key={cp.id}
                        type="button"
                        onClick={() => handleCopyBooking(`cp_${cp.id}`, cp.code)}
                        className="px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-mono font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5 hover:border-amber-500"
                      >
                        <Tag className="w-3 h-3" />
                        {cp.code} (
                        {cp.discountType === 'PERCENT' ? `${cp.discountValue}% OFF` : `৳${cp.discountValue} OFF`})
                        {copiedId === `cp_${cp.id}` ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3 opacity-60" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Books Grid */}
              {loadingBooks ? (
                <div className="py-20 flex justify-center">
                  <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
                </div>
              ) : filteredBooks.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-16 px-6 text-center space-y-3">
                  <BookOpen className="w-10 h-10 text-slate-400 mx-auto" />
                  <h3 className="text-lg font-extrabold text-slate-800 dark:text-slate-100">
                    এই ক্লাস বা ফরম্যাটে এখনো কোনো বই পাওয়া যায়নি
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    অন্য ক্লাসের বই দেখতে উপরের ট্যাব থেকে &ldquo;All Classes&rdquo; নির্বাচন করুন।
                  </p>
                  {selectedClass !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClass('ALL');
                        setSelectedFormat('ALL');
                        setUserPickedClassManually(true);
                      }}
                      className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700"
                    >
                      সব ক্লাসের বই দেখুন
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {filteredBooks.map((book) => {
                    const isUnlocked = unlockedBookIds.includes(book.id);
                    const hardPrice = book.priceBdt;
                    const ebookPrice =
                      typeof book.ebookPriceBdt === 'number' ? book.ebookPriceBdt : book.priceBdt;
                    const primaryPrice = book.formatMode === 'EBOOK' ? ebookPrice : hardPrice;
                    const hasSample = book.previewImages && book.previewImages.length > 0;
                    const classMeta = CLASS_TABS.find((t) => t.id === book.classCategory);

                    return (
                      <article
                        key={book.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between transition-colors hover:border-blue-500/50"
                      >
                        <div>
                          <div className="relative aspect-[3/4] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            {book.coverUrl ? (
                              <img
                                src={book.coverUrl}
                                alt={book.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-slate-800 to-slate-950 text-white">
                                <BookOpen className="w-12 h-12 text-blue-400 mb-3" />
                                <p className="text-base font-black line-clamp-3">{book.title}</p>
                                <p className="text-xs text-slate-400 mt-1">{book.author}</p>
                              </div>
                            )}

                            {book.discountPercent > 0 && (
                              <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-black tabular-nums">
                                {book.discountPercent}% OFF
                              </span>
                            )}

                            <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-slate-950/85 text-white text-[11px] font-bold">
                              {classMeta?.label || book.classCategory}
                            </span>

                            {hasSample && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewBook(book);
                                  setPreviewIndex(0);
                                }}
                                className="absolute bottom-3 left-3 right-3 py-2 px-3 rounded-xl bg-slate-950/85 hover:bg-blue-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 backdrop-blur-sm transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" /> একটু পড়ে দেখুন (Free Sample · {book.previewImages.length} পৃষ্ঠা)
                              </button>
                            )}
                          </div>

                          <div className="p-5 space-y-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(book.formatMode === 'HARD_COPY' || book.formatMode === 'BOTH') && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                  <Package className="w-3 h-3" /> Hard Copy
                                </span>
                              )}
                              {(book.formatMode === 'EBOOK' || book.formatMode === 'BOTH') && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                                  {isUnlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                                  E-Book PDF
                                </span>
                              )}
                              {book.totalPages ? (
                                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                  · {book.totalPages} পৃষ্ঠা
                                </span>
                              ) : null}
                            </div>

                            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                              {book.title}
                            </h3>
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                              লেখক: {book.author}
                            </p>
                            {book.description && (
                              <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                                {book.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                          <div className="flex items-end justify-between gap-2">
                            <div>
                              <div className="flex items-baseline gap-2">
                                <span className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                                  ৳{primaryPrice}
                                </span>
                                {book.originalPriceBdt > primaryPrice && (
                                  <span className="text-xs font-bold text-slate-400 line-through tabular-nums">
                                    ৳{book.originalPriceBdt}
                                  </span>
                                )}
                              </div>
                              {book.formatMode === 'BOTH' && (
                                <p className="text-[11px] font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                                  E-Book মাত্র ৳{ebookPrice}
                                </p>
                              )}
                            </div>

                            {book.formatMode !== 'EBOOK' && (
                              <span
                                className={`text-[11px] font-bold tabular-nums ${
                                  book.stock > 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {book.stock > 0 ? `Stock: ${book.stock}` : 'Out of stock'}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-2">
                            {isUnlocked && book.hasEbookPdf && (
                              <button
                                type="button"
                                onClick={() => setReadingEbook({ bookId: book.id, title: book.title })}
                                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                              >
                                <Unlock className="w-4 h-4" /> E-Book পড়ুন (Unlocked)
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => openCheckout(book)}
                              className="w-full py-3 px-4 rounded-xl bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-opacity whitespace-nowrap"
                            >
                              <ShoppingBag className="w-4 h-4" />
                              {book.formatMode === 'EBOOK'
                                ? 'E-Book কিনুন'
                                : book.formatMode === 'BOTH'
                                ? 'অর্ডার করুন (Hard Copy / E-Book)'
                                : 'বই অর্ডার করুন'}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* MY ORDERS & PARCEL TRACKING TAB */
            <div className="space-y-6">
              {!user ? (
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
                  <Lock className="w-10 h-10 text-blue-600 mx-auto" />
                  <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    অর্ডার ও পার্সেল ট্র্যাকিং দেখতে লগইন করুন
                  </h3>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm"
                  >
                    লগইন করুন
                  </button>
                </div>
              ) : loadingOrders ? (
                <div className="py-16 flex justify-center">
                  <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
                </div>
              ) : orders.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-16 px-6 text-center space-y-3">
                  <Package className="w-10 h-10 text-slate-400 mx-auto" />
                  <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    আপনার কোনো বই অর্ডার এখনো নেই
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    বুক শপ থেকে আপনার পছন্দের বই অর্ডার করলে এখানে কুরিয়ার পার্সেল ট্র্যাকিং ও আনলকড E-Book দেখতে পাবেন।
                  </p>
                  <button
                    type="button"
                    onClick={() => switchView('BROWSE')}
                    className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold"
                  >
                    বই ব্রাউজ করুন
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  {orders.map((order) => {
                    const currentStepIdx = Math.max(
                      0,
                      TRACKING_STEPS.findIndex((s) => s.key === order.trackingStage)
                    );
                    const isPaid = order.paymentStatus === 'PAID';
                    const isEbook = order.format === 'EBOOK';

                    return (
                      <div
                        key={order.id}
                        className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 space-y-6"
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
                          <div className="flex items-start gap-4">
                            <div className="w-16 aspect-[3/4] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 border border-slate-200 dark:border-slate-700">
                              {order.bookCoverUrl ? (
                                <img
                                  src={order.bookCoverUrl}
                                  alt={order.bookTitle}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-slate-400">
                                  <BookOpen className="w-6 h-6" />
                                </div>
                              )}
                            </div>
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-black text-slate-500 dark:text-slate-400">
                                  ORDER #{order.id.slice(-8).toUpperCase()}
                                </span>
                                <span
                                  className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                    isPaid
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                  }`}
                                >
                                  {isPaid ? 'Payment Verified (PAID)' : 'Pending Verification'}
                                </span>
                                <span className="px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-black">
                                  {isEbook ? 'E-Book (PDF)' : `Hard Copy × ${order.quantity}`}
                                </span>
                              </div>
                              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                                {order.bookTitle}
                              </h3>
                              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                তারিখ: {new Date(order.createdAt).toLocaleString()} · মেথড:{' '}
                                {order.paymentMethod} {order.transactionId ? `(${order.transactionId})` : ''}
                                {order.promoCode ? ` · কুপন: ${order.promoCode} (-৳${order.promoDiscountBdt})` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="text-left md:text-right shrink-0">
                            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                              Total Payable
                            </p>
                            <p className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                              ৳{order.amountBdt}
                            </p>
                          </div>
                        </div>

                        {isEbook ? (
                          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-start gap-3">
                              {isPaid ? (
                                <Unlock className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              ) : (
                                <Lock className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              )}
                              <div>
                                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                                  {isPaid
                                    ? 'আপনার E-Book PDF টি আনলক করা হয়েছে!'
                                    : 'E-Book PDF টি বর্তমানে লক করা আছে'}
                                </p>
                                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                                  {isPaid
                                    ? 'এখনই অনলাইনে পড়তে পারবেন অথবা আপনার ডিভাইসে PDF ডাউনলোড করে রাখতে পারবেন।'
                                    : 'অ্যাডমিন আপনার পেমেন্ট যাচাই করে PAID করামাত্রই অটোমেটিক আপনার জন্য PDF আনলক হয়ে যাবে।'}
                                </p>
                              </div>
                            </div>

                            {isPaid && (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReadingEbook({ bookId: order.bookId, title: order.bookTitle })
                                  }
                                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <FileText className="w-4 h-4" /> E-Book পড়ুন
                                </button>
                                <a
                                  href={`/api/shop/books/${encodeURIComponent(order.bookId)}/ebook?userId=${encodeURIComponent(
                                    user.id
                                  )}&download=1`}
                                  className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <Download className="w-4 h-4" /> Download PDF
                                </a>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-5">
                            {/* Courier & Parcel Booking Status Box */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4">
                              <div className="space-y-1">
                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Courier Service Status
                                </p>
                                <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                                  <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                  {order.courierName
                                    ? order.courierName
                                    : order.trackingStage === 'COURIER_BOOKED' ||
                                      order.trackingStage === 'OUT_FOR_DELIVERY' ||
                                      order.trackingStage === 'DELIVERED'
                                    ? 'Booked with Courier'
                                    : 'কুরিয়ারে বুকিংয়ের অপেক্ষায়'}
                                </p>
                              </div>

                              <div className="space-y-1">
                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Parcel Booking Number
                                </p>
                                {order.parcelBookingNumber ? (
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono text-sm font-black text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800">
                                      {order.parcelBookingNumber}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyBooking(order.id, order.parcelBookingNumber || '')
                                      }
                                      className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500"
                                      title="Copy Parcel Number"
                                    >
                                      {copiedId === order.id ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                ) : (
                                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                                    বুকিং হওয়ার সাথে সাথে নম্বর এখানে দেখাবে
                                  </p>
                                )}
                              </div>

                              <div className="space-y-1">
                                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Delivery Address & Phone
                                </p>
                                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-start gap-1.5">
                                  <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                                  <span>
                                    {order.shippingAddress} ({order.studentPhone})
                                  </span>
                                </p>
                              </div>
                            </div>

                            {order.courierNote && (
                              <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 px-4 py-2.5 rounded-xl">
                                কুরিয়ার নোট: {order.courierNote}
                              </p>
                            )}

                            {/* 6-Step Live Tracking Stepper */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                              {TRACKING_STEPS.map((step, idx) => {
                                const done = idx <= currentStepIdx;
                                const isCurrent = idx === currentStepIdx;
                                return (
                                  <div
                                    key={step.key}
                                    className={`p-3 rounded-xl border text-left transition-colors ${
                                      isCurrent
                                        ? 'border-blue-600 bg-blue-50/90 dark:bg-blue-950/50'
                                        : done
                                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30'
                                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 opacity-65'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between mb-1">
                                      <span className="text-[10px] font-black tabular-nums text-slate-500 dark:text-slate-400">
                                        0{idx + 1}
                                      </span>
                                      {done && (
                                        <CheckCircle2
                                          className={`w-3.5 h-3.5 ${
                                            isCurrent
                                              ? 'text-blue-600 dark:text-blue-400'
                                              : 'text-emerald-600 dark:text-emerald-400'
                                          }`}
                                        />
                                      )}
                                    </div>
                                    <p className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight">
                                      {step.label}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* FREE SAMPLE PAGE READER MODAL */}
      {previewBook && previewBook.previewImages.length > 0 && (
        <div className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[92vh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400">
                  Free Sample Preview
                </p>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white line-clamp-1">
                  {previewBook.title} — Page {previewIndex + 1} of {previewBook.previewImages.length}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewBook(null)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-950 p-4 flex items-center justify-center">
              <img
                src={previewBook.previewImages[previewIndex]}
                alt={`${previewBook.title} sample page ${previewIndex + 1}`}
                className="max-h-[65vh] w-auto object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-white"
              />
            </div>

            <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={previewIndex <= 0}
                  onClick={() => setPreviewIndex((i) => Math.max(0, i - 1))}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold disabled:opacity-40 flex items-center gap-1 text-slate-700 dark:text-slate-200"
                >
                  <ChevronLeft className="w-4 h-4" /> আগের পৃষ্ঠা
                </button>
                <button
                  type="button"
                  disabled={previewIndex >= previewBook.previewImages.length - 1}
                  onClick={() =>
                    setPreviewIndex((i) => Math.min(previewBook.previewImages.length - 1, i + 1))
                  }
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold disabled:opacity-40 flex items-center gap-1 text-slate-700 dark:text-slate-200"
                >
                  পরের পৃষ্ঠা <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = previewBook;
                  setPreviewBook(null);
                  openCheckout(target);
                }}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-2"
              >
                <ShoppingBag className="w-4 h-4" /> পুরো বইটি কিনুন (৳{previewBook.priceBdt})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UNLOCKED E-BOOK PDF READER MODAL */}
      {readingEbook && user && (
        <div className="fixed inset-0 z-[125] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-5xl h-[90vh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Unlock className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white line-clamp-1">
                  {readingEbook.title} — Unlocked E-Book PDF
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/shop/books/${encodeURIComponent(readingEbook.bookId)}/ebook?userId=${encodeURIComponent(
                    user.id
                  )}&download=1`}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" /> Download
                </a>
                <button
                  type="button"
                  onClick={() => setReadingEbook(null)}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <iframe
              title={readingEbook.title}
              src={`/api/shop/books/${encodeURIComponent(readingEbook.bookId)}/ebook?userId=${encodeURIComponent(
                user.id
              )}`}
              className="flex-1 w-full bg-slate-100 dark:bg-slate-950"
            />
          </div>
        </div>
      )}

      {/* BOOK CHECKOUT MODAL */}
      {checkoutBook && (
        <div className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400">
                  Book Checkout
                </p>
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {checkoutBook.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutBook(null)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleOrderSubmit} className="space-y-5">
              {/* Format selector */}
              <div className="space-y-2">
                <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  কোন ফরম্যাটে নেবেন?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(checkoutBook.formatMode === 'HARD_COPY' || checkoutBook.formatMode === 'BOTH') && (
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutFormat('HARD_COPY');
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition-colors ${
                        checkoutFormat === 'HARD_COPY'
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Package className="w-4 h-4 text-amber-600" /> Hard Copy Book
                        </span>
                        <span className="font-black text-slate-900 dark:text-white tabular-nums">
                          ৳{checkoutBook.priceBdt}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        কুরিয়ার ডেলিভারি চার্জ ৳{checkoutBook.deliveryChargeBdt} · পার্সেল ট্র্যাকিং সহ
                      </p>
                    </button>
                  )}

                  {(checkoutBook.formatMode === 'EBOOK' || checkoutBook.formatMode === 'BOTH') && (
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutFormat('EBOOK');
                        if (paymentMethod === 'COD') setPaymentMethod('BKASH');
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition-colors ${
                        checkoutFormat === 'EBOOK'
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <FileText className="w-4 h-4 text-blue-600" /> E-Book (PDF)
                        </span>
                        <span className="font-black text-slate-900 dark:text-white tabular-nums">
                          ৳
                          {typeof checkoutBook.ebookPriceBdt === 'number'
                            ? checkoutBook.ebookPriceBdt
                            : checkoutBook.priceBdt}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        ডেলিভারি চার্জ ৳০ · পেমেন্ট ভেরিফাই হলেই PDF আনলক
                      </p>
                    </button>
                  )}
                </div>
              </div>

              {checkoutFormat === 'HARD_COPY' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                      বইয়ের সংখ্যা (Quantity)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, Math.min(20, checkoutBook.stock || 20))}
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold text-sm text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                      যোগাযোগের মোবাইল নম্বর *
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="tel"
                        required
                        placeholder="01XXXXXXXXX"
                        value={studentPhone}
                        onChange={(e) => setStudentPhone(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {checkoutFormat === 'EBOOK' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    যোগাযোগের মোবাইল নম্বর *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="01XXXXXXXXX"
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold text-sm text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {checkoutFormat === 'HARD_COPY' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    পূর্ণ ডেলিভারি ঠিকানা (বাসা/হল, রোড, থানা, জেলা) *
                  </label>
                  <textarea
                    required
                    rows={2}
                    placeholder="উদাহরণ: বাসা ১২, রোড ৪, মিরপুর ১০, ঢাকা-১২১৬"
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium text-sm text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {/* Coupon Box */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  প্রোমো / কুপন কোড (যদি থাকে)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="যেমন: BOOK20"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                    className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono font-bold text-sm text-slate-900 dark:text-white uppercase"
                  />
                  <button
                    type="button"
                    disabled={validatingPromo || !promoCodeInput.trim()}
                    onClick={() => applyPromoCode()}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold disabled:opacity-40 whitespace-nowrap"
                  >
                    {validatingPromo ? 'চেক হচ্ছে...' : 'Apply Coupon'}
                  </button>
                </div>
                {promoState.applied && promoState.message && (
                  <p
                    className={`text-xs font-bold ${
                      promoState.valid
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {promoState.message}
                  </p>
                )}
              </div>

              {/* Price Summary */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>
                    বইয়ের মূল্য (৳{checkoutPricing.unitPrice} × {checkoutPricing.qty})
                  </span>
                  <span className="font-bold tabular-nums">৳{checkoutPricing.subtotal}</span>
                </div>
                {checkoutPricing.discount > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-bold">
                    <span>কুপন ছাড় ({promoState.code})</span>
                    <span className="tabular-nums">-৳{checkoutPricing.discount}</span>
                  </div>
                )}
                {checkoutFormat === 'HARD_COPY' && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>কুরিয়ার ডেলিভারি চার্জ</span>
                    <span className="font-bold tabular-nums">+৳{checkoutPricing.deliveryFee}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between text-base font-black text-slate-900 dark:text-white">
                  <span>সর্বমোট পরিশোধযোগ্য</span>
                  <span className="tabular-nums">৳{checkoutPricing.total}</span>
                </div>
              </div>

              {/* Payment Method */}
              {checkoutPricing.total > 0 && (
                <div className="space-y-3">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                    পেমেন্ট মেথড নির্বাচন করুন
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(['BKASH', 'NAGAD', 'ROCKET', 'COD'] as BookPaymentMethod[])
                      .filter((m) => !(checkoutFormat === 'EBOOK' && m === 'COD'))
                      .map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPaymentMethod(m)}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold transition-colors ${
                            paymentMethod === m
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {m === 'COD' ? 'Cash On Delivery' : m}
                        </button>
                      ))}
                  </div>

                  {paymentMethod !== 'COD' ? (
                    <div className="rounded-2xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-3">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        নিচের <span className="font-black text-blue-700 dark:text-blue-300">{paymentMethod}</span> নম্বরে{' '}
                        <span className="font-black tabular-nums">৳{checkoutPricing.total}</span> Send Money করে Transaction ID দিন:
                      </p>
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-700 font-mono text-sm font-black text-slate-900 dark:text-white">
                        {activeGatewayNumber}
                        <button
                          type="button"
                          onClick={() => handleCopyBooking('gateway_num', activeGatewayNumber)}
                          className="text-blue-600 dark:text-blue-400"
                        >
                          {copiedId === 'gateway_num' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <input
                          type="text"
                          required
                          placeholder="যে নম্বর থেকে পাঠিয়েছেন"
                          value={senderNumber}
                          onChange={(e) => setSenderNumber(e.target.value)}
                          className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                        />
                        <input
                          type="text"
                          required
                          placeholder="Transaction ID (TrxID) *"
                          value={transactionId}
                          onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                          className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-black text-slate-900 dark:text-white uppercase"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 rounded-xl">
                      কুরিয়ার ডেলিভারি হাতে পেয়ে টাকা পরিশোধ করতে পারবেন। অর্ডার কনফার্ম করলে কুরিয়ারে পার্সেল বুকিং দেওয়া হবে।
                    </p>
                  )}
                </div>
              )}

              {orderError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300">
                  {orderError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCheckoutBook(null)}
                  className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submittingOrder}
                  className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-2"
                >
                  {submittingOrder ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  অর্ডার কনফার্ম করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <StudentAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      <Footer />
    </div>
  );
}
