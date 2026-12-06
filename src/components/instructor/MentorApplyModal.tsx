import React, { useState } from 'react';
import {
  X,
  Send,
  Loader2,
  CheckCircle2,
  GraduationCap,
  Upload,
  Copy,
  Check,
  Plus,
  Trash2,
  Video,
  Link2,
} from 'lucide-react';

interface MentorApplyModalProps {
  onClose: () => void;
}

interface MentorClassDraft {
  id: string;
  title: string;
  subject: string;
  duration: string;
  videoSource: 'url' | 'upload';
  videoUrl: string;
  description: string;
  uploading?: boolean;
  uploadProgress?: number;
  uploadedFileName?: string;
  uploadError?: string | null;
}

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024;

function createEmptyClass(): MentorClassDraft {
  return {
    id: `mcls_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    subject: '',
    duration: '',
    videoSource: 'url',
    videoUrl: '',
    description: '',
    uploading: false,
    uploadProgress: 0,
    uploadedFileName: '',
    uploadError: null,
  };
}

function uploadVideoChunk(
  uploadId: string,
  chunk: Blob,
  onChunkProgress: (loaded: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      `/api/courses/upload-video/chunk?uploadId=${encodeURIComponent(uploadId)}`,
      true
    );
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onChunkProgress(ev.loaded);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onChunkProgress(chunk.size);
        resolve();
      } else {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      }
    };

    xhr.onerror = () => reject(new Error('নেটওয়ার্ক সমস্যার কারণে ভিডিও আপলোড ব্যর্থ হয়েছে।'));
    xhr.send(chunk);
  });
}

export default function MentorApplyModal({ onClose }: MentorApplyModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('');
  const [affiliation, setAffiliation] = useState('');
  const [specialties, setSpecialties] = useState('');
  const [experience, setExperience] = useState('');
  const [bio, setBio] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [classes, setClasses] = useState<MentorClassDraft[]>([createEmptyClass()]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedApp, setSubmittedApp] = useState<{
    id: string;
    name: string;
    email: string;
    classCount: number;
  } | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const anyClassUploading = classes.some((c) => c.uploading);

  const updateClassRow = (id: string, patch: Partial<MentorClassDraft>) => {
    setClasses((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleAddClass = () => {
    setClasses((prev) => [...prev, createEmptyClass()]);
  };

  const handleRemoveClass = (id: string) => {
    const target = classes.find((c) => c.id === id);
    if (target?.videoSource === 'upload' && target.videoUrl.startsWith('/api/courses/videos/')) {
      const fn = target.videoUrl.slice('/api/courses/videos/'.length).split('?')[0];
      if (fn) {
        fetch(`/api/courses/videos/${encodeURIComponent(fn)}`, { method: 'DELETE' }).catch(
          () => undefined
        );
      }
    }
    setClasses((prev) => prev.filter((c) => c.id !== id));
  };

  const handleClassVideoUpload = async (
    classId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    updateClassRow(classId, {
      uploading: true,
      uploadProgress: 0,
      uploadError: null,
      uploadedFileName: file.name,
    });

    try {
      const initRes = await fetch('/api/courses/upload-video/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type || 'video/mp4',
          totalSize: file.size,
        }),
      });
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.uploadId) {
        throw new Error(initData?.error || 'ভিডিও আপলোড শুরু করা যায়নি।');
      }

      const uploadId = String(initData.uploadId);
      let uploadedOffset = 0;

      while (uploadedOffset < file.size) {
        const nextEnd = Math.min(uploadedOffset + CHUNK_SIZE_BYTES, file.size);
        const chunk = file.slice(uploadedOffset, nextEnd);
        const baseOffset = uploadedOffset;

        await uploadVideoChunk(uploadId, chunk, (loadedInChunk) => {
          const totalLoaded = Math.min(file.size, baseOffset + loadedInChunk);
          const pct = Math.min(99, Math.round((totalLoaded / file.size) * 100));
          updateClassRow(classId, { uploadProgress: pct });
        });

        uploadedOffset = nextEnd;
      }

      const completeRes = await fetch('/api/courses/upload-video/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      });
      const completeData = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok || !completeData.videoUrl) {
        throw new Error(completeData?.error || 'ভিডিও ফাইল সংরক্ষণ করা যায়নি।');
      }

      updateClassRow(classId, {
        uploading: false,
        uploadProgress: 100,
        videoSource: 'upload',
        videoUrl: completeData.videoUrl,
        uploadedFileName: file.name,
        uploadError: null,
      });
    } catch (err: any) {
      updateClassRow(classId, {
        uploading: false,
        uploadProgress: 0,
        uploadError: err?.message || 'ভিডিও আপলোড ব্যর্থ হয়েছে।',
      });
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      setError('ছবির সাইজ ১.৫ MB-এর কম হতে হবে।');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageUrl(reader.result);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCopySupportEmail = async () => {
    try {
      await navigator.clipboard.writeText('contact@unknownofphysics.com');
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // ignore clipboard denial in sandboxed browsers
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (anyClassUploading) {
      setError('ভিডিও আপলোড শেষ হওয়া পর্যন্ত অনুগ্রহ করে অপেক্ষা করুন।');
      return;
    }

    setError(null);
    setSubmitting(true);

    const preparedClasses = classes
      .filter((c) => c.title.trim() || c.videoUrl.trim() || c.subject.trim() || c.description.trim())
      .map((c) => ({
        id: c.id,
        title: c.title.trim(),
        subject: c.subject.trim(),
        duration: c.duration.trim(),
        videoSource: c.videoSource,
        videoUrl: c.videoUrl.trim(),
        description: c.description.trim(),
      }));

    try {
      const res = await fetch('/api/mentors/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          role: role.trim() || 'Science Mentor',
          affiliation: affiliation.trim() || 'Academic Instructor',
          specialties,
          experience: experience.trim(),
          bio: bio.trim(),
          imageUrl: imageUrl.trim() || undefined,
          classes: preparedClasses,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'আবেদন জমা দিতে ব্যর্থ হয়েছে। অনুগ্রহ করে সব তথ্য যাচাই করুন।');
        setSubmitting(false);
        return;
      }

      setSubmittedApp({
        id: data.application?.id || `mapp_${Date.now()}`,
        name: data.application?.name || name.trim(),
        email: data.application?.email || email.trim(),
        classCount: Array.isArray(data.application?.classes)
          ? data.application.classes.length
          : preparedClasses.length,
      });
    } catch {
      setError('সার্ভারের সাথে সংযোগ করা যায়নি। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mentor-apply-title"
    >
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm"
      />
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="mentor-apply-title"
                className="text-lg font-extrabold text-slate-900 dark:text-slate-50"
              >
                Apply as Mentor
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                আপনার তথ্য ও একাধিক ডেমো ক্লাস যুক্ত করে মেন্টর হিসেবে আবেদন করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {submittedApp ? (
            <div className="py-8 text-center space-y-5">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div className="space-y-2">
                <h4 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                  আবেদন সফলভাবে জমা হয়েছে!
                </h4>
                <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                  ধন্যবাদ <span className="font-bold">{submittedApp.name}</span>। আপনার মেন্টর আবেদন
                  {submittedApp.classCount > 0
                    ? ` (এবং ${submittedApp.classCount}টি ডেমো ক্লাস)`
                    : ''}{' '}
                  অ্যাডমিন প্যানেলে পাঠানো হয়েছে। অনুমোদিত হলে আপনার প্রোফাইল ও ক্লাসসমূহ লাইভ তালিকায় যুক্ত হবে।
                </p>
              </div>
              <div className="inline-block bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-xs font-mono text-slate-700 dark:text-slate-300">
                Application ID: <span className="font-bold">{submittedApp.id}</span>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold text-sm transition-colors"
                >
                  ঠিক আছে (Done)
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-semibold">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    পূর্ণ নাম (Full Name) *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="যেমন: মো. তানভীর আহমেদ"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    ইমেইল (Email Address) *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    মোবাইল নম্বর (Phone) *
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    পদবি / বিষয় (Role / Track)
                  </label>
                  <input
                    type="text"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="যেমন: Senior Science Instructor"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    বিশ্ববিদ্যালয় / প্রতিষ্ঠান (Institution)
                  </label>
                  <input
                    type="text"
                    value={affiliation}
                    onChange={(e) => setAffiliation(e.target.value)}
                    placeholder="যেমন: BUET / Dhaka University"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    অভিজ্ঞতা (Experience)
                  </label>
                  <input
                    type="text"
                    value={experience}
                    onChange={(e) => setExperience(e.target.value)}
                    placeholder="যেমন: ৩+ বছর অনলাইন ও অফলাইন ক্লাস"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  কোন কোন বিষয়ে পড়াতে আগ্রহী (Specialties — কমা দিয়ে লিখুন)
                </label>
                <input
                  type="text"
                  value={specialties}
                  onChange={(e) => setSpecialties(e.target.value)}
                  placeholder="যেমন: SSC Science, HSC Chemistry, Biology, Math"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  সংক্ষিপ্ত বায়ো ও পড়ানোর ধরন (Bio &amp; Teaching Overview) *
                </label>
                <textarea
                  required
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="আপনার একাডেমিক ব্যাকগ্রাউন্ড, আগে কোথায় পড়িয়েছেন এবং কিভাবে শিক্ষার্থীদের জটিল বিষয় সহজভাবে বোঝান তা লিখুন..."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  প্রোফাইল ছবি (ঐচ্ছিক - Photo Upload বা URL)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={imageUrl.startsWith('data:') ? '' : imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://... (অথবা ডানপাশ থেকে ছবি আপলোড করুন)"
                    className="flex-1 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0">
                    <Upload className="w-4 h-4" />
                    {imageUrl ? 'Photo Added ✓' : 'Upload Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Multiple Classes Section */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <Video className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      আপনার ডেমো ক্লাসসমূহ যোগ করুন (Add Multiple Classes)
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      আপনার পড়ানো এক বা একাধিক ক্লাসের ভিডিও লিংক (YouTube/Drive/MP4) অথবা সরাসরি ভিডিও ফাইল আপলোড করুন।
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddClass}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> আরও ক্লাস যোগ করুন
                  </button>
                </div>

                {classes.length === 0 ? (
                  <div className="p-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                    কোনো ক্লাস যোগ করা হয়নি। ক্লাস যোগ করতে উপরের &ldquo;আরও ক্লাস যোগ করুন&rdquo; বাটনে ক্লিক করুন।
                  </div>
                ) : (
                  <div className="space-y-3">
                    {classes.map((cls, idx) => (
                      <div
                        key={cls.id}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                            Class #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveClass(cls.id)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-red-500 hover:text-red-600 px-2 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="sm:col-span-2">
                            <input
                              type="text"
                              value={cls.title}
                              onChange={(e) =>
                                updateClassRow(cls.id, { title: e.target.value })
                              }
                              placeholder="ক্লাসের শিরোনাম (যেমন: ভেক্টর ও গতিবিদ্যা — লেকচার ০১)"
                              className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                            />
                          </div>
                          <div>
                            <input
                              type="text"
                              value={cls.subject}
                              onChange={(e) =>
                                updateClassRow(cls.id, { subject: e.target.value })
                              }
                              placeholder="বিষয় (যেমন: HSC Science / Biology)"
                              className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateClassRow(cls.id, { videoSource: 'url' })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                              cls.videoSource === 'url'
                                ? 'bg-slate-900 dark:bg-blue-600 text-white border-transparent'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <Link2 className="w-3 h-3" /> Video Link (YouTube / Drive / MP4)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateClassRow(cls.id, { videoSource: 'upload' })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                              cls.videoSource === 'upload'
                                ? 'bg-slate-900 dark:bg-blue-600 text-white border-transparent'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <Upload className="w-3 h-3" /> Upload Video File
                          </button>
                          <input
                            type="text"
                            value={cls.duration}
                            onChange={(e) =>
                              updateClassRow(cls.id, { duration: e.target.value })
                            }
                            placeholder="সময়কাল (যেমন: 25:00)"
                            className="ml-auto w-36 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-900 dark:text-white outline-none"
                          />
                        </div>

                        {cls.videoSource === 'url' ? (
                          <input
                            type="url"
                            value={cls.videoUrl}
                            onChange={(e) =>
                              updateClassRow(cls.id, { videoUrl: e.target.value })
                            }
                            placeholder="https://youtube.com/watch?v=... বা সরাসরি MP4 লিংক"
                            className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                          />
                        ) : (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-3">
                              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                                <Upload className="w-3.5 h-3.5 text-blue-600" />
                                {cls.uploading
                                  ? `Uploading ${cls.uploadProgress || 0}%...`
                                  : cls.videoUrl.startsWith('/api/courses/videos/')
                                  ? 'Change Video File'
                                  : 'Choose Video (MP4 / WebM / MOV)'}
                                <input
                                  type="file"
                                  accept="video/*"
                                  disabled={cls.uploading}
                                  onChange={(e) => handleClassVideoUpload(cls.id, e)}
                                  className="hidden"
                                />
                              </label>
                              {cls.uploadedFileName && !cls.uploadError && (
                                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 truncate max-w-xs">
                                  ✓ {cls.uploadedFileName}
                                </span>
                              )}
                            </div>
                            {cls.uploading && (
                              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-blue-600 transition-all"
                                  style={{ width: `${cls.uploadProgress || 0}%` }}
                                />
                              </div>
                            )}
                            {cls.uploadError && (
                              <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                                {cls.uploadError}
                              </p>
                            )}
                          </div>
                        )}

                        <input
                          type="text"
                          value={cls.description}
                          onChange={(e) =>
                            updateClassRow(cls.id, { description: e.target.value })
                          }
                          placeholder="ক্লাস সম্পর্কে সংক্ষিপ্ত নোট (ঐচ্ছিক)"
                          className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>সরাসরি যোগাযোগ: contact@unknownofphysics.com</span>
                  <button
                    type="button"
                    onClick={handleCopySupportEmail}
                    className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    title="Copy email"
                  >
                    {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || anyClassUploading}
                    className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-sm flex items-center gap-2 transition-colors"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> জমা হচ্ছে...
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" /> Submit Application
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
