import React, { useState, useEffect } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { motion } from 'framer-motion';
import { Mail, Loader2, GraduationCap, Building2, PlayCircle, Clock, X } from 'lucide-react';
import { loadMentorsSynced } from '../lib/catalogSync';
import MentorApplyModal from '../components/instructor/MentorApplyModal';
import CourseVideoPlayer from '../components/player/CourseVideoPlayer';

interface MentorDemoClass {
  id: string;
  title: string;
  subject: string;
  videoUrl: string;
  videoSource?: 'url' | 'upload';
  duration?: string;
  description?: string;
}

interface Mentor {
  id: string;
  name: string;
  role: string;
  bio: string;
  imageUrl?: string;
  specialties: string[];
  affiliation?: string;
  classes?: MentorDemoClass[];
}

export default function InstructorPage() {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [loading, setLoading] = useState(true);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [isApplyOpen, setIsApplyOpen] = useState(false);
  const [previewClass, setPreviewClass] = useState<{ mentorName: string; cls: MentorDemoClass } | null>(null);

  useEffect(() => {
    let active = true;
    loadMentorsSynced().then((list) => {
      if (!active) return;
      setMentors(list);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />

      <main className="flex-1">
        <section className="bg-slate-900 dark:bg-slate-950 text-white py-16 sm:py-20 px-4 sm:px-6 text-center border-b border-slate-800">
          <div className="max-w-3xl mx-auto">
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-400 mb-3">
              Academic Leadership
            </p>
            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-2xl sm:text-4xl font-extrabold tracking-tight"
            >
              Our Mentors &amp; Instructors
            </motion.h1>
            <p className="text-slate-300 mt-3 text-sm sm:text-base max-w-2xl mx-auto">
              Guided by experienced educators who simplify complex science concepts and prepare students for board and admission excellence.
            </p>
          </div>
        </section>

        <section className="py-14 sm:py-20 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto">
          {loading ? (
            <div className="flex flex-col items-center py-20">
              <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
            </div>
          ) : mentors.length === 0 ? (
            <div className="text-center py-24 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
              <GraduationCap className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">Instructors Coming Soon</h3>
            </div>
          ) : (
            <div className="space-y-10">
              {mentors.map((mentor, index) => {
                const fallbackAvatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                  mentor.name
                )}`;
                const avatarSrc =
                  mentor.imageUrl && !brokenImages[mentor.id]
                    ? mentor.imageUrl
                    : fallbackAvatar;

                return (
                  <article
                    key={mentor.id}
                    className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-10 flex flex-col ${
                      index % 2 === 0 ? 'md:flex-row' : 'md:flex-row-reverse'
                    } items-center gap-8 sm:gap-12`}
                  >
                    <div className="w-48 h-48 sm:w-64 sm:h-64 shrink-0 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                      <img
                        src={avatarSrc}
                        alt={mentor.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [mentor.id]: true }))
                        }
                        className="w-full h-full object-cover object-top"
                      />
                    </div>

                    <div className="flex-1 text-center md:text-left">
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400 mb-2">
                        {mentor.role}
                      </p>

                      <h2 className="text-xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight mb-3">
                        {mentor.name}
                      </h2>

                      <p className="text-slate-600 dark:text-slate-300 text-sm sm:text-base leading-relaxed mb-5 max-w-2xl">
                        {mentor.bio}
                      </p>

                      {mentor.affiliation &&
                        mentor.affiliation.trim() &&
                        mentor.affiliation.trim() !== 'Unknown Of Physics Faculty' && (
                          <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                            <span className="inline-flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                              <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              {mentor.affiliation}
                            </span>
                          </div>
                        )}

                      {Array.isArray(mentor.classes) && mentor.classes.length > 0 && (
                        <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 text-left">
                          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                            Demo Classes ({mentor.classes.length})
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {mentor.classes.map((cls) => (
                              <button
                                key={cls.id}
                                type="button"
                                onClick={() => setPreviewClass({ mentorName: mentor.name, cls })}
                                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 transition-colors text-left group"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <PlayCircle className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 group-hover:scale-110 transition-transform" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                      {cls.title}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      {cls.subject}
                                    </p>
                                  </div>
                                </div>
                                {cls.duration && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                                    <Clock className="w-3 h-3" /> {cls.duration}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 py-16 px-4 sm:px-6 border-t border-slate-200 dark:border-slate-800 text-center">
          <div className="max-w-2xl mx-auto">
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 mb-3">
              Interested in Teaching Science &amp; Academic Subjects?
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm mb-7">
              Reach out to collaborate with Unknown Of Physics and inspire science students across Bangladesh.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsApplyOpen(true)}
                className="bg-blue-600 text-white px-6 py-3 rounded-xl font-semibold text-sm hover:bg-blue-700 transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Mail className="w-4 h-4" /> Apply as Mentor
              </button>
            </div>
          </div>
        </section>
      </main>

      {isApplyOpen && (
        <MentorApplyModal onClose={() => setIsApplyOpen(false)} />
      )}

      {previewClass && (
        <div
          className="fixed inset-0 z-[190] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={() => setPreviewClass(null)}
            className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
          />
          <div className="relative w-full max-w-4xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  {previewClass.mentorName} · {previewClass.cls.subject}
                </p>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                  {previewClass.cls.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewClass(null)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close class player"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-6 bg-slate-950">
              <CourseVideoPlayer
                lesson={{
                  id: previewClass.cls.id,
                  title: previewClass.cls.title,
                  videoUrl: previewClass.cls.videoUrl,
                  video_source: previewClass.cls.videoSource,
                  duration: previewClass.cls.duration || '15:00',
                  notes: previewClass.cls.description,
                  order_index: 1,
                }}
              />
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
