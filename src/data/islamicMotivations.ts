import { useEffect, useState } from 'react';

export interface IslamicMotivationItem {
  topic: string;
  arabic: string;
  banglaText: string;
  banglaMeaning: string;
  source: string;
}

export const MOTIVATION_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const CYCLE_STORAGE_KEY = 'uop_daily_motivation_cycle_v2';
const LEGACY_CYCLE_STORAGE_KEY = 'uop_daily_motivation_cycle';
const MOTIVATION_EVENT = 'uop-daily-motivation-updated';

export const ISLAMIC_MOTIVATIONS: IslamicMotivationItem[] = [
  {
    topic: 'জ্ঞান অর্জনের দোয়া',
    arabic: 'رَبِّ زِدْنِي عِلْمًا',
    banglaText: 'রাব্বি যিদনী ইলমা।',
    banglaMeaning:
      'অর্থ: “হে আমার প্রতিপালক! আমার জ্ঞান বৃদ্ধি করে দিন।” — প্রতিদিন পড়াশোনা ও বিজ্ঞানচর্চা শুরু করার আগে আল্লাহর কাছে প্রজ্ঞা ও কল্যাণকর জ্ঞান প্রার্থনা করুন।',
    source: 'সূরা ত্বহা (২০): ১১৪',
  },
  {
    topic: 'কষ্টের পরেই স্বস্তি',
    arabic: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا',
    banglaText: 'ফা-ইন্না মাআল উসরি ইউসরা, ইন্না মাআল উসরি ইউসরা।',
    banglaMeaning:
      'অর্থ: “নিশ্চয়ই কষ্টের সাথেই রয়েছে স্বস্তি। নিশ্চয়ই কষ্টের সাথেই রয়েছে স্বস্তি।” — কঠিন অধ্যায় বা পরীক্ষার প্রস্তুতিতে কখনোই হাল ছাড়বেন না; পরিশ্রমের পরই সফলতা আসে।',
    source: 'সূরা আল-ইনশিরাহ (৯৪): ৫-৬',
  },
  {
    topic: 'জ্ঞানের পথ ও জান্নাতের পথ',
    arabic: 'مَنْ سَلَكَ طَرِيقًا يَلْتَمِسُ فِيهِ عِلْمًا سَهَّلَ اللَّهُ لَهُ بِهِ طَرِيقًا إِلَى الْجَنَّةِ',
    banglaText: 'মান সালাকা তারীকান ইয়ালতামিসু ফীহি ইলমান সাহহালাল্লাহু লাহু বিহী তারীকান ইলাল জান্নাহ।',
    banglaMeaning:
      'অর্থ: “যে ব্যক্তি জ্ঞান অর্জনের উদ্দেশ্যে কোনো পথে চলে, আল্লাহ তার জন্য জান্নাতের পথ সহজ করে দেন।” — আপনার প্রতিটি ক্লাস ও অধ্যবসায় যেন কল্যাণের পথ হয়ে ওঠে।',
    source: 'সহীহ মুসলিম: ২৬৯৯',
  },
  {
    topic: 'চেষ্টা ও ফলাফল',
    arabic: 'وَأَن لَّيْسَ لِلْإِنسَانِ إِلَّا مَا سَعَىٰ',
    banglaText: 'ওয়া আন লাইসা লিল-ইনসানি ইল্লা মা সাআ।',
    banglaMeaning:
      'অর্থ: “আর মানুষ তাই পায়, যা সে চেষ্টা করে।” — মনোযোগ, নিয়মিত অনুশীলন এবং সততার সাথে করা প্রতিটি প্রচেষ্টার ফল আল্লাহ কখনোই বৃথা যেতে দেন না।',
    source: 'সূরা আন-নাজম (৫৩): ৩৯',
  },
  {
    topic: 'আল্লাহর ওপর ভরসা',
    arabic: 'فَإِذَا عَزَمْتَ فَتَوَكَّلْ عَلَى اللَّهِ ۚ إِنَّ اللَّهَ يُحِبُّ الْمُتَوَكِّلِينَ',
    banglaText: 'ফাইযা আযামতা ফাতাওয়াক্কাল আলাল্লাহ, ইন্নাল্লাহা ইউহিব্বুল মুতাওয়াক্কিলীন।',
    banglaMeaning:
      'অর্থ: “অতঃপর যখন তুমি কোনো সিদ্ধান্তে উপনীত হও, তখন আল্লাহর ওপর ভরসা করো। নিশ্চয়ই আল্লাহ তাওয়াক্কুলকারীদের ভালোবাসেন।” — নিজের সর্বোচ্চ প্রস্তুতি নিয়ে আল্লাহর ওপর ভরসা রাখুন।',
    source: 'সূরা আলে-ইমরান (৩): ১৫৯',
  },
  {
    topic: 'ধৈর্য ও সৎকর্মের প্রতিদান',
    arabic: 'وَاصْبِرْ فَإِنَّ اللَّهَ لَا يُضِيعُ أَجْرَ الْمُحْسِنِينَ',
    banglaText: 'ওয়াসবির ফাইন্নাল্লাহা লা ইউদীউ আজরাল মুহসিনীন।',
    banglaMeaning:
      'অর্থ: “আর ধৈর্য ধারণ করো; নিশ্চয়ই আল্লাহ সৎকর্মশীলদের প্রতিদান নষ্ট করেন না।” — ধৈর্য ও ধারাবাহিক অধ্যয়নই আপনাকে অনন্য উচ্চতায় পৌঁছে দেবে।',
    source: 'সূরা হূদ (১১): ১১৫',
  },
  {
    topic: 'সকল কাজের শুরুতে বিশুদ্ধ নিয়ত',
    arabic: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى',
    banglaText: 'ইন্নামাল আমালু বিন্নিয়্যাতি, ওয়া ইন্নামা লিকুল্লিমরিইন মা নাওয়া।',
    banglaMeaning:
      'অর্থ: “সকল কাজ নিয়তের ওপর নির্ভরশীল, আর প্রত্যেক ব্যক্তি তাই পায় যা সে নিয়ত করে।” — দেশ ও মানবতার কল্যাণে জ্ঞান অর্জনের পবিত্র নিয়ত করুন।',
    source: 'সহীহ বুখারী: ১',
  },
  {
    topic: 'চিন্তাশীল ও জ্ঞানীদের মর্যাদা',
    arabic: 'قُلْ هَلْ يَسْتَوِي الَّذِينَ يَعْلَمُونَ وَالَّذِينَ لَا يَعْلَمُونَ',
    banglaText: 'কুল হাল ইয়াসতাওয়িল্লাযীনা ইয়ালামূনা ওয়াল্লাযীনা লা ইয়ালামূন।',
    banglaMeaning:
      'অর্থ: “বলুন, যারা জানে এবং যারা জানে না তারা কি সমান?” — বিজ্ঞান ও সৃষ্টিজগতের রহস্য অনুধাবন করে আপনার মনন ও প্রজ্ঞাকে সমৃদ্ধ করুন।',
    source: 'সূরা আয-যুমার (৩৯): ৯',
  },
  {
    topic: 'উপকারী জ্ঞান ও কল্যাণকর আমল',
    arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا، وَرِزْقًا طَيِّبًا، وَعَمَلًا مُتَقَبَّلًا',
    banglaText: 'আল্লাহুম্মা ইন্নী আসআলুকা ইলমান নাফিআন, ওয়া রিযকান ত্বায়্যিবান, ওয়া আমালান মুতাকাব্বালা।',
    banglaMeaning:
      'অর্থ: “হে আল্লাহ! আমি আপনার কাছে উপকারী জ্ঞান, পবিত্র রিজিক এবং কবুলযোগ্য আমল প্রার্থনা করছি।” — প্রতিটি দিন শুরু হোক উপকারী জ্ঞানের অন্বেষণে।',
    source: 'সুনানে ইবনে মাজাহ: ৯২৫',
  },
  {
    topic: 'অসত্য ও হতাশা থেকে মুক্তি',
    arabic: 'لَا تَحْزَنْ إِنَّ اللَّهَ مَعَنَا',
    banglaText: 'লা তাহযান ইন্নাল্লাহা মাআনা।',
    banglaMeaning:
      'অর্থ: “চিন্তা করো না, নিশ্চয়ই আল্লাহ আমাদের সাথে আছেন।” — পরীক্ষার চাপ বা কোনো কঠিন অধ্যায় দেখে ভয় পাবেন না; মনোবল দৃঢ় রাখুন।',
    source: 'সূরা আত-তাওবাহ (৯): ৪০',
  },
  {
    topic: 'কাজের পূর্ণতা ও উৎকর্ষতা',
    arabic: 'إِنَّ اللَّهَ يُحِبُّ إِذَا عَمِلَ أَحَدُكُمْ عَمَلًا أَنْ يُتْقِنَهُ',
    banglaText: 'ইন্নাল্লাহা ইউহিব্বু ইযা আমিলা আহাদুকুম আমালান আন ইয়ুতক্বিনাহু।',
    banglaMeaning:
      'অর্থ: “নিশ্চয়ই আল্লাহ ভালোবাসেন যখন তোমাদের কেউ কোনো কাজ করে, তখন সে যেন তা নিখুঁত ও সুন্দরভাবে সম্পন্ন করে।” — প্রতিটি অধ্যায় মন দিয়ে শেষ করুন।',
    source: 'শুআবুল ঈমান (বায়হাকী): ৫৩১২',
  },
  {
    topic: 'জ্ঞানের মাধ্যমে আল্লাহর ভয় ও মর্যাদা',
    arabic: 'يَرْفَعِ اللَّهُ الَّذِينَ آمَنُوا مِنكُمْ وَالَّذِينَ أُوتُوا الْعِلْمَ دَرَجَاتٍ',
    banglaText: 'ইয়ারফাইল্লাহুল্লাযীনা আমানূ মিনকুম ওয়াল্লাযীনা উতুল ইলমা দারাজাত।',
    banglaMeaning:
      'অর্থ: “তোমাদের মধ্যে যারা ঈমান এনেছে এবং যাদেরকে জ্ঞান দান করা হয়েছে, আল্লাহ তাদের মর্যাদা বহু গুণে বাড়িয়ে দেবেন।” — ঈমান ও জ্ঞানের সমন্বয়েই প্রকৃত সাফল্য।',
    source: 'সূরা আল-মুজাদালাহ (৫৮): ১১',
  },
];

export interface DailyMotivationSnapshot {
  item: IslamicMotivationItem;
  index: number;
  dayNumber: number;
  startedAt: number;
  nextRotationAt: number;
}

/**
 * Deterministic 24-hour slot anchored to local calendar days so that every 24 hours
 * (never drifting when a user visits late or clears storage) the motivation advances strictly by +1.
 */
export function getOrAdvanceDailyMotivation(nowMs: number = Date.now()): DailyMotivationSnapshot {
  const localMidnight = new Date(nowMs);
  localMidnight.setHours(0, 0, 0, 0);
  const startedAt = localMidnight.getTime();
  const nextMidnight = new Date(localMidnight);
  nextMidnight.setDate(localMidnight.getDate() + 1);
  const nextRotationAt = nextMidnight.getTime();

  const tzOffsetMs = localMidnight.getTimezoneOffset() * 60 * 1000;
  const dayNumber = Math.round((startedAt - tzOffsetMs) / MOTIVATION_COOLDOWN_MS);
  const total = ISLAMIC_MOTIVATIONS.length;
  const index = ((dayNumber % total) + total) % total;

  try {
    localStorage.removeItem(LEGACY_CYCLE_STORAGE_KEY);
    const prevRaw = localStorage.getItem(CYCLE_STORAGE_KEY);
    const prevParsed = prevRaw ? (JSON.parse(prevRaw) as { dayNumber?: number }) : null;
    if (!prevParsed || prevParsed.dayNumber !== dayNumber) {
      localStorage.setItem(
        CYCLE_STORAGE_KEY,
        JSON.stringify({ dayNumber, index, startedAt, nextRotationAt })
      );
      window.dispatchEvent(new Event(MOTIVATION_EVENT));
    }
  } catch {
    // Ignore private-browsing storage quota issues
  }

  return {
    item: ISLAMIC_MOTIVATIONS[index],
    index,
    dayNumber,
    startedAt,
    nextRotationAt,
  };
}

export function useDailyIslamicMotivation(): DailyMotivationSnapshot & { remainingMs: number } {
  const [snapshot, setSnapshot] = useState<DailyMotivationSnapshot>(() =>
    getOrAdvanceDailyMotivation()
  );
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const sync = () => {
      const now = Date.now();
      setNowTick(now);
      const next = getOrAdvanceDailyMotivation(now);
      setSnapshot((prev) =>
        prev.dayNumber !== next.dayNumber || prev.index !== next.index ? next : prev
      );
    };

    const scheduleExactRotation = () => {
      const latest = getOrAdvanceDailyMotivation(Date.now());
      const delay = Math.max(1000, latest.nextRotationAt - Date.now() + 250);
      return window.setTimeout(() => {
        sync();
      }, Math.min(delay, 2_147_483_647));
    };

    const timeoutId = scheduleExactRotation();
    const intervalId = window.setInterval(sync, 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };

    window.addEventListener(MOTIVATION_EVENT, sync);
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      window.removeEventListener(MOTIVATION_EVENT, sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [snapshot.dayNumber]);

  const remainingMs = Math.max(0, snapshot.nextRotationAt - nowTick);
  return { ...snapshot, remainingMs };
}
