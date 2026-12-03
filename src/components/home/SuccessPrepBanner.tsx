import React from 'react';

export default function SuccessPrepBanner() {
  return (
    <section
      aria-label="Education For The Next Generation"
      className="bg-white dark:bg-slate-950 pt-6 pb-2 sm:pt-8 sm:pb-3 px-4 sm:px-6 lg:px-8 transition-colors"
    >
      <div className="max-w-4xl mx-auto text-center">
        <h2 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-slate-950 dark:text-white leading-snug uppercase text-balance">
          <span className="block">EDUCATION FOR THE</span>
          <span className="mt-2 inline-flex items-center justify-center">
            <span className="inline-block px-5 py-1.5 rounded-2xl bg-gradient-to-r from-red-600 to-rose-600 border-2 border-red-600 text-white shadow-md shadow-red-600/20 tracking-wide">
              NEXT GENERATION
            </span>
          </span>
        </h2>
      </div>
    </section>
  );
}
