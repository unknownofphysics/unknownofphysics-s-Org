export type CourseFolderType = 'FREE' | 'PAID';

export type CourseCategoryId =
  | 'CLASS_6'
  | 'CLASS_7'
  | 'CLASS_8'
  | 'SSC'
  | 'HSC_SCIENCE';

export interface CourseCategoryDefinition {
  id: CourseCategoryId;
  enLabel: string;
  bnLabel: string;
  shortLabel: string;
  accentGradient: string;
  textColor: string;
  aliases: string[];
}

export const COURSE_CATEGORIES: CourseCategoryDefinition[] = [
  {
    id: 'CLASS_6',
    enLabel: 'Class: Six',
    bnLabel: 'শ্রেনিঃ ষষ্ঠ',
    shortLabel: 'Six',
    accentGradient: 'from-sky-500 to-cyan-600',
    textColor: 'text-sky-600 dark:text-sky-400',
    aliases: [
      'CLASS_6',
      'CLASS 6',
      'CLASS SIX',
      'CLASS: SIX',
      'SIX',
      '6',
      'ষষ্ঠ',
      'শ্রেনিঃ ষষ্ঠ',
      'শ্রেণিঃ ষষ্ঠ',
    ],
  },
  {
    id: 'CLASS_7',
    enLabel: 'Class: Seven',
    bnLabel: 'শ্রেনিঃ সপ্তম',
    shortLabel: 'Seven',
    accentGradient: 'from-emerald-500 to-teal-600',
    textColor: 'text-emerald-600 dark:text-emerald-400',
    aliases: [
      'CLASS_7',
      'CLASS 7',
      'CLASS SEVEN',
      'CLASS: SEVEN',
      'SEVEN',
      '7',
      'সপ্তম',
      'শ্রেনিঃ সপ্তম',
      'শ্রেণিঃ সপ্তম',
    ],
  },
  {
    id: 'CLASS_8',
    enLabel: 'Class: Eight',
    bnLabel: 'শ্রেনিঃ অষ্টম',
    shortLabel: 'Eight',
    accentGradient: 'from-amber-500 to-orange-600',
    textColor: 'text-amber-600 dark:text-amber-400',
    aliases: [
      'CLASS_8',
      'CLASS 8',
      'CLASS EIGHT',
      'CLASS: EIGHT',
      'EIGHT',
      '8',
      'অষ্টম',
      'শ্রেনিঃ অষ্টম',
      'শ্রেণিঃ অষ্টম',
    ],
  },
  {
    id: 'SSC',
    enLabel: 'Class: SSC',
    bnLabel: 'শ্রেনিঃ এসএসসি',
    shortLabel: 'SSC',
    accentGradient: 'from-indigo-500 to-blue-600',
    textColor: 'text-indigo-600 dark:text-indigo-400',
    aliases: [
      'SSC',
      'CLASS SSC',
      'CLASS: SSC',
      'CLASS_SSC',
      'CLASS 9',
      'CLASS 10',
      'CLASS NINE',
      'CLASS TEN',
      'এসএসসি',
      'শ্রেনিঃ এসএসসি',
      'শ্রেণিঃ এসএসসি',
    ],
  },
  {
    id: 'HSC_SCIENCE',
    enLabel: 'Class: HSC (Science)',
    bnLabel: 'শ্রেনিঃ এইচএসসি (বিজ্ঞান)',
    shortLabel: 'HSC (Science)',
    accentGradient: 'from-rose-500 to-pink-600',
    textColor: 'text-rose-600 dark:text-rose-400',
    aliases: [
      'HSC_SCIENCE',
      'HSC (SCIENCE)',
      'HSC SCIENCE',
      'HSC',
      'CLASS: HSC (SCIENCE)',
      'CLASS HSC',
      'SCIENCE',
      'এইচএসসি',
      'শ্রেনিঃ এইচএসসি (বিজ্ঞান)',
      'শ্রেণিঃ এইচএসসি (বিজ্ঞান)',
    ],
  },
];

export function resolveCourseCategoryId(rawCategory: unknown): CourseCategoryId | null {
  const normalized = String(rawCategory || '').trim().toUpperCase();
  if (!normalized) return null;
  for (const cat of COURSE_CATEGORIES) {
    if (cat.aliases.some((alias) => alias.toUpperCase() === normalized)) {
      return cat.id;
    }
  }
  return null;
}

export function getCourseCategoryMeta(rawCategory: unknown): CourseCategoryDefinition | null {
  const id = resolveCourseCategoryId(rawCategory);
  if (!id) return null;
  return COURSE_CATEGORIES.find((c) => c.id === id) || null;
}

export function formatCourseCategoryBadge(rawCategory: unknown): string {
  const meta = getCourseCategoryMeta(rawCategory);
  if (meta) {
    return `${meta.enLabel} · ${meta.bnLabel}`;
  }
  const fallback = String(rawCategory || '').trim();
  return fallback || 'Class: HSC (Science)';
}

export function parseCoursePriceValue(rawPrice: unknown): number {
  const str = String(rawPrice ?? '').trim();
  if (!str) return 0;

  const normalized = str.replace(/[০-৯]/g, (d) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(d))
  );
  const lower = normalized.toLowerCase();
  if (lower === 'free' || lower === 'ফ্রি') return 0;

  const numeric = parseInt(normalized.replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function getCourseFolderType(course: {
  price?: unknown;
  courseType?: string;
}): CourseFolderType {
  const priceVal = parseCoursePriceValue(course.price);
  if (priceVal <= 0) return 'FREE';
  if (course.courseType === 'FREE') return 'FREE';
  return 'PAID';
}

export function isFreeCourse(course: { price?: unknown; courseType?: string }): boolean {
  return getCourseFolderType(course) === 'FREE';
}

export interface CourseDiscountMeta {
  currentPrice: number;
  originalPrice: number;
  discountPercent: number;
  hasDiscount: boolean;
}

export function getCourseDiscountMeta(course: {
  price?: unknown;
  originalPrice?: unknown;
  discountPercent?: unknown;
  courseType?: string;
}): CourseDiscountMeta {
  const currentPrice = parseCoursePriceValue(course.price);
  const origRaw = parseCoursePriceValue(course.originalPrice);
  const explicitPct = Number(course.discountPercent);
  const hasValidOriginal = !isFreeCourse(course) && origRaw > currentPrice && currentPrice > 0;
  const computedPct = hasValidOriginal
    ? Math.round(((origRaw - currentPrice) / origRaw) * 100)
    : Number.isFinite(explicitPct) && explicitPct > 0
    ? Math.round(explicitPct)
    : 0;

  return {
    currentPrice,
    originalPrice: hasValidOriginal ? origRaw : 0,
    discountPercent: computedPct,
    hasDiscount: hasValidOriginal || (!isFreeCourse(course) && computedPct > 0 && origRaw > 0),
  };
}
