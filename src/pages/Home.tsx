import React from 'react';
import { BookMarked, ClipboardCheck, Sparkles, Timer } from 'lucide-react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import Hero from '../components/home/Hero';
import SuccessPrepBanner from '../components/home/SuccessPrepBanner';
import RecentCoursesSlider from '../components/home/RecentCoursesSlider';
import CourseCategoryFolders from '../components/home/CourseCategoryFolders';
import FeaturedCourses from '../components/home/FeaturedCourses';
import SlidingPhotoShowcase from '../components/home/SlidingPhotoShowcase';
import FeaturedBooksSection from '../components/home/FeaturedBooksSection';
import OfficialCommunitySection from '../components/home/OfficialCommunitySection';

const LEARNING_ARCHITECTURE = [
  {
    num: '01',
    icon: BookMarked,
    title: 'বিষয় ও অধ্যায়ভিত্তিক সুশৃঙ্খল ক্লাসরুম',
    detail:
      'প্রতিটি কোর্সে বিষয় (Subject), অধ্যায় (Chapter) ও ক্লাস নোট PDF আলাদাভাবে সাজানো — যাতে বিভ্রান্তি ছাড়াই ধাপে ধাপে শেখা যায়।',
  },
  {
    num: '02',
    icon: ClipboardCheck,
    title: 'লাইভ ও প্র্যাকটিস পরীক্ষা এবং অটো মেরিট লিস্ট',
    detail:
      'লাইভ পরীক্ষার নির্ধারিত সময় শেষ হওয়ামাত্রই সবার জন্য স্বয়ংক্রিয় মেরিট পজিশন প্রকাশিত হয়, পাশাপাশি রয়েছে আনলিমিটেড প্র্যাকটিস টেস্ট।',
  },
  {
    num: '03',
    icon: Timer,
    title: 'ডেইলি Study Room ও রুটিন টাইমার',
    detail:
      'পড়াশোনা, নামাজ, ঘুম, বিশ্রাম ও খাওয়া-দাওয়াসহ প্রতিদিনের সব কাজের টাইমার চালিয়ে নিজের ফোকাস ও সময় ব্যয়ের হিসাব রাখুন।',
  },
  {
    num: '04',
    icon: Sparkles,
    title: 'ক্লাস নোট PDF ও প্রগ্রেস অ্যানালিটিক্স',
    detail:
      'প্রতিটি ভিডিও লেকচারের সাথে যুক্ত ডাউনলোডযোগ্য লেকচার শিট, প্র্যাকটিস ব্যাখ্যা ও ব্যক্তিগত পারফরম্যান্স রিপোর্ট।',
  },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />
      <main className="flex-1">
        {/* Highlighted Headline Right Below Motivation & Directly Above Recent Courses */}
        <SuccessPrepBanner />

        {/* Immediate Top Recent Announcements Banner & Horizontal Slider */}
        <RecentCoursesSlider />

        {/* Square Bilingual Class Category Folders (Class Six - HSC Science) */}
        <CourseCategoryFolders />

        {/* Bento Feature Showcase ("একজন শিক্ষার্থীর পূর্ণাঙ্গ প্রস্তুতিতে যা যা প্রয়োজন") */}
        <Hero />

        {/* All Courses & FREE/PAID Folder Browser */}
        <FeaturedCourses />

        {/* Fixed Static 4-Step Learning Ecosystem Architecture */}
        <section className="bg-white dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800/80 py-14 sm:py-16 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-rose-600 dark:text-rose-400 mb-1.5">
                  Platform Architecture
                </p>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                  একটি সম্পূর্ণ বিজ্ঞান লার্নিং ইকোসিস্টেম
                </h2>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md">
                ক্লাস, নোট, লাইভ মেরিট এক্সাম, পারফরম্যান্স ট্র্যাকিং ও ডেইলি Study Room — সব এক প্ল্যাটফর্মে।
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {LEARNING_ARCHITECTURE.map((item, idx) => {
                const Icon = item.icon;
                const spanClass =
                  idx === 0 || idx === 3 ? 'md:col-span-7' : 'md:col-span-5';
                return (
                  <div
                    key={item.num}
                    className={`${spanClass} rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-6 sm:p-7 flex flex-col justify-between gap-4 select-text`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold tracking-widest text-rose-600 dark:text-rose-400 tabular-nums">
                          {item.num}.
                        </span>
                        <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-800 dark:text-slate-200">
                          <Icon className="w-5 h-5" />
                        </div>
                      </div>
                      <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                        {item.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Featured Books & E-Book Store Showcase */}
        <FeaturedBooksSection />

        {/* Official Facebook Group, Telegram Group & WhatsApp Channels */}
        <OfficialCommunitySection />

        {/* Continuous Multi-Row Sliding Photo Gallery Directly Above Footer */}
        <SlidingPhotoShowcase />
      </main>
      <Footer />
    </div>
  );
}
