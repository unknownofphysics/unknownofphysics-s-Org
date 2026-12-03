import React from 'react';
import { getCourseDiscountMeta, isFreeCourse } from '../../lib/courseClassification';

interface CoursePriceDisplayProps {
  price: string | number;
  originalPrice?: string | number | null;
  discountPercent?: number | null;
  courseType?: 'FREE' | 'PAID' | string;
  variant?: 'card' | 'banner' | 'detail';
  label?: string;
}

export default function CoursePriceDisplay({
  price,
  originalPrice,
  discountPercent,
  courseType,
  variant = 'card',
  label = 'কোর্স ফি',
}: CoursePriceDisplayProps) {
  const free = isFreeCourse({ price, courseType });
  const discount = getCourseDiscountMeta({
    price,
    originalPrice,
    discountPercent,
    courseType,
  });

  if (variant === 'banner') {
    if (free) {
      return (
        <span className="tabular-nums text-emerald-400 font-extrabold text-xs sm:text-sm">
          Free Course
        </span>
      );
    }

    return (
      <span className="inline-flex items-baseline gap-2 tabular-nums">
        {discount.hasDiscount && discount.originalPrice > 0 && (
          <span className="line-through text-slate-300/80 font-semibold text-xs sm:text-sm">
            ৳{discount.originalPrice}
          </span>
        )}
        <span className="text-white font-black text-sm sm:text-base">
          ৳{discount.currentPrice}
        </span>
        {discount.hasDiscount && discount.discountPercent > 0 && (
          <span className="text-emerald-300 font-extrabold text-[11px] sm:text-xs">
            {discount.discountPercent}% OFF
          </span>
        )}
      </span>
    );
  }

  if (variant === 'detail') {
    if (free) {
      return (
        <div className="inline-flex items-baseline gap-2 tabular-nums">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}:
          </span>
          <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            Free
          </span>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-baseline justify-center gap-2.5 tabular-nums">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {label}:
        </span>
        {discount.hasDiscount && discount.originalPrice > 0 && (
          <span className="text-base font-semibold text-slate-400 dark:text-slate-500 line-through">
            ৳{discount.originalPrice}
          </span>
        )}
        <span className="text-2xl font-black text-rose-600 dark:text-rose-400">
          ৳{discount.currentPrice}
        </span>
        {discount.hasDiscount && discount.discountPercent > 0 && (
          <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
            {discount.discountPercent}% OFF
          </span>
        )}
      </div>
    );
  }

  return (
    <div>
      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
        <span>{label}</span>
        {!free && discount.hasDiscount && discount.discountPercent > 0 && (
          <span className="text-emerald-600 dark:text-emerald-400 font-extrabold tabular-nums">
            &middot; {discount.discountPercent}% OFF
          </span>
        )}
      </p>
      {free ? (
        <p className="text-xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
          Free
        </p>
      ) : (
        <div className="flex items-baseline gap-2 tabular-nums">
          {discount.hasDiscount && discount.originalPrice > 0 && (
            <span className="text-sm font-semibold text-slate-400 dark:text-slate-500 line-through">
              ৳{discount.originalPrice}
            </span>
          )}
          <span className="text-xl font-extrabold text-rose-600 dark:text-rose-400">
            ৳{discount.currentPrice}
          </span>
        </div>
      )}
    </div>
  );
}
