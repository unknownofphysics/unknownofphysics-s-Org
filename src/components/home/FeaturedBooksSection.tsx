import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, BookText, Eye, FileText, Package, ShoppingBag } from 'lucide-react';

interface PublicShopBook {
  id: string;
  title: string;
  subtitle?: string;
  author: string;
  classCategory: string;
  formatMode: 'HARD_COPY' | 'EBOOK' | 'BOTH';
  originalPriceBdt: number;
  priceBdt: number;
  ebookPriceBdt?: number;
  discountPercent: number;
  coverUrl: string;
  previewImages: string[];
  hasEbookPdf: boolean;
  featured: boolean;
}

const CLASS_LABEL: Record<string, string> = {
  CLASS_6: 'Class 6',
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  SSC: 'SSC (9-10)',
  HSC_SCIENCE: 'HSC Science',
  ADMISSION: 'Admission',
};

export default function FeaturedBooksSection() {
  const [books, setBooks] = useState<PublicShopBook[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/shop/books', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { books: [] }))
      .then((data) => {
        if (!active) return;
        const list = Array.isArray(data?.books) ? (data.books as PublicShopBook[]) : [];
        const sorted = [...list].sort((a, b) => Number(b.featured) - Number(a.featured));
        setBooks(sorted.slice(0, 4));
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!loading && books.length === 0) {
    return (
      <section className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200/80 dark:border-slate-800/80 py-14 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-rose-600 dark:text-rose-400 flex items-center gap-2">
              <ShoppingBag className="w-3.5 h-3.5" /> Official Book Shop
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              প্রিন্টেড বই ও ডিজিটাল E-Book স্টোর
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              ক্লাসভিত্তিক লেকচার শিট, প্র্যাকটিস গাইড ও প্রিমিয়াম E-Book — ফ্রি স্যাম্পল পেজ পড়ে দেখে কিনুন এবং হার্ড কপি অর্ডারের লাইভ পার্সেল ট্র্যাকিং দেখুন।
            </p>
          </div>
          <Link
            to="/shop"
            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white font-bold text-sm whitespace-nowrap shrink-0 transition-opacity"
          >
            বুক শপ ভিজিট করুন <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200/80 dark:border-slate-800/80 py-14 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-9">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-rose-600 dark:text-rose-400 flex items-center gap-2 mb-1.5">
              <ShoppingBag className="w-3.5 h-3.5" /> Unknown Of Physics Book Store
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              প্রকাশিত বই ও E-Book কালেকশন
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              প্রতিটি ক্লাসের জন্য আলাদা শেলফ, কেনার আগে ফ্রি স্যাম্পল পেজ রিডার ও কুরিয়ার ট্র্যাকিং।
            </p>
          </div>
          <Link
            to="/shop"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 transition-opacity self-start sm:self-auto"
          >
            সব বই দেখুন (Shop) <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-80 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {books.map((book) => {
              const displayPrice =
                book.formatMode === 'EBOOK' && typeof book.ebookPriceBdt === 'number'
                  ? book.ebookPriceBdt
                  : book.priceBdt;
              return (
                <Link
                  key={book.id}
                  to={`/shop?class=${encodeURIComponent(book.classCategory)}`}
                  className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-blue-500/60 dark:hover:border-blue-500/60 transition-colors flex flex-col"
                >
                  <div className="relative aspect-[3/4] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    {book.coverUrl ? (
                      <img
                        src={book.coverUrl}
                        alt={book.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-5 text-center bg-gradient-to-br from-slate-800 to-slate-950 text-white">
                        <BookOpen className="w-10 h-10 text-blue-400 mb-3" />
                        <p className="text-sm font-black line-clamp-3">{book.title}</p>
                        <p className="text-[11px] text-slate-400 mt-1">{book.author}</p>
                      </div>
                    )}

                    {book.discountPercent > 0 && (
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black tabular-nums">
                        {book.discountPercent}% OFF
                      </span>
                    )}

                    <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-slate-950/80 text-white text-[10px] font-bold">
                      {CLASS_LABEL[book.classCategory] || book.classCategory}
                    </span>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        {(book.formatMode === 'HARD_COPY' || book.formatMode === 'BOTH') && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                            <Package className="w-3 h-3" /> Hard Copy
                          </span>
                        )}
                        {(book.formatMode === 'EBOOK' || book.formatMode === 'BOTH') && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                            <FileText className="w-3 h-3" /> E-Book PDF
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white line-clamp-2 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {book.title}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                        {book.author}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                          ৳{displayPrice}
                        </span>
                        {book.originalPriceBdt > displayPrice && (
                          <span className="text-xs font-bold text-slate-400 line-through tabular-nums">
                            ৳{book.originalPriceBdt}
                          </span>
                        )}
                      </div>
                      {book.previewImages.length > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400">
                          <Eye className="w-3.5 h-3.5" /> ফ্রি স্যাম্পল
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          <BookText className="w-3.5 h-3.5" /> অর্ডার
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
