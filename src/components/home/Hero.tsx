import React from 'react';
import {
  ArrowRight,
  PlayCircle,
  BookOpen,
  Award,
  ClipboardCheck,
  MessageSquare,
  Compass,
  Timer,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';

export default function Hero() {
  const navigate = useNavigate();

  return (
    <section className="relative bg-white dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800/80 overflow-hidden transition-colors">
      {/* Premium Dark-Slate Bento Feature Showcase ("একজন শিক্ষার্থীর পূর্ণাঙ্গ প্রস্তুতিতে যা যা প্রয়োজন") */}
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
        <div className="text-center max-w-3xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
            একজন শিক্ষার্থীর পূর্ণাঙ্গ প্রস্তুতিতে যা যা প্রয়োজন
          </h2>
          <div
            aria-hidden="true"
            className="mt-3 mx-auto h-1 w-44 rounded-full bg-gradient-to-r from-amber-400 via-rose-500 to-pink-500"
          />
          <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-400 font-medium">
            ষষ্ঠ-দশম শ্রেণি ও HSC পর্যায়ের বিজ্ঞানের প্রতিটি অধ্যায় সহজ ভিজ্যুয়ালাইজেশন, লেকচার নোট ও স্ট্রাকচার্ড ক্লাসের মাধ্যমে আয়ত্ত করার পূর্ণাঙ্গ ইকোসিস্টেম।
          </p>
        </div>

        {/* 12-Column Obsidian Bento Grid with Premium Warm/Rose/Sky/Emerald Coloring */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5">
          {/* Card 1: Mentorship & Special Guideline (Wide Spotlight) */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="lg:col-span-6 relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#191119] via-[#0e1017] to-[#08090e] text-white border border-slate-800/90 p-7 sm:p-8 flex flex-col justify-between shadow-lg"
          >
            <div
              aria-hidden="true"
              className="absolute -top-20 -right-20 w-56 h-56 rounded-full bg-rose-500/10 blur-3xl pointer-events-none"
            />
            <div className="relative space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-amber-400">
                <Compass className="w-4 h-4 text-rose-400" />
                <span>মেন্টরিং ও ডিরেকশন</span>
              </div>
              <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-snug">
                স্পেশাল{' '}
                <span className="bg-gradient-to-r from-amber-300 via-rose-400 to-pink-500 bg-clip-text text-transparent">
                  গাইডলাইন
                </span>
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
                নিয়মিত পড়াশোনার সঠিক দিকনির্দেশনা, অধ্যায়ভিত্তিক ট্র্যাকিং এবং ধারাবাহিক প্রস্তুতির মাধ্যমে প্রতিটি শিক্ষার্থীকে তার লক্ষ্যে পৌঁছে দেওয়ার নির্ভরযোগ্য প্ল্যাটফর্ম।
              </p>
            </div>
            <div className="relative mt-6 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-bold text-rose-300">
                থেমে যেও না, ট্র্যাকেই থাকো — Unknown Of Physics
              </p>
              <button
                type="button"
                onClick={() => navigate('/instructor')}
                className="text-xs font-bold text-amber-300 hover:text-amber-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <span>মেন্টর প্যানেল দেখুন</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>

          {/* Card 2: Standard Chapter-Wise Live & Practice Exam */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.05 }}
            onClick={() => navigate('/courses')}
            className="lg:col-span-3 cursor-pointer rounded-2xl bg-gradient-to-b from-[#131620] to-[#0a0c11] text-white border border-slate-800/90 hover:border-amber-500/50 p-7 flex flex-col items-center justify-center text-center shadow-lg transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-amber-400 mb-4 group-hover:scale-105 transition-transform">
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-extrabold tracking-tight leading-snug mb-2">
              স্ট্যান্ডার্ড{' '}
              <span className="bg-gradient-to-r from-amber-300 to-rose-400 bg-clip-text text-transparent">
                প্রশ্নে অধ্যায়ভিত্তিক পরীক্ষা
              </span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              বোর্ড ও ভর্তি পরীক্ষার অনুরূপ পদ্ধতিতে ২০০+ MCQ লাইভ ও প্র্যাকটিস এক্সাম সিস্টেম।
            </p>
          </motion.div>

          {/* Card 3: Structured Compact Classes */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            onClick={() => navigate('/courses')}
            className="lg:col-span-3 cursor-pointer rounded-2xl bg-gradient-to-b from-[#131620] to-[#0a0c11] text-white border border-slate-800/90 hover:border-sky-500/50 p-7 flex flex-col items-center justify-center text-center shadow-lg transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-sky-400 mb-4 group-hover:scale-105 transition-transform">
              <BookOpen className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-extrabold tracking-tight leading-snug mb-2">
              গোছানো{' '}
              <span className="text-sky-400">কম্প্যাক্ট ক্লাস</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              বিষয় ও অধ্যায় অনুসারে সাজানো HD ক্লাস, লেকচার নোট ও PDF ম্যাটেরিয়াল।
            </p>
          </motion.div>

          {/* Card 4: Recorded Classes */}
          <div
            onClick={() => navigate('/courses')}
            className="lg:col-span-4 cursor-pointer rounded-2xl bg-gradient-to-r from-[#12151f] to-[#090b10] text-white border border-slate-800/90 hover:border-sky-500/50 p-6 flex items-center gap-4 shadow-md transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-sky-400 shrink-0 group-hover:scale-105 transition-transform">
              <PlayCircle className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-300">লাইভ ক্লাস মিস? নো ইস্যু!</p>
              <h3 className="text-base sm:text-lg font-extrabold text-sky-400 mt-0.5">
                HD রেকর্ডেড ক্লাস
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                ১০৮০p / ৭২০p / ৪৮০p কোয়ালিটিতে যেকোনো সময় দেখার সুবিধা।
              </p>
            </div>
          </div>

          {/* Card 5: Doubt Solving & Class Notes */}
          <div
            onClick={() => navigate('/study-room')}
            className="lg:col-span-4 cursor-pointer rounded-2xl bg-gradient-to-r from-[#12151f] to-[#090b10] text-white border border-slate-800/90 hover:border-rose-500/50 p-6 flex items-center gap-4 shadow-md transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-amber-400 shrink-0 group-hover:scale-105 transition-transform">
              <MessageSquare className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-300">ডাউট সলভিং ও লেকচার নোট</p>
              <h3 className="text-base sm:text-lg font-extrabold text-rose-400 mt-0.5">
                গাইডেড কনসেপ্ট সমাধান
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                ক্লাস নোট PDF, সূত্রের বিশ্লেষণ ও স্টুডেন্ট কমিউনিটি সাপোর্ট।
              </p>
            </div>
          </div>

          {/* Card 6: Auto Merit List & Daily Study Room */}
          <div
            onClick={() => navigate('/study-room')}
            className="lg:col-span-4 cursor-pointer rounded-2xl bg-gradient-to-r from-[#12151f] to-[#090b10] text-white border border-slate-800/90 hover:border-emerald-500/50 p-6 flex items-center gap-4 shadow-md transition-colors group"
          >
            <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-emerald-400 shrink-0 group-hover:scale-105 transition-transform">
              <Timer className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-300">ডেইলি Study Room ও মেরিট</p>
              <h3 className="text-base sm:text-lg font-extrabold text-emerald-400 mt-0.5">
                অটো মেরিট ও ফোকাস টাইমার
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                রুটিন অনুযায়ী পড়াশোনা ট্র্যাকিং এবং লাইভ মেরিট পজিশন।
              </p>
            </div>
          </div>
        </div>

        {/* Compact Action CTA Bar */}
        <div className="mt-10 flex flex-col sm:flex-row items-center justify-between gap-4 p-5 sm:p-6 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 text-center sm:text-left">
            <div className="hidden sm:flex w-11 h-11 rounded-xl bg-rose-600/10 text-rose-600 dark:text-rose-400 items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                Unknown Of Physics — Education For The Next Generation
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                bKash, Nagad, ATM ও Bank পেমেন্ট সম্পন্ন হওয়ামাত্রই অটো ক্লাস আনলক এবং প্রাইভেট গ্রুপ অ্যাক্সেস।
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/courses')}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <span>সব কোর্স দেখুন</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/study-room')}
              className="px-5 py-2.5 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs sm:text-sm hover:border-rose-400 transition-colors whitespace-nowrap"
            >
              Study Room খুলুন
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
