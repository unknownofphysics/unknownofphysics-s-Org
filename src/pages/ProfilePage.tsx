import React, { useState, useEffect } from 'react';
import { useAuth } from '../components/auth/AuthProvider';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import ImageCropper from '../components/ui/ImageCropper';
import {
  User as UserIcon,
  Mail,
  BookOpen,
  Clock,
  ShieldCheck,
  Calendar,
  Loader2,
  X,
  Camera,
  Save,
  Download,
  CreditCard,
  ExternalLink,
  Phone,
  MapPin,
  Droplets,
  GraduationCap,
  Building2,
  Users,
  CheckCircle2,
  AlertCircle,
  Hash,
  KeyRound,
  Lock,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { InvoiceTemplate, StudentCardTemplate } from '../components/profile/DocumentTemplates';
import CourseGroupAccessCard from '../components/enrollment/CourseGroupAccessCard';
import { downloadAsPdf, downloadMultiPageCardsToPdf } from '../lib/pdfUtils';
import { generateQrDataUrl } from '../lib/qrUtils';
import { DEFAULT_SITE_SETTINGS, loadSettingsSynced } from '../lib/catalogSync';
import { useNavigate } from 'react-router-dom';
import NotificationBell from '../components/notifications/NotificationBell';
import { CalendarDays } from 'lucide-react';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const GENDER_OPTIONS = ['Male', 'Female', 'Other'];
const CLASS_OPTIONS = [
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'SSC',
  'HSC 1st Year',
  'HSC 2nd Year',
  'Admission',
];

export default function ProfilePage() {
  const { user, signOut, updateStudentProfile } = useAuth();
  const navigate = useNavigate();
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [downloading, setDownloading] = useState<string | null>(null);

  // Edit Profile States
  const [isEditing, setIsEditing] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [editData, setEditData] = useState({
    displayName: '',
    photoURL: '',
    mobile: '',
    email: '',
    address: '',
    fatherName: '',
    motherName: '',
    gender: '',
    bloodGroup: '',
    parentPhone: '',
    institute: '',
    studentClass: '',
    sscYear: '',
    hscYear: '',
  });
  const [imageToCrop, setImageToCrop] = useState<string | null>(null);
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [expandedGroupEnrollmentId, setExpandedGroupEnrollmentId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadSettingsSynced().then((s) => {
      if (active && s) setSiteSettings({ ...DEFAULT_SITE_SETTINGS, ...s });
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const payload = user?.user_metadata?.qrToken || user?.user_metadata?.studentId || '';
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    generateQrDataUrl(payload).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [user?.user_metadata?.qrToken, user?.user_metadata?.studentId]);

  useEffect(() => {
    const fetchUserData = async () => {
      if (!user) return;
      const localEnrollments = JSON.parse(localStorage.getItem('global_enrollments') || '[]');
      const localMatches = Array.isArray(localEnrollments)
        ? localEnrollments.filter((e: any) => e.user_id === user.id)
        : [];

      try {
        const res = await fetch(
          `/api/payments/enrollments?userId=${encodeURIComponent(user.id)}&includeAll=true`,
          { cache: 'no-store' }
        );
        if (res.ok) {
          const data = await res.json();
          const serverActive = Array.isArray(data.enrollments)
            ? data.enrollments.filter((e: any) => e.status === 'ACTIVE')
            : [];
          if (serverActive.length > 0) {
            const mapped = serverActive.map((e: any) => ({
              enrollment_id: e.id,
              course_id: e.courseId,
              course_name: e.courseTitle || 'Enrolled Course',
              enrolled_at: e.enrolledAt || e.activatedAt || e.createdAt,
              price: e.amountPaidBdt ?? '0',
              gateway: e.gateway || undefined,
              transaction_id: e.transactionId || e.orderId || e.id,
              groupJoinCode: e.groupJoinCode || null,
              groupVerificationStatus: e.groupVerificationStatus || 'PENDING',
              groupMemberHandle: e.groupMemberHandle || null,
              groupPlatformSubmitted: e.groupPlatformSubmitted || null,
              groupSubmittedAt: e.groupSubmittedAt || null,
              groupReviewedAt: e.groupReviewedAt || null,
              groupReviewNote: e.groupReviewNote || null,
              fbGroupUrl: e.fbGroupUrl || '',
              telegramGroupUrl: e.telegramGroupUrl || '',
            }));
            setEnrollments(mapped);
            return;
          }
        }
      } catch {
        // fallback to local matches
      }

      setEnrollments(localMatches);
    };

    fetchUserData();
  }, [user]);

  useEffect(() => {
    if (user) {
      const m = user.user_metadata || {};
      setEditData({
        displayName: m.full_name || '',
        photoURL:
          m.avatar_url ||
          `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user.email || 'User')}`,
        mobile: m.mobile || '',
        email: user.email || '',
        address: m.address || '',
        fatherName: m.fatherName || '',
        motherName: m.motherName || '',
        gender: m.gender || '',
        bloodGroup: m.bloodGroup || '',
        parentPhone: m.parentPhone || '',
        institute: m.institute || '',
        studentClass: m.studentClass || '',
        sscYear: m.sscYear || '',
        hscYear: m.hscYear || '',
      });
    }
  }, [user]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setImageToCrop(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const onCropComplete = (croppedImage: string) => {
    setEditData((prev) => ({ ...prev, photoURL: croppedImage }));
    setImageToCrop(null);
    setIsEditing(true);
  };

  const handleDownloadIdCard = async () => {
    setDownloading('id-card');
    const ok = await downloadMultiPageCardsToPdf(
      ['student-id-card-front', 'student-id-card-back'],
      `ID_CARD_${user?.user_metadata?.studentId || 'STUDENT'}`
    );
    setDownloading(null);
    if (!ok) {
      setSaveToast('ID Card ডাউনলোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
      setTimeout(() => setSaveToast(null), 4000);
    }
  };

  const handleDownloadInvoice = async (enrollment: any) => {
    const id = enrollment.enrollment_id || enrollment.id || 'INV-000';
    setDownloading(id);
    const ok = await downloadAsPdf(`invoice-${id}`, `INVOICE_${id}`);
    setDownloading(null);
    if (!ok) {
      setSaveToast('ইনভয়েস ডাউনলোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
      setTimeout(() => setSaveToast(null), 4000);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setEditError(null);
    setEditLoading(true);

    const outcome = await updateStudentProfile({
      full_name: editData.displayName.trim() || user.user_metadata?.full_name || 'Student',
      avatar_url: editData.photoURL,
      mobile: editData.mobile.trim(),
      email: editData.email.trim(),
      address: editData.address.trim(),
      fatherName: editData.fatherName.trim(),
      motherName: editData.motherName.trim(),
      gender: editData.gender.trim(),
      bloodGroup: editData.bloodGroup.trim(),
      parentPhone: editData.parentPhone.trim(),
      institute: editData.institute.trim(),
      studentClass: editData.studentClass.trim(),
      sscYear: editData.sscYear.trim(),
      hscYear: editData.hscYear.trim(),
    });

    setEditLoading(false);
    if (!outcome.ok) {
      setEditError(outcome.error || 'প্রোফাইল আপডেট ব্যর্থ হয়েছে।');
      return;
    }

    setIsEditing(false);
    setSaveToast('শিক্ষার্থীর প্রোফাইল তথ্য সফলভাবে সংরক্ষণ করা হয়েছে!');
    setTimeout(() => setSaveToast(null), 4000);
  };

  if (!user) return null;

  const meta = user.user_metadata || {};
  const studentRoll = meta.studentId || 'UOP-NEW';
  const displayEmail = user.email?.endsWith('@uop-mobile.com') ? 'Not added yet' : user.email;
  const lockedIdentity = meta.lockedIdentity || {};
  const isFatherLocked = Boolean(lockedIdentity.fatherName);
  const isMotherLocked = Boolean(lockedIdentity.motherName);
  const isParentPhoneLocked = Boolean(lockedIdentity.parentPhone);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col font-sans transition-colors">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 py-10 md:py-16">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400">
              Student Account &amp; Alerts
            </p>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              শিক্ষার্থী প্রোফাইল (Student Profile)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <NotificationBell userId={user.id} variant="profile" />
            <button
              type="button"
              onClick={() => navigate('/routine')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 transition-colors shadow-sm text-xs font-extrabold"
            >
              <CalendarDays className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Routine</span>
            </button>
          </div>
        </div>

        {saveToast && (
          <div className="mb-6 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm font-bold flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{saveToast}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Identity Card & Quick Info */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="lg:col-span-4 space-y-6"
          >
            <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-8 shadow-sm text-center relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-24 bg-gradient-to-r from-blue-600 to-indigo-600" />

              <div className="relative inline-block mt-4 z-10">
                <div className="w-32 h-32 rounded-full overflow-hidden border-4 border-white dark:border-slate-900 bg-slate-100 dark:bg-slate-800 shadow-xl group/avatar relative">
                  <img
                    src={
                      editData.photoURL ||
                      meta.avatar_url ||
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.email}`
                    }
                    alt={meta.full_name || 'Student'}
                    className="w-full h-full object-cover"
                  />
                  <label className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center opacity-0 group-hover/avatar:opacity-100 transition-opacity cursor-pointer">
                    <Camera className="text-white w-6 h-6" />
                    <span className="text-[10px] font-bold text-white mt-1">Change Photo</span>
                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                      onChange={handleFileChange}
                    />
                  </label>
                </div>
              </div>

              <div className="mt-5 mb-6 space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-black tracking-wider tabular-nums">
                  <Hash className="w-3.5 h-3.5" />
                  Roll: {studentRoll}
                </div>
                <h1 className="text-2xl font-black text-slate-900 dark:text-slate-50 tracking-tight leading-tight pt-1">
                  {meta.full_name || 'Student'}
                </h1>
                {meta.userId && (
                  <p className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400">
                    User ID: @{meta.userId}
                  </p>
                )}
                {meta.studentClass && (
                  <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                    {meta.studentClass}
                  </p>
                )}
              </div>

              <div className="flex gap-2 mb-6">
                <button
                  type="button"
                  onClick={handleDownloadIdCard}
                  disabled={!!downloading}
                  className="flex-1 flex items-center justify-center gap-2 py-3 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-xl text-[11px] font-black uppercase tracking-wider hover:bg-blue-600 hover:text-white transition-all disabled:opacity-50"
                >
                  {downloading === 'id-card' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CreditCard size={14} />
                  )}
                  ID Card
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="flex-1 flex items-center justify-center gap-2 py-3 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-[11px] font-black uppercase tracking-wider hover:bg-slate-900 dark:hover:bg-blue-600 hover:text-white transition-all"
                >
                  <Save size={14} />
                  Edit Info
                </button>
              </div>

              <div className="space-y-3.5 pt-5 border-t border-slate-100 dark:border-slate-800 text-left">
                <div className="flex items-center gap-3.5 text-slate-700 dark:text-slate-300">
                  <div className="w-9 h-9 bg-slate-100 dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-500 shrink-0">
                    <Mail size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Email
                    </p>
                    <p className="text-xs font-bold truncate">{displayEmail}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3.5 text-slate-700 dark:text-slate-300">
                  <div className="w-9 h-9 bg-slate-100 dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-500 shrink-0">
                    <Phone size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Student Phone
                    </p>
                    <p className="text-xs font-bold tabular-nums">
                      {meta.mobile || 'Not added'}
                    </p>
                  </div>
                </div>

                {meta.bloodGroup && (
                  <div className="flex items-center gap-3.5 text-slate-700 dark:text-slate-300">
                    <div className="w-9 h-9 bg-red-50 dark:bg-red-950/50 rounded-xl flex items-center justify-center text-red-500 shrink-0">
                      <Droplets size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Blood Group
                      </p>
                      <p className="text-xs font-black text-red-600 dark:text-red-400">
                        {meta.bloodGroup}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="w-full mt-7 bg-slate-900 dark:bg-blue-600 text-white py-3.5 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors"
              >
                Update Profile Details
              </button>

              <button
                type="button"
                onClick={() => signOut()}
                className="w-full mt-3 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 py-3.5 rounded-2xl font-black uppercase tracking-widest text-xs border border-red-100 dark:border-red-900/60 hover:bg-red-100 dark:hover:bg-red-950 transition-colors"
              >
                Sign Out
              </button>
            </div>
          </motion.div>

          {/* Right Column: Academic & Personal Dossier + Courses */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="lg:col-span-8 space-y-8"
          >
            {/* Full Student Information Grid */}
            <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-7 sm:p-9 shadow-sm space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400">
                    Student Academic &amp; Family Information
                  </p>
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
                    Personal Profile Dossier
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                >
                  Edit All Fields
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <UserIcon size={12} /> Full Name
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {meta.full_name || '—'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Hash size={12} /> Student Roll
                  </p>
                  <p className="text-sm font-black text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
                    {studentRoll}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Droplets size={12} className="text-red-500" /> Blood Group
                  </p>
                  <p className="text-sm font-black text-slate-900 dark:text-white mt-1">
                    {meta.bloodGroup || 'Not set'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <UserIcon size={12} /> Gender
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {meta.gender || 'Not set'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Users size={12} /> Father&apos;s Name
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {meta.fatherName || 'Not added'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Users size={12} /> Mother&apos;s Name
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {meta.motherName || 'Not added'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Phone size={12} /> Student Mobile
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {meta.mobile || 'Not added'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Phone size={12} /> Parent&apos;s Phone
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {meta.parentPhone || 'Not added'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Building2 size={12} /> Institute / School / College
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {meta.institute || 'Not added'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <GraduationCap size={12} /> Class
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {meta.studentClass || 'Not set'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Calendar size={12} /> SSC Year
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {meta.sscYear || 'Not set'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Calendar size={12} /> HSC Year
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {meta.hscYear || 'Not set'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <MapPin size={12} /> Address
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {meta.address || 'Not added'}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-7 shadow-sm text-center">
                <BookOpen className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto mb-3" />
                <div className="text-4xl font-black text-slate-900 dark:text-slate-50 tabular-nums">
                  {enrollments.length}
                </div>
                <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 mt-1">
                  Enrollments
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-7 shadow-sm text-center">
                <Clock className="w-8 h-8 text-indigo-600 dark:text-indigo-400 mx-auto mb-3" />
                <div className="text-4xl font-black text-slate-900 dark:text-slate-50 tabular-nums">
                  {enrollments.length * 10}
                </div>
                <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 mt-1">
                  Learning Hours
                </div>
              </div>
            </div>

            {/* Enrollment Section */}
            <div className="space-y-6">
              <div className="flex items-center justify-between px-2">
                <h3 className="text-xl font-black text-slate-900 dark:text-slate-50 uppercase italic tracking-tighter">
                  My Courses
                </h3>
                <div className="h-px flex-1 mx-6 bg-slate-200 dark:bg-slate-800 hidden sm:block" />
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  Active Enrollments
                </span>
              </div>

              {enrollments.length > 0 ? (
                <div className="grid grid-cols-1 gap-5">
                  {enrollments.map((en, idx) => {
                    const enrollmentKey =
                      en.enrollment_id || en.id || `${en.course_id || 'course'}-${idx}`;
                    const courseTitle = en.course_name || en.course_title || 'Enrolled Course';
                    const enrolledDate = en.enrolled_at
                      ? String(en.enrolled_at).split('T')[0]
                      : new Date().toISOString().split('T')[0];

                    const isGroupOpen = expandedGroupEnrollmentId === enrollmentKey;

                    return (
                      <div
                        key={enrollmentKey}
                        className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200 dark:border-slate-800 p-6 space-y-5 hover:shadow-xl hover:shadow-slate-100 dark:hover:shadow-slate-950/60 transition-all group"
                      >
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
                          <div className="flex items-center gap-5 w-full sm:w-auto">
                            <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center shrink-0">
                              <BookOpen className="text-blue-600 dark:text-blue-400" size={28} />
                            </div>
                            <div>
                              <h4 className="font-black text-slate-900 dark:text-slate-100 uppercase italic text-lg leading-tight group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                {courseTitle}
                              </h4>
                              <div className="flex flex-wrap items-center gap-4 mt-2">
                                <span className="flex items-center gap-1.5 text-[10px] font-black text-slate-400 uppercase tabular-nums">
                                  <Calendar size={12} /> {enrolledDate}
                                </span>
                                <span className="flex items-center gap-1.5 text-[10px] font-black text-emerald-500 uppercase">
                                  <ShieldCheck size={12} /> Verified
                                </span>
                                {en.groupJoinCode && (
                                  <span className="flex items-center gap-1.5 text-[10px] font-mono font-black text-blue-600 dark:text-blue-400 uppercase tabular-nums">
                                    <KeyRound size={12} /> Group OTP: {en.groupJoinCode}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                            {en.enrollment_id && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGroupEnrollmentId(isGroupOpen ? null : enrollmentKey)
                                }
                                className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl font-black uppercase text-[10px] tracking-widest border transition-all ${
                                  isGroupOpen
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white'
                                }`}
                              >
                                <KeyRound size={14} />
                                Group &amp; OTP
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadInvoice({ ...en, enrollment_id: enrollmentKey })
                              }
                              disabled={!!downloading}
                              className="flex-1 sm:flex-none flex items-center justify-center gap-2.5 px-5 py-3.5 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-2xl font-black uppercase text-[10px] tracking-widest border border-slate-200 dark:border-slate-700 hover:bg-slate-900 dark:hover:bg-blue-600 hover:text-white transition-all disabled:opacity-50"
                            >
                              {downloading === enrollmentKey ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <Download size={15} />
                              )}
                              Invoice
                            </button>
                            <button
                              type="button"
                              onClick={() => en.course_id && navigate(`/course/${en.course_id}`)}
                              className="p-3.5 bg-blue-600 text-white rounded-2xl shadow-lg shadow-blue-100 dark:shadow-none hover:bg-blue-700 transition-all"
                              title="Open Course"
                            >
                              <ExternalLink size={18} />
                            </button>
                          </div>
                        </div>

                        {isGroupOpen && en.enrollment_id && (
                          <CourseGroupAccessCard
                            userId={user.id}
                            compact
                            access={{
                              enrollmentId: en.enrollment_id,
                              courseTitle,
                              fbGroupUrl: en.fbGroupUrl,
                              telegramGroupUrl: en.telegramGroupUrl,
                              groupJoinCode: en.groupJoinCode,
                              groupVerificationStatus: en.groupVerificationStatus,
                              groupMemberHandle: en.groupMemberHandle,
                              groupPlatformSubmitted: en.groupPlatformSubmitted,
                              groupSubmittedAt: en.groupSubmittedAt,
                              groupReviewedAt: en.groupReviewedAt,
                              groupReviewNote: en.groupReviewNote,
                            }}
                            onUpdated={(patch) =>
                              setEnrollments((prev) =>
                                prev.map((item) =>
                                  (item.enrollment_id || item.id) === enrollmentKey
                                    ? { ...item, ...patch }
                                    : item
                                )
                              )
                            }
                          />
                        )}

                        <div className="fixed -left-[99999px] top-0 pointer-events-none">
                          <div id={`invoice-${enrollmentKey}`} className="inline-block">
                            <InvoiceTemplate
                              id={enrollmentKey}
                              studentName={meta.full_name || 'Student'}
                              studentId={studentRoll}
                              courseName={courseTitle}
                              amount={String(en.price ?? '0')}
                              date={enrolledDate}
                              transactionId={en.transaction_id || 'N/A'}
                              gateway={en.gateway}
                              fbGroupUrl={en.fbGroupUrl}
                              telegramGroupUrl={en.telegramGroupUrl}
                              groupJoinCode={en.groupJoinCode}
                              groupVerificationStatus={en.groupVerificationStatus}
                              logoUrl={siteSettings.logoUrl}
                              officialEmail={siteSettings.officialEmail}
                              officialPhone={siteSettings.officialPhone}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border-2 border-dashed border-slate-200 dark:border-slate-800 p-16 text-center">
                  <BookOpen className="w-14 h-14 text-slate-300 dark:text-slate-700 mx-auto mb-5" />
                  <h4 className="text-xl font-black text-slate-400 uppercase italic">
                    No Enrollments Yet
                  </h4>
                  <p className="text-slate-400 font-bold text-sm mt-2">
                    Start your journey today by enrolling in our expert courses.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      </main>

      {/* Offscreen Template for 2-Page Student ID Card PDF Rendering */}
      <div className="fixed -left-[99999px] top-0 pointer-events-none">
        <div id="student-id-card-wrap" className="inline-block">
          <StudentCardTemplate
            name={meta.full_name || 'Student'}
            id={studentRoll}
            fatherName={meta.fatherName}
            motherName={meta.motherName}
            parentPhone={meta.parentPhone}
            studentPhone={meta.mobile}
            institute={meta.institute}
            gender={meta.gender}
            bloodGroup={meta.bloodGroup}
            photo={meta.avatar_url}
            qrDataUrl={qrDataUrl}
            logoUrl={siteSettings.logoUrl}
            backLogoUrl={siteSettings.idCardBackLogoUrl}
            backText={siteSettings.idCardBackText}
            officialEmail={siteSettings.officialEmail}
            officialPhone={siteSettings.officialPhone}
            cardIdPrefix="student-id-card"
          />
        </div>
      </div>

      <Footer />

      {imageToCrop && (
        <ImageCropper
          image={imageToCrop}
          onCancel={() => setImageToCrop(null)}
          onCropComplete={onCropComplete}
        />
      )}

      {/* Comprehensive Edit Profile Modal */}
      <AnimatePresence>
        {isEditing && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !editLoading && setIsEditing(false)}
              className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative z-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-2xl rounded-[2.5rem] shadow-2xl p-6 sm:p-8 my-6 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-4 mb-6">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400">
                    Student Roll: {studentRoll}
                  </p>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-50 uppercase italic">
                    Update Student Profile
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => !editLoading && setIsEditing(false)}
                  className="p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleUpdateProfile} className="space-y-5">
                {/* Profile Picture Uploader */}
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <img
                    src={editData.photoURL}
                    alt="Preview"
                    className="w-16 h-16 rounded-2xl object-cover border-2 border-white dark:border-slate-700 shadow"
                  />
                  <div className="flex-1">
                    <p className="text-xs font-black text-slate-900 dark:text-white">
                      Profile Picture
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      নতুন ছবি আপলোড করলে ID কার্ডে ও ড্যাশবোর্ডে আপডেট হবে।
                    </p>
                  </div>
                  <label className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5">
                    <Camera size={14} />
                    Upload Photo
                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                      onChange={handleFileChange}
                    />
                  </label>
                </div>

                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <Lock size={14} className="shrink-0 mt-0.5" />
                  <span>
                    নিরাপত্তার স্বার্থে <strong>Father Name</strong>, <strong>Mother Name</strong> এবং <strong>Parents Phone Number</strong> একবার সেভ করার পর শিক্ষার্থী নিজে পরিবর্তন করতে পারবে না। পরিবর্তনের প্রয়োজন হলে অ্যাডমিনের সাথে যোগাযোগ করুন।
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      <span>Student Name *</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={editData.displayName}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, displayName: e.target.value }))
                      }
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      Blood Group
                    </label>
                    <select
                      value={editData.bloodGroup}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, bloodGroup: e.target.value }))
                      }
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    >
                      <option value="">Select Blood Group</option>
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      Gender
                    </label>
                    <select
                      value={editData.gender}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, gender: e.target.value }))
                      }
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    >
                      <option value="">Select Gender</option>
                      {GENDER_OPTIONS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      <span>Father Name</span>
                      {isFatherLocked && (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <Lock size={10} /> Locked
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      disabled={isFatherLocked}
                      value={editData.fatherName}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, fatherName: e.target.value }))
                      }
                      placeholder="পিতার নাম"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 disabled:opacity-65 disabled:cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      <span>Mother Name</span>
                      {isMotherLocked && (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <Lock size={10} /> Locked
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      disabled={isMotherLocked}
                      value={editData.motherName}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, motherName: e.target.value }))
                      }
                      placeholder="মাতার নাম"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 disabled:opacity-65 disabled:cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      Student Mobile Number
                    </label>
                    <input
                      type="tel"
                      value={editData.mobile}
                      onChange={(e) => setEditData((p) => ({ ...p, mobile: e.target.value }))}
                      placeholder="017XXXXXXXX"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      <span>Parents Phone Number</span>
                      {isParentPhoneLocked && (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <Lock size={10} /> Locked
                        </span>
                      )}
                    </label>
                    <input
                      type="tel"
                      disabled={isParentPhoneLocked}
                      value={editData.parentPhone}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, parentPhone: e.target.value }))
                      }
                      placeholder="অভিভাবকের মোবাইল নম্বর"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums focus:border-blue-600 disabled:opacity-65 disabled:cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={editData.email}
                      onChange={(e) => setEditData((p) => ({ ...p, email: e.target.value }))}
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      Class
                    </label>
                    <select
                      value={editData.studentClass}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, studentClass: e.target.value }))
                      }
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    >
                      <option value="">Select Class</option>
                      {CLASS_OPTIONS.map((cls) => (
                        <option key={cls} value={cls}>
                          {cls}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      Institute (School / College)
                    </label>
                    <input
                      type="text"
                      value={editData.institute}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, institute: e.target.value }))
                      }
                      placeholder="e.g. Dhaka College / Notre Dame College"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      SSC Year
                    </label>
                    <input
                      type="text"
                      value={editData.sscYear}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, sscYear: e.target.value }))
                      }
                      placeholder="e.g. 2024"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      HSC Year
                    </label>
                    <input
                      type="text"
                      value={editData.hscYear}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, hscYear: e.target.value }))
                      }
                      placeholder="e.g. 2026"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums focus:border-blue-600"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1.5">
                      Address
                    </label>
                    <input
                      type="text"
                      value={editData.address}
                      onChange={(e) =>
                        setEditData((p) => ({ ...p, address: e.target.value }))
                      }
                      placeholder="বর্তমান ঠিকানা"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    />
                  </div>
                </div>

                {editError && (
                  <div className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{editError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={editLoading}
                  className="w-full bg-slate-900 dark:bg-blue-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {editLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {editLoading ? 'Saving Changes...' : 'Save Student Profile'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
