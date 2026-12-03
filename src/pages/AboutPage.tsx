import React, { useState, useEffect } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { motion } from 'motion/react';
import { Target, Users, Sparkles, Rocket, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_SITE_SETTINGS, loadSettingsSynced } from '../lib/catalogSync';

export default function AboutPage() {
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    loadSettingsSynced().then((settings) => {
      if (active) setSiteSettings(settings);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />

      <main className="flex-1">
        {/* Intro Header */}
        <section className="py-16 sm:py-24 px-4 sm:px-6 text-center max-w-4xl mx-auto">
          <div className="w-14 h-14 bg-slate-900 dark:bg-blue-600 rounded-2xl mx-auto mb-6 flex items-center justify-center text-white">
            <Rocket className="w-7 h-7" />
          </div>
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-3xl sm:text-5xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight mb-5 leading-tight"
          >
            Decoding the <span className="text-blue-600 dark:text-blue-400">Universe</span>
          </motion.h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 font-medium leading-relaxed max-w-2xl mx-auto">
            Unknown Of Physics is more than an educational website — it is a structured learning studio built to help students understand core scientific concepts, think analytically, and perform confidently in exams.
          </p>
        </section>

        {/* Leadership Cards */}
        <section className="py-10 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto space-y-8 pb-20">
          {/* Founder Card */}
          <div className="bg-slate-900 text-white rounded-2xl p-8 sm:p-12 flex flex-col lg:flex-row items-center gap-10 border border-slate-800">
            <div className="w-56 h-56 sm:w-64 sm:h-64 rounded-2xl overflow-hidden border border-white/15 bg-slate-800 shrink-0">
              <img
                src={siteSettings.ownerImage}
                alt={siteSettings.ownerName}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                    siteSettings.ownerName
                  )}`;
                }}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex-1 text-center lg:text-left">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-400 mb-2">
                {siteSettings.ownerTitle} &amp; Visionary
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-3">
                {siteSettings.ownerName}
              </h2>
              <p className="text-slate-300 text-sm sm:text-base leading-relaxed max-w-2xl">
                “আমাদের মূল লক্ষ্য কেবল পরীক্ষায় ভালো ফল করা নয়, বরং বিজ্ঞানের জটিল বিষয়গুলোকে সহজ এবং আনন্দদায়কভাবে উপস্থাপন করা যাতে প্রতিটি শিক্ষার্থী মহাবিশ্বের রহস্যকে আপন করে নিতে পারে।”
              </p>
            </div>
          </div>

          {/* Developer Card */}
          <div className="bg-slate-50 dark:bg-slate-900 rounded-2xl p-8 sm:p-12 flex flex-col lg:flex-row-reverse items-center gap-10 border border-slate-200 dark:border-slate-800">
            <div className="w-56 h-56 sm:w-64 sm:h-64 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shrink-0">
              <img
                src={siteSettings.developerImage}
                alt={siteSettings.developerName}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                    siteSettings.developerName
                  )}`;
                }}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex-1 text-center lg:text-left">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400 mb-2">
                {siteSettings.developerTitle || 'Strategic Developer'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight mb-3">
                {siteSettings.developerName}
              </h2>
              <p className="text-slate-600 dark:text-slate-300 text-sm sm:text-base leading-relaxed max-w-2xl">
                “অত্যাধুনিক প্রযুক্তি এবং শিক্ষার সমন্বয়ে আমরা এমন একটি ডিজিটাল প্ল্যাটফর্ম তৈরি করেছি যা শিক্ষার্থীদের শেখার অভিজ্ঞতাকে আরও দ্রুত, নিরবচ্ছিন্ন ও কার্যকর করে তোলে।”
              </p>
            </div>
          </div>
        </section>

        {/* Mission Pillars */}
        <section className="bg-slate-50 dark:bg-slate-900/60 border-y border-slate-200 dark:border-slate-800 py-16 px-4 sm:px-6">
          <div className="max-w-5xl mx-auto text-center">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 mb-4">
              Our Mission
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-base max-w-2xl mx-auto mb-10 leading-relaxed">
              We believe science education in Bangladesh should be structured, interactive, and accessible anywhere.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[
                {
                  icon: Target,
                  title: 'Concept-First Approach',
                  text: 'Build deep intuition before memorizing formulas.',
                },
                {
                  icon: Users,
                  title: 'Mentorship Community',
                  text: 'Direct guidance from dedicated science instructors.',
                },
                {
                  icon: Sparkles,
                  title: 'Visual Video Lessons',
                  text: 'High-clarity lectures with structured notes and chapters.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 text-left"
                >
                  <div className="w-10 h-10 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-xl flex items-center justify-center mb-4">
                    <item.icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base mb-1">{item.title}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="py-16 px-4 sm:px-6 text-center">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 mb-3">
            Ready to Start Learning?
          </h2>
          <p className="text-slate-600 dark:text-slate-400 mb-8 max-w-lg mx-auto">
            Browse our science courses and begin your guided classroom experience today.
          </p>
          <button
            onClick={() => navigate('/courses')}
            className="inline-flex items-center gap-2 bg-slate-900 dark:bg-blue-600 text-white px-7 py-3.5 rounded-xl font-semibold text-sm hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors"
          >
            <span>Get Started Now</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </section>
      </main>

      <Footer />
    </div>
  );
}
