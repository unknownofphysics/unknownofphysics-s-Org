import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Edit,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Package,
  Plus,
  Save,
  Trash2,
  Truck,
  Unlock,
  Upload,
  X,
} from 'lucide-react';

export type BookClassCategory =
  | 'CLASS_6'
  | 'CLASS_7'
  | 'CLASS_8'
  | 'SSC'
  | 'HSC_SCIENCE'
  | 'ADMISSION';

export type BookFormatMode = 'EBOOK' | 'HARD_COPY' | 'BOTH';

export type BookTrackingStage =
  | 'ORDER_PLACED'
  | 'PAYMENT_VERIFIED'
  | 'PACKED'
  | 'COURIER_BOOKED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED';

export interface AdminBookItem {
  id: string;
  title: string;
  subtitle?: string;
  author?: string;
  description?: string;
  classCategory: BookClassCategory;
  formatMode: BookFormatMode;
  originalPriceBdt?: number;
  priceBdt: number;
  ebookPriceBdt?: number;
  deliveryChargeBdt: number;
  discountPercent?: number | null;
  coverUrl: string;
  previewImages: string[];
  ebookPdfFile?: string;
  ebookPdfName?: string;
  totalPages?: number;
  stock: number;
  active: boolean;
  featured?: boolean;
  createdAt: string;
}

export interface AdminBookOrderItem {
  id: string;
  bookId: string;
  bookTitle: string;
  bookCoverUrl?: string;
  userId: string;
  studentId?: string;
  studentName: string;
  studentPhone: string;
  studentClass?: string;
  format: 'EBOOK' | 'HARD_COPY';
  quantity: number;
  unitPriceBdt: number;
  promoCode?: string;
  promoDiscountBdt: number;
  deliveryFeeBdt: number;
  amountBdt: number;
  paymentMethod: string;
  paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
  transactionId: string;
  senderNumber?: string;
  shippingAddress: string;
  trackingStage: BookTrackingStage;
  courierName: string;
  parcelBookingNumber: string;
  courierNote: string;
  createdAt: string;
}

export const BOOK_CLASS_OPTIONS: Array<{
  id: BookClassCategory;
  enLabel: string;
  bnLabel: string;
}> = [
  { id: 'CLASS_6', enLabel: 'Class 6', bnLabel: 'ষষ্ঠ শ্রেণি' },
  { id: 'CLASS_7', enLabel: 'Class 7', bnLabel: 'সপ্তম শ্রেণি' },
  { id: 'CLASS_8', enLabel: 'Class 8', bnLabel: 'অষ্টম শ্রেণি' },
  { id: 'SSC', enLabel: 'SSC (9-10)', bnLabel: 'এসএসসি / ৯ম-১০ম' },
  { id: 'HSC_SCIENCE', enLabel: 'HSC Science', bnLabel: 'এইচএসসি বিজ্ঞান' },
  { id: 'ADMISSION', enLabel: 'Admission', bnLabel: 'ভার্সিটি / মেডিকেল' },
];

export const TRACKING_STAGE_LABELS: Array<{
  id: BookTrackingStage;
  label: string;
}> = [
  { id: 'ORDER_PLACED', label: 'Order Placed' },
  { id: 'PAYMENT_VERIFIED', label: 'Payment Verified' },
  { id: 'PACKED', label: 'Packed & Ready' },
  { id: 'COURIER_BOOKED', label: 'Courier Booked' },
  { id: 'OUT_FOR_DELIVERY', label: 'Out For Delivery' },
  { id: 'DELIVERED', label: 'Delivered' },
];

interface AdminShopManagerProps {
  adminToken: string | null;
  onShowToast: (msg: string) => void;
  onOrdersCountChange?: (pendingCount: number) => void;
}

export default function AdminShopManager({
  adminToken,
  onShowToast,
  onOrdersCountChange,
}: AdminShopManagerProps) {
  const [subTab, setSubTab] = useState<'books' | 'orders'>('books');
  const [books, setBooks] = useState<AdminBookItem[]>([]);
  const [orders, setOrders] = useState<AdminBookOrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingBook, setSavingBook] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingPreviews, setUploadingPreviews] = useState(false);
  const [uploadingEbook, setUploadingEbook] = useState(false);
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(null);
  const [orderDrafts, setOrderDrafts] = useState<
    Record<
      string,
      {
        paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
        trackingStage: BookTrackingStage;
        courierName: string;
        parcelBookingNumber: string;
        courierNote: string;
      }
    >
  >({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'PENDING' | 'PAID' | 'COURIER_BOOKED'>('ALL');
  const [classFilter, setClassFilter] = useState<'ALL' | BookClassCategory>('ALL');

  // Book editor state
  const [editingBookId, setEditingBookId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState('');
  const [description, setDescription] = useState('');
  const [classCategory, setClassCategory] = useState<BookClassCategory>('HSC_SCIENCE');
  const [formatMode, setFormatMode] = useState<BookFormatMode>('BOTH');
  const [originalPriceBdt, setOriginalPriceBdt] = useState('');
  const [discountPercent, setDiscountPercent] = useState('');
  const [priceBdt, setPriceBdt] = useState('350');
  const [ebookPriceBdt, setEbookPriceBdt] = useState('150');
  const [deliveryChargeBdt, setDeliveryChargeBdt] = useState('60');
  const [stock, setStock] = useState('50');
  const [totalPages, setTotalPages] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [previewImages, setPreviewImages] = useState<string[]>([]);
  const [ebookPdfFile, setEbookPdfFile] = useState('');
  const [ebookPdfName, setEbookPdfName] = useState('');
  const [active, setActive] = useState(true);

  const authHeaders = useCallback(
    (withJson = false): Record<string, string> => {
      const h: Record<string, string> = {};
      if (withJson) h['Content-Type'] = 'application/json';
      if (adminToken) h['Authorization'] = `Bearer ${adminToken}`;
      return h;
    },
    [adminToken]
  );

  const loadShopData = useCallback(async () => {
    setLoading(true);
    try {
      const [booksRes, ordersRes] = await Promise.all([
        fetch('/api/shop/admin/books', {
          headers: authHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/shop/admin/orders', {
          headers: authHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);
      if (booksRes.ok) {
        const bData = await booksRes.json();
        setBooks(Array.isArray(bData.books) ? bData.books : []);
      }
      if (ordersRes.ok) {
        const oData = await ordersRes.json();
        const loadedOrders: AdminBookOrderItem[] = Array.isArray(oData.orders)
          ? oData.orders
          : [];
        setOrders(loadedOrders);
        const drafts: typeof orderDrafts = {};
        for (const o of loadedOrders) {
          drafts[o.id] = {
            paymentStatus: o.paymentStatus,
            trackingStage: o.trackingStage,
            courierName: o.courierName || '',
            parcelBookingNumber: o.parcelBookingNumber || '',
            courierNote: o.courierNote || '',
          };
        }
        setOrderDrafts(drafts);
        onOrdersCountChange?.(
          loadedOrders.filter((o) => o.paymentStatus === 'PENDING').length
        );
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onOrdersCountChange]);

  useEffect(() => {
    loadShopData();
  }, [loadShopData]);

  const resetBookForm = () => {
    setEditingBookId(null);
    setTitle('');
    setSubtitle('');
    setAuthor('');
    setDescription('');
    setClassCategory('HSC_SCIENCE');
    setFormatMode('BOTH');
    setOriginalPriceBdt('');
    setDiscountPercent('');
    setPriceBdt('350');
    setEbookPriceBdt('150');
    setDeliveryChargeBdt('60');
    setStock('50');
    setTotalPages('');
    setCoverUrl('');
    setPreviewImages([]);
    setEbookPdfFile('');
    setEbookPdfName('');
    setActive(true);
  };

  const handleEditBook = (book: AdminBookItem) => {
    setEditingBookId(book.id);
    setTitle(book.title);
    setSubtitle(book.subtitle || '');
    setAuthor(book.author || '');
    setDescription(book.description || '');
    setClassCategory(book.classCategory);
    setFormatMode(book.formatMode);
    setOriginalPriceBdt(book.originalPriceBdt ? String(book.originalPriceBdt) : '');
    setDiscountPercent(
      typeof book.discountPercent === 'number' && book.discountPercent > 0
        ? String(book.discountPercent)
        : ''
    );
    setPriceBdt(String(book.priceBdt ?? 0));
    setEbookPriceBdt(
      typeof book.ebookPriceBdt === 'number' ? String(book.ebookPriceBdt) : String(book.priceBdt ?? 0)
    );
    setDeliveryChargeBdt(String(book.deliveryChargeBdt ?? 60));
    setStock(String(book.stock ?? 50));
    setTotalPages(book.totalPages ? String(book.totalPages) : '');
    setCoverUrl(book.coverUrl || '');
    setPreviewImages(Array.isArray(book.previewImages) ? book.previewImages : []);
    setEbookPdfFile(book.ebookPdfFile || '');
    setEbookPdfName(book.ebookPdfName || '');
    setActive(book.active !== false);
    setSubTab('books');
  };

  const handleOriginalPriceChange = (val: string) => {
    setOriginalPriceBdt(val);
    const orig = Number(val) || 0;
    const pct = Number(discountPercent) || 0;
    const cur = Number(priceBdt) || 0;
    if (orig > 0 && pct > 0 && pct < 100) {
      setPriceBdt(String(Math.max(1, Math.round(orig * (1 - pct / 100)))));
    } else if (orig > cur && cur > 0) {
      setDiscountPercent(String(Math.round(((orig - cur) / orig) * 100)));
    }
  };

  const handleDiscountPctChange = (val: string) => {
    setDiscountPercent(val);
    const pct = Number(val) || 0;
    const orig = Number(originalPriceBdt) || 0;
    if (orig > 0 && pct > 0 && pct <= 99) {
      setPriceBdt(String(Math.max(1, Math.round(orig * (1 - pct / 100)))));
    }
  };

  const handleUploadCover = async (file: File | undefined) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      const res = await fetch('/api/shop/admin/upload-cover', {
        method: 'POST',
        headers: {
          ...authHeaders(false),
          'Content-Type': file.type || 'image/jpeg',
          'x-file-name': encodeURIComponent(file.name),
        },
        credentials: 'same-origin',
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        setCoverUrl(data.url);
        onShowToast('বইয়ের কভার ছবি আপলোড হয়েছে (অটো-ফিট)।');
      } else {
        onShowToast(data.error || 'কভার ছবি আপলোড করা যায়নি।');
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const handleUploadPreviewPages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingPreviews(true);
    try {
      const added: string[] = [];
      for (const file of Array.from(files)) {
        const res = await fetch('/api/shop/admin/upload-preview', {
          method: 'POST',
          headers: {
            ...authHeaders(false),
            'Content-Type': file.type || 'image/jpeg',
            'x-file-name': encodeURIComponent(file.name),
          },
          credentials: 'same-origin',
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.url) {
          added.push(data.url);
        }
      }
      if (added.length > 0) {
        setPreviewImages((prev) => [...prev, ...added]);
        onShowToast(`${added.length} টি ফ্রি স্যাম্পল পেইজ আপলোড হয়েছে!`);
      } else {
        onShowToast('স্যাম্পল পেইজ আপলোড করা যায়নি।');
      }
    } finally {
      setUploadingPreviews(false);
    }
  };

  const handleUploadEbookPdf = async (file: File | undefined) => {
    if (!file) return;
    setUploadingEbook(true);
    try {
      const res = await fetch('/api/shop/admin/upload-ebook', {
        method: 'POST',
        headers: {
          ...authHeaders(false),
          'Content-Type': file.type || 'application/pdf',
          'x-file-name': encodeURIComponent(file.name),
        },
        credentials: 'same-origin',
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ebookPdfFile) {
        setEbookPdfFile(data.ebookPdfFile);
        setEbookPdfName(data.ebookPdfName || file.name);
        onShowToast('E-Book PDF নিরাপদ ও লকড অবস্থায় আপলোড হয়েছে!');
      } else {
        onShowToast(data.error || 'PDF আপলোড করা যায়নি।');
      }
    } finally {
      setUploadingEbook(false);
    }
  };

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onShowToast('বইয়ের নাম লিখুন।');
      return;
    }
    setSavingBook(true);
    try {
      const res = await fetch('/api/shop/admin/books', {
        method: 'POST',
        headers: authHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          id: editingBookId || undefined,
          title: title.trim(),
          subtitle: subtitle.trim(),
          author: author.trim(),
          description: description.trim(),
          classCategory,
          formatMode,
          originalPriceBdt: originalPriceBdt ? Number(originalPriceBdt) : 0,
          priceBdt: Number(priceBdt) || 0,
          ebookPriceBdt: formatMode === 'BOTH' ? Number(ebookPriceBdt) || 0 : undefined,
          deliveryChargeBdt: formatMode === 'EBOOK' ? 0 : Number(deliveryChargeBdt) || 0,
          stock: Number(stock) || 0,
          totalPages: totalPages ? Number(totalPages) : undefined,
          coverUrl,
          previewImages,
          ebookPdfFile,
          ebookPdfName,
          active,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onShowToast(data.error || 'বই সংরক্ষণ করা যায়নি।');
        return;
      }
      onShowToast(editingBookId ? 'বই আপডেট হয়েছে!' : 'নতুন বই শপ-এ যুক্ত হয়েছে!');
      resetBookForm();
      await loadShopData();
    } finally {
      setSavingBook(false);
    }
  };

  const handleDeleteBook = async (bookId: string) => {
    const res = await fetch(`/api/shop/admin/books/${encodeURIComponent(bookId)}`, {
      method: 'DELETE',
      headers: authHeaders(false),
      credentials: 'same-origin',
    });
    setConfirmDeleteBookId(null);
    if (res.ok) {
      if (editingBookId === bookId) resetBookForm();
      onShowToast('বইটি ডিলিট করা হয়েছে।');
      await loadShopData();
    } else {
      onShowToast('বই ডিলিট করা যায়নি।');
    }
  };

  const handleSaveOrderTracking = async (orderId: string) => {
    const draft = orderDrafts[orderId];
    if (!draft) return;
    setSavingOrderId(orderId);
    try {
      const res = await fetch(`/api/shop/admin/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: authHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify(draft),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onShowToast(data.error || 'অর্ডার আপডেট করা যায়নি।');
        return;
      }
      onShowToast('অর্ডার স্ট্যাটাস ও কুরিয়ার ট্র্যাকিং আপডেট হয়েছে!');
      await loadShopData();
    } finally {
      setSavingOrderId(null);
    }
  };

  const filteredBooks =
    classFilter === 'ALL' ? books : books.filter((b) => b.classCategory === classFilter);
  const filteredOrders = orders.filter((o) => {
    if (orderFilter === 'ALL') return true;
    if (orderFilter === 'PENDING') return o.paymentStatus === 'PENDING';
    if (orderFilter === 'PAID') return o.paymentStatus === 'PAID';
    if (orderFilter === 'COURIER_BOOKED') return o.trackingStage === 'COURIER_BOOKED';
    return true;
  });

  return (
    <div className="p-6 sm:p-10 space-y-8">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-6">
        <div>
          <h3 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <BookOpen className="w-6 h-6 text-rose-600" />
            Book Shop &amp; Parcel Tracking Manager
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            ক্লাসভিত্তিক E-Book ও Hard Copy বই যুক্ত করুন, ফ্রি স্যাম্পল পেইজ দিন, লকড PDF আপলোড করুন এবং কুরিয়ার পার্সেল বুকিং নম্বর আপডেট করুন।
          </p>
        </div>

        <div className="inline-flex rounded-2xl bg-slate-100 dark:bg-slate-800 p-1.5 gap-1 self-start">
          <button
            type="button"
            onClick={() => setSubTab('books')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
              subTab === 'books'
                ? 'bg-slate-900 dark:bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Books Catalog ({books.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
              subTab === 'orders'
                ? 'bg-slate-900 dark:bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            Orders &amp; Courier ({orders.length})
          </button>
        </div>
      </div>

      {subTab === 'books' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
          {/* Left 5 Cols: Add/Edit Book Form */}
          <form
            onSubmit={handleSaveBook}
            className="xl:col-span-5 p-6 rounded-3xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-rose-600" />
                {editingBookId ? 'বই এডিট করুন' : 'নতুন বই যোগ করুন'}
              </h4>
              {editingBookId && (
                <button
                  type="button"
                  onClick={resetBookForm}
                  className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  + নতুন বই
                </button>
              )}
            </div>

            {/* Cover Image Auto-Fit */}
            <div className="flex items-center gap-4">
              <div className="w-24 aspect-[3/4] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt="Book Cover"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <ImageIcon className="w-7 h-7 text-slate-300 dark:text-slate-600" />
                )}
              </div>
              <div className="flex-1 space-y-2">
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white text-xs font-bold cursor-pointer">
                  {uploadingCover ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  {uploadingCover ? 'Uploading...' : 'Upload Book Cover (Auto-Fit)'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleUploadCover(f);
                    }}
                  />
                </label>
                <input
                  type="url"
                  placeholder="অথবা কভার ইমেজ URL (https://...)"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white outline-none"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  বইয়ের নাম (Title) *
                </label>
                <input
                  required
                  type="text"
                  placeholder="যেমন: Physics Companion — ১ম পত্র"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    সাবটাইটেল / সংস্করণ
                  </label>
                  <input
                    type="text"
                    placeholder="যেমন: ২০২৬ এডিশন · রঙিন প্রিন্ট"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    লেখক / প্রকাশক
                  </label>
                  <input
                    type="text"
                    placeholder="লেখক / টিম"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>

              {/* Class Section Selection */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  শ্রেণি নির্বাচন করুন (Class Store Section) *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {BOOK_CLASS_OPTIONS.map((cls) => (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => setClassCategory(cls.id)}
                      className={`px-3 py-2 rounded-xl border text-left transition-all ${
                        classCategory === cls.id
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <p className="text-[11px] font-extrabold">{cls.enLabel}</p>
                      <p
                        className={`text-[10px] font-semibold ${
                          classCategory === cls.id
                            ? 'text-blue-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {cls.bnLabel}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Book Format Selection */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  বইয়ের ধরন (Format) *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'EBOOK' as const, label: 'E-Book Only' },
                    { id: 'HARD_COPY' as const, label: 'Hard Copy Only' },
                    { id: 'BOTH' as const, label: 'E-Book + Hard Copy' },
                  ].map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => setFormatMode(fmt.id)}
                      className={`px-2.5 py-2.5 rounded-xl border text-[11px] font-extrabold transition-colors ${
                        formatMode === fmt.id
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Pricing mirroring Courses (Crossed-out + % OFF + Offer Price + Delivery) */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                      আগের দাম (৳)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="480"
                      value={originalPriceBdt}
                      onChange={(e) => handleOriginalPriceChange(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-rose-600 uppercase mb-1">
                      ডিসকাউন্ট %
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      placeholder="25"
                      value={discountPercent}
                      onChange={(e) => handleDiscountPctChange(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-blue-600 uppercase mb-1">
                      {formatMode === 'EBOOK' ? 'E-Book দাম ৳ *' : 'নতুন দাম ৳ *'}
                    </label>
                    <input
                      required
                      type="number"
                      min={0}
                      value={priceBdt}
                      onChange={(e) => setPriceBdt(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-blue-200 dark:border-blue-800 rounded-xl text-xs font-extrabold tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {formatMode === 'BOTH' && (
                    <div>
                      <label className="block text-[10px] font-bold text-indigo-600 uppercase mb-1">
                        E-Book মূল্য ৳
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={ebookPriceBdt}
                        onChange={(e) => setEbookPriceBdt(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                      />
                    </div>
                  )}
                  {formatMode !== 'EBOOK' && (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                        ডেলিভারি চার্জ ৳
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={deliveryChargeBdt}
                        onChange={(e) => setDeliveryChargeBdt(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                      স্টক (Stock)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={stock}
                      onChange={(e) => setStock(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                      মোট পৃষ্ঠা
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="320"
                      value={totalPages}
                      onChange={(e) => setTotalPages(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Free Sample Preview Pages Upload (Custom pages admin chooses!) */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-emerald-600" />
                      ফ্রি স্যাম্পল পেইজ ({previewImages.length} টি)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      বই কেনার আগে শিক্ষার্থীরা কাস্টম এই কয়েকটি পৃষ্ঠা ফ্রিতে পড়ে দেখতে পারবে।
                    </p>
                  </div>
                  <label className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                    {uploadingPreviews ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    Add Sample Pages
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void handleUploadPreviewPages(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {previewImages.length > 0 && (
                  <div className="grid grid-cols-4 gap-2">
                    {previewImages.map((imgUrl, idx) => (
                      <div
                        key={`${imgUrl}-${idx}`}
                        className="relative aspect-[3/4] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                      >
                        <img
                          src={imgUrl}
                          alt={`Sample ${idx + 1}`}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-bold">
                          #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-1 right-1 p-1 rounded-md bg-red-600 text-white"
                          aria-label="Remove sample page"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Private Locked E-Book PDF Upload */}
              {(formatMode === 'EBOOK' || formatMode === 'BOTH') && (
                <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                        <Lock className="w-4 h-4 text-indigo-600" />
                        লকড E-Book PDF ফাইল (পেমেন্টের পর আনলক হবে)
                      </p>
                      <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                        অ্যাডমিন পেমেন্ট অ্যাপ্রুভ না করা পর্যন্ত এই PDF কোনো শিক্ষার্থী দেখতে পারবে না।
                      </p>
                    </div>
                    <label className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                      {uploadingEbook ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5" />
                      )}
                      {ebookPdfFile ? 'Replace PDF' : 'Upload PDF'}
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          void handleUploadEbookPdf(f);
                        }}
                      />
                    </label>
                  </div>
                  {ebookPdfFile && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-xs">
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 truncate flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        {ebookPdfName || ebookPdfFile}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEbookPdfFile('');
                          setEbookPdfName('');
                        }}
                        className="text-red-500 text-[11px] font-bold shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  বইয়ের বিবরণ
                </label>
                <textarea
                  rows={3}
                  placeholder="বইয়ের অধ্যায়, বৈশিষ্ট্য ও কার জন্য উপযোগী..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                শপ-এ এই বইটি প্রদর্শন করুন (Active)
              </label>

              <button
                type="submit"
                disabled={savingBook}
                className="w-full py-3.5 rounded-2xl bg-slate-900 dark:bg-blue-600 hover:opacity-95 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all"
              >
                {savingBook ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {editingBookId ? 'বই আপডেট করুন' : 'শপ-এ বই পাবলিশ করুন'}
              </button>
            </div>
          </form>

          {/* Right 7 Cols: Bookshelf Directory */}
          <div className="xl:col-span-7 space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setClassFilter('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  classFilter === 'ALL'
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                All Classes ({books.length})
              </button>
              {BOOK_CLASS_OPTIONS.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => setClassFilter(cls.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    classFilter === cls.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {cls.enLabel}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="py-16 flex justify-center">
                <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
              </div>
            ) : filteredBooks.length === 0 ? (
              <div className="p-12 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
                <BookOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-bold text-slate-500 dark:text-slate-400">
                  এই ক্যাটাগরিতে এখনো কোনো বই যোগ করা হয়নি।
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {filteredBooks.map((book) => {
                  const clsMeta = BOOK_CLASS_OPTIONS.find((c) => c.id === book.classCategory);
                  return (
                    <div
                      key={book.id}
                      className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex gap-4"
                    >
                      <div className="w-20 aspect-[3/4] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 relative">
                        {book.coverUrl ? (
                          <img
                            src={book.coverUrl}
                            alt={book.title}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <BookOpen className="w-6 h-6 text-slate-400 absolute inset-0 m-auto" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                              {clsMeta?.enLabel || book.classCategory}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                              {book.formatMode}
                            </span>
                            {book.ebookPdfFile && (
                              <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold inline-flex items-center gap-1">
                                <Lock className="w-2.5 h-2.5" /> PDF
                              </span>
                            )}
                          </div>
                          <h4 className="font-extrabold text-sm text-slate-900 dark:text-white line-clamp-2">
                            {book.title}
                          </h4>
                          <div className="flex items-center gap-2 mt-1 tabular-nums">
                            {book.originalPriceBdt && book.originalPriceBdt > book.priceBdt && (
                              <span className="text-xs text-slate-400 line-through">
                                ৳{book.originalPriceBdt}
                              </span>
                            )}
                            <span className="text-sm font-black text-rose-600 dark:text-rose-400">
                              ৳{book.priceBdt}
                            </span>
                            {book.discountPercent ? (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold">
                                -{book.discountPercent}%
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                            Sample Pages: {book.previewImages?.length || 0} · Stock: {book.stock}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleEditBook(book)}
                            className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors"
                          >
                            <Edit className="w-3 h-3" /> Edit
                          </button>
                          {confirmDeleteBookId === book.id ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteBook(book.id)}
                              className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBookId(book.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-500"
                              aria-label="Delete book"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Orders & Courier Parcel Tracking Sub-tab */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'ALL' as const, label: `All Orders (${orders.length})` },
                {
                  id: 'PENDING' as const,
                  label: `Pending (${orders.filter((o) => o.paymentStatus === 'PENDING').length})`,
                },
                {
                  id: 'PAID' as const,
                  label: `Paid (${orders.filter((o) => o.paymentStatus === 'PAID').length})`,
                },
                {
                  id: 'COURIER_BOOKED' as const,
                  label: `Courier Booked (${orders.filter((o) => o.trackingStage === 'COURIER_BOOKED').length})`,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setOrderFilter(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-colors ${
                    orderFilter === tab.id
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={loadShopData}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              Refresh
            </button>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="p-12 rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-sm font-bold text-slate-400">
              কোনো বইয়ের অর্ডার পাওয়া যায়নি।
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const draft = orderDrafts[order.id] || {
                  paymentStatus: order.paymentStatus,
                  trackingStage: order.trackingStage,
                  courierName: order.courierName || '',
                  parcelBookingNumber: order.parcelBookingNumber || '',
                  courierNote: order.courierNote || '',
                };

                return (
                  <div
                    key={order.id}
                    className="p-5 sm:p-6 rounded-3xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-slate-500">
                            #{order.id.slice(-8).toUpperCase()}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                              order.format === 'EBOOK'
                                ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                                : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {order.format === 'EBOOK' ? 'E-Book PDF' : `Hard Copy × ${order.quantity}`}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-black uppercase inline-flex items-center gap-1 ${
                              order.paymentStatus === 'PAID'
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {order.format === 'EBOOK' &&
                              (order.paymentStatus === 'PAID' ? (
                                <Unlock className="w-3 h-3" />
                              ) : (
                                <Lock className="w-3 h-3" />
                              ))}
                            {order.paymentStatus}
                          </span>
                        </div>
                        <h4 className="text-base font-black text-slate-900 dark:text-white">
                          {order.bookTitle}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                          {order.studentName} {order.studentId ? `(${order.studentId})` : ''} · ফোন:{' '}
                          {order.studentPhone}
                        </p>
                        {order.format === 'HARD_COPY' && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            ঠিকানা: {order.shippingAddress}
                          </p>
                        )}
                      </div>

                      <div className="text-left lg:text-right space-y-1 shrink-0 tabular-nums">
                        <p className="text-lg font-black text-blue-600 dark:text-blue-400">
                          ৳{order.amountBdt}
                        </p>
                        <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          {order.paymentMethod} · TrxID: {order.transactionId}
                        </p>
                        {order.promoCode && (
                          <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            Coupon: {order.promoCode} (-৳{order.promoDiscountBdt})
                          </p>
                        )}
                        <p className="text-[10px] text-slate-400">
                          {new Date(order.createdAt).toLocaleString('bn-BD', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </p>
                      </div>
                    </div>

                    {/* Courier & Payment Update Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                          Payment Status
                        </label>
                        <select
                          value={draft.paymentStatus}
                          onChange={(e) =>
                            setOrderDrafts((prev) => ({
                              ...prev,
                              [order.id]: {
                                ...draft,
                                paymentStatus: e.target.value as any,
                              },
                            }))
                          }
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none"
                        >
                          <option value="PENDING">PENDING</option>
                          <option value="PAID">PAID (Verify / Unlock)</option>
                          <option value="FAILED">FAILED</option>
                          <option value="CANCELLED">CANCELLED</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                          Tracking Stage
                        </label>
                        <select
                          value={draft.trackingStage}
                          onChange={(e) =>
                            setOrderDrafts((prev) => ({
                              ...prev,
                              [order.id]: {
                                ...draft,
                                trackingStage: e.target.value as BookTrackingStage,
                              },
                            }))
                          }
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none"
                        >
                          {TRACKING_STAGE_LABELS.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                          Courier Service
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Steadfast / Pathao"
                          value={draft.courierName}
                          onChange={(e) =>
                            setOrderDrafts((prev) => ({
                              ...prev,
                              [order.id]: {
                                ...draft,
                                courierName: e.target.value,
                              },
                            }))
                          }
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-blue-600 uppercase mb-1">
                          Parcel Booking Number
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. SF-9843120"
                          value={draft.parcelBookingNumber}
                          onChange={(e) =>
                            setOrderDrafts((prev) => ({
                              ...prev,
                              [order.id]: {
                                ...draft,
                                parcelBookingNumber: e.target.value,
                              },
                            }))
                          }
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                        />
                      </div>

                      <div className="flex items-end gap-2">
                        <button
                          type="button"
                          disabled={savingOrderId === order.id}
                          onClick={() => handleSaveOrderTracking(order.id)}
                          className="flex-1 py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                        >
                          {savingOrderId === order.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Package className="w-3.5 h-3.5" />
                          )}
                          Save Update
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
