import React from 'react';
import { ShieldCheck, Hash, Phone, Mail, KeyRound, Users, Droplets, Building2 } from 'lucide-react';

interface InvoiceProps {
  id: string;
  studentName: string;
  studentId: string;
  courseName: string;
  amount: string;
  date: string;
  transactionId: string;
  gateway?: string;
  fbGroupUrl?: string;
  telegramGroupUrl?: string;
  groupJoinCode?: string | null;
  groupVerificationStatus?: string;
  logoUrl?: string;
  officialEmail?: string;
  officialPhone?: string;
}

export const InvoiceTemplate = React.forwardRef<HTMLDivElement, InvoiceProps>(
  (
    {
      id,
      studentName,
      studentId,
      courseName,
      amount,
      date,
      transactionId,
      gateway,
      fbGroupUrl,
      telegramGroupUrl,
      groupJoinCode,
      groupVerificationStatus,
      logoUrl,
      officialEmail,
      officialPhone,
    },
    ref
  ) => {
    const safeInvoiceNo = String(id || 'INV-00000000')
      .replace(/^enr-/, '')
      .slice(0, 10)
      .toUpperCase();
    const numericRaw = String(amount || '0').trim();
    const isFree =
      numericRaw.toUpperCase() === 'FREE' ||
      numericRaw === '0' ||
      numericRaw === '৳0';
    const displayAmount = isFree ? '৳0 (Free)' : `৳${numericRaw.replace(/^৳/, '')}`;
    const hasGroupDetails = Boolean(groupJoinCode || fbGroupUrl || telegramGroupUrl);
    const resolvedLogo = logoUrl && logoUrl.trim() && logoUrl.trim() !== '/logo.png' ? logoUrl.trim() : '';
    const mailText = (officialEmail && officialEmail.trim()) || 'contact@unknownofphysics.com';
    const phoneText = (officialPhone && officialPhone.trim()) || '+880 1XXX-XXXXXX';

    const statusLabel =
      groupVerificationStatus === 'APPROVED'
        ? 'Verified & Approved by Admin'
        : groupVerificationStatus === 'SUBMITTED'
        ? 'Submitted for Admin Verification'
        : groupVerificationStatus === 'REJECTED'
        ? 'Action Required (Re-submit OTP)'
        : 'Pending Group Join & Verification';

    return (
      <div
        ref={ref}
        className="w-[800px] bg-white text-slate-900 font-sans border border-slate-200 overflow-hidden"
      >
        {/* Top Editorial Band */}
        <div className="bg-slate-950 text-white px-11 py-9 flex items-start justify-between gap-6 border-b-4 border-blue-600">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center shrink-0 overflow-hidden border border-slate-700 p-1">
              {resolvedLogo ? (
                <img
                  src={resolvedLogo}
                  alt="Unknown Of Physics"
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="font-black text-lg text-slate-900">UP</span>
              )}
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight uppercase">
                Unknown Of Physics
              </h1>
              <p className="text-xs font-semibold text-blue-300 tracking-wide mt-0.5">
                {mailText} · {phoneText}
              </p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-blue-400">
              Official Payment Receipt
            </p>
            <h2 className="text-3xl font-extrabold tracking-tight text-white mt-0.5">
              INVOICE #{safeInvoiceNo}
            </h2>
            <p className="text-xs text-slate-300 font-medium mt-1 tabular-nums">
              Issued: {date || new Date().toISOString().split('T')[0]}
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="px-11 py-9 space-y-8">
          <div className="grid grid-cols-2 gap-8 pb-7 border-b border-slate-200">
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-widest text-blue-600">
                Billed To (Student)
              </p>
              <p className="text-xl font-extrabold text-slate-900 tracking-tight">
                {studentName || 'Student'}
              </p>
              <div className="flex items-center gap-2 text-slate-600 text-xs font-semibold tabular-nums">
                <Hash size={13} className="text-blue-600" />
                <span>Student Roll: {studentId || 'UOP-STUDENT'}</span>
              </div>
            </div>

            <div className="text-right space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-widest text-blue-600">
                Transaction &amp; Method
              </p>
              <p className="text-sm font-bold text-slate-800">
                Gateway: {gateway || (isFree ? 'FREE_ENROLL' : 'ONLINE_GATEWAY')}
              </p>
              <p className="text-xs font-mono font-bold text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg inline-block">
                TRX: {transactionId || id}
              </p>
            </div>
          </div>

          <div>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-200 text-[11px] font-bold uppercase tracking-widest text-slate-500">
                  <th className="text-left pb-3">Course / Enrollment Description</th>
                  <th className="text-center pb-3">Access</th>
                  <th className="text-right pb-3">Amount</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-100">
                  <td className="py-5 pr-4">
                    <p className="text-base font-extrabold text-slate-900">
                      {courseName}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Full Digital Classroom, Lecture Notes PDF, Live &amp; Practice Exams &amp; Private Group Access
                    </p>
                  </td>
                  <td className="py-5 text-center text-xs font-bold text-emerald-700">
                    Active
                  </td>
                  <td className="py-5 text-right text-lg font-extrabold text-slate-900 tabular-nums">
                    {displayAmount}
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="mt-5 flex justify-end">
              <div className="w-72 rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                <div className="flex justify-between text-xs text-slate-600 font-semibold">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{displayAmount}</span>
                </div>
                <div className="flex justify-between items-baseline pt-2 border-t border-slate-200">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Total Paid
                  </span>
                  <span className="text-2xl font-extrabold text-blue-600 tabular-nums">
                    {displayAmount}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {hasGroupDetails && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-6 space-y-4">
              <div className="flex items-center justify-between gap-4 border-b border-blue-200/80 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                    <KeyRound size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Private Course Group &amp; Verification OTP
                    </h3>
                    <p className="text-[11px] text-slate-600">
                      Use this auto-generated code when joining the course Facebook or Telegram group
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-bold text-blue-700 bg-white border border-blue-200 px-3 py-1 rounded-lg">
                  {statusLabel}
                </span>
              </div>

              <div className="grid grid-cols-12 gap-4 items-center">
                <div className="col-span-4 bg-white border border-blue-200 rounded-xl p-3.5 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    Your Group OTP Code
                  </p>
                  <p className="text-2xl font-mono font-extrabold text-blue-700 tracking-[0.2em] tabular-nums mt-1">
                    {groupJoinCode || '------'}
                  </p>
                </div>

                <div className="col-span-8 space-y-2 text-xs">
                  <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2">
                    <span className="font-bold text-slate-500 uppercase text-[10px] block">
                      Facebook Group Link
                    </span>
                    <span className="font-mono text-slate-800 break-all">
                      {fbGroupUrl || 'Not assigned yet'}
                    </span>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2">
                    <span className="font-bold text-slate-500 uppercase text-[10px] block">
                      Telegram Group Link
                    </span>
                    <span className="font-mono text-slate-800 break-all">
                      {telegramGroupUrl || 'Not assigned yet'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="bg-slate-50 px-6 py-4 rounded-xl border border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2.5 text-emerald-700">
              <ShieldCheck size={20} />
              <span className="font-bold text-xs uppercase tracking-wider">
                Payment Verified &amp; Enrollment Active
              </span>
            </div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              System Generated Official Receipt
            </p>
          </div>

          <div className="pt-2 text-center border-t border-slate-100">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
              © 2026 Unknown Of Physics · {mailText} · {phoneText}
            </p>
          </div>
        </div>
      </div>
    );
  }
);

interface StudentIdProps {
  name: string;
  id: string;
  fatherName?: string;
  motherName?: string;
  parentPhone?: string;
  studentPhone?: string;
  institute?: string;
  gender?: string;
  bloodGroup?: string;
  photo?: string;
  qrDataUrl?: string;
  logoUrl?: string;
  backLogoUrl?: string;
  backText?: string;
  officialEmail?: string;
  officialPhone?: string;
  cardIdPrefix?: string;
}

const RAINBOW_STOPS = [
  '#ef4444', // red
  '#f97316', // orange
  '#eab308', // yellow
  '#22c55e', // green
  '#06b6d4', // cyan
  '#3b82f6', // blue
  '#a855f7', // purple
  '#ec4899', // pink
];

function getRainbowCharColor(index: number, total: number): string {
  if (total <= 1) return RAINBOW_STOPS[0];
  const ratio = index / (total - 1);
  const stopIdx = Math.min(
    RAINBOW_STOPS.length - 1,
    Math.floor(ratio * (RAINBOW_STOPS.length - 0.001))
  );
  return RAINBOW_STOPS[stopIdx];
}

export const StudentCardTemplate = React.forwardRef<HTMLDivElement, StudentIdProps>(
  (
    {
      name,
      id,
      fatherName,
      motherName,
      parentPhone,
      studentPhone,
      institute,
      gender,
      bloodGroup,
      photo,
      qrDataUrl,
      logoUrl,
      backLogoUrl,
      backText,
      officialEmail,
      officialPhone,
      cardIdPrefix = 'student-id-card',
    },
    ref
  ) => {
    const resolvedLogo = logoUrl && logoUrl.trim() && logoUrl.trim() !== '/logo.png' ? logoUrl.trim() : '';
    const resolvedBackLogo =
      backLogoUrl && backLogoUrl.trim() && backLogoUrl.trim() !== '/logo.png'
        ? backLogoUrl.trim()
        : resolvedLogo;
    const fixedMail = (officialEmail && officialEmail.trim()) || 'contact@unknownofphysics.com';
    const fixedNumber = (officialPhone && officialPhone.trim()) || '+880 1XXX-XXXXXX';
    const rollValue = id || 'UOP-00000';

    const brandChars = 'UNKNOWN OF PHYSICS'.split('');
    const taglineText = 'EDUCATION FOR THE NEXT GENERATION';
    const taglineChars = taglineText.split('');
    const nonSpaceTotal = taglineChars.filter((c) => c !== ' ').length;
    let nonSpaceCursor = 0;

    return (
      <div ref={ref} className="space-y-6 bg-[#020618]">
        {/* PAGE 1 — FRONT SIDE (Exact 960x520 matching reference proportions & colors) */}
        <div
          id={`${cardIdPrefix}-front`}
          style={{ width: '960px', height: '520px' }}
          className="w-[960px] h-[520px] bg-[#020618] text-white font-sans overflow-hidden relative border border-[#1c2842] rounded-[24px] flex flex-col justify-between box-border"
        >
          {/* Top Header Bar */}
          <div className="h-[84px] px-9 bg-[#0e162a] border-b border-[#19243d] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-4">
              <div className="w-[52px] h-[52px] bg-white rounded-2xl p-1.5 flex items-center justify-center shrink-0 border border-[#24375c] shadow-sm overflow-hidden">
                {resolvedLogo ? (
                  <img
                    src={resolvedLogo}
                    alt="Unknown Of Physics Logo"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="font-black text-lg text-slate-900">UP</span>
                )}
              </div>
              <div>
                <h1 className="text-[22px] font-black tracking-tight uppercase text-white leading-tight">
                  UNKNOWN OF PHYSICS
                </h1>
                <p className="text-[11px] font-extrabold text-[#4e8df5] uppercase tracking-[0.22em] mt-0.5">
                  OFFICIAL STUDENT IDENTITY CARD
                </p>
              </div>
            </div>

            <div className="text-right">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#8a9bb8]">
                ROLL NUMBER
              </p>
              <p className="text-[23px] font-black text-[#4e8df5] tabular-nums tracking-tight leading-tight">
                {rollValue}
              </p>
            </div>
          </div>

          {/* Main Card Body */}
          <div className="flex-1 bg-[#020618] px-10 py-4 flex items-center gap-8 min-h-0">
            {/* Left Column: Tall Portrait Photo + Verified Student Pill Badge */}
            <div className="w-[186px] shrink-0 flex flex-col items-center justify-center gap-3">
              <div className="w-[184px] h-[206px] rounded-2xl border-2 border-[#27467a] overflow-hidden bg-[#0e162a] shadow-xl">
                <img
                  src={
                    photo ||
                    `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                      name || rollValue || 'Student'
                    )}`
                  }
                  className="w-full h-full object-cover"
                  alt={name || 'Student'}
                />
              </div>
              <div className="w-full py-2 px-4 rounded-full bg-[#011d1e] border border-[#0b4b3d] flex items-center justify-center gap-1.5">
                <ShieldCheck size={14} className="text-[#10b981] shrink-0" />
                <span className="text-[10px] font-black uppercase tracking-[0.1em] text-[#10b981] whitespace-nowrap">
                  VERIFIED STUDENT
                </span>
              </div>
            </div>

            {/* Right Column: Student Name + QR Code beside Name + 2-Col Particulars */}
            <div className="flex-1 min-w-0 flex flex-col justify-center">
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#162138]">
                <div className="min-w-0 flex-1">
                  <p className="text-[10.5px] font-extrabold text-[#4e8df5] uppercase tracking-[0.24em] mb-0.5">
                    STUDENT NAME
                  </p>
                  <p className="text-[26px] font-black uppercase tracking-tight leading-tight text-white truncate">
                    {name || 'Student Name'}
                  </p>
                </div>

                {/* Automated Verification QR Code placed cleanly beside Student Name */}
                <div className="shrink-0 p-1.5 rounded-xl bg-white border border-[#27467a] shadow-lg flex flex-col items-center justify-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR Verification for ${rollValue}`}
                      className="w-[64px] h-[64px] object-contain"
                    />
                  ) : (
                    <div className="w-[64px] h-[64px] rounded-md bg-slate-100 flex items-center justify-center text-[8px] font-bold text-slate-500 text-center px-1">
                      QR Code
                    </div>
                  )}
                  <span className="text-[6px] font-black uppercase tracking-[0.12em] text-[#020618] mt-0.5 leading-none">
                    SCAN TO VERIFY
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-8 gap-y-2.5 pt-3">
                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider flex items-center gap-1.5">
                    <Users size={11} className="text-[#4e8df5] shrink-0" />
                    FATHER&apos;S NAME
                  </p>
                  <p className="text-[13px] font-bold text-slate-100 mt-0.5 truncate uppercase">
                    {fatherName || 'Not provided'}
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider flex items-center gap-1.5">
                    <Users size={11} className="text-[#4e8df5] shrink-0" />
                    MOTHER&apos;S NAME
                  </p>
                  <p className="text-[13px] font-bold text-slate-100 mt-0.5 truncate uppercase">
                    {motherName || 'Not provided'}
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider flex items-center gap-1.5">
                    <Phone size={11} className="text-[#10b981] shrink-0" />
                    PARENTS PHONE NUMBER
                  </p>
                  <p className="text-[13px] font-bold text-slate-100 tabular-nums mt-0.5 truncate">
                    {parentPhone || 'Not provided'}
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider flex items-center gap-1.5">
                    <Phone size={11} className="text-[#38bdf8] shrink-0" />
                    STUDENT MOBILE NUMBER
                  </p>
                  <p className="text-[13px] font-bold text-slate-100 tabular-nums mt-0.5 truncate">
                    {studentPhone || 'Not provided'}
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider flex items-center gap-1.5">
                    <Building2 size={11} className="text-[#818cf8] shrink-0" />
                    INSTITUTE
                  </p>
                  <p className="text-[13px] font-bold text-slate-100 mt-0.5 truncate">
                    {institute || 'Not provided'}
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider flex items-center gap-1.5">
                    <Hash size={11} className="text-[#4e8df5] shrink-0" />
                    STUDENT ROLL
                  </p>
                  <p className="text-[13px] font-black text-[#4e8df5] tabular-nums mt-0.5 truncate">
                    {rollValue}
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider">
                    GENDER
                  </p>
                  <p className="text-[13px] font-bold text-slate-100 mt-0.5 truncate">
                    {gender || 'N/A'}
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-[9.5px] font-bold text-[#7b8da8] uppercase tracking-wider flex items-center gap-1">
                    <Droplets size={11} className="text-[#f43f5e] shrink-0" />
                    BLOOD GROUP
                  </p>
                  <p className="text-[13px] font-black text-[#f43f5e] mt-0.5 truncate">
                    {bloodGroup || 'N/A'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Contact Bar */}
          <div className="h-[68px] px-9 bg-[#0f172b] border-t border-[#19243d] flex items-center justify-between gap-6 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#131e36] border border-[#223357] flex items-center justify-center text-[#4e8df5] shrink-0">
                <Mail size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#7b8da8]">
                  OFFICIAL MAIL
                </p>
                <p className="text-[13px] font-bold text-white truncate">{fixedMail}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-[#131e36] border border-[#223357] flex items-center justify-center text-[#f59e0b] shrink-0">
                <Phone size={15} />
              </div>
              <div>
                <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#7b8da8]">
                  OFFICIAL NUMBER
                </p>
                <p className="text-[13px] font-bold text-white tabular-nums">{fixedNumber}</p>
              </div>
            </div>
          </div>
        </div>

        {/* PAGE 2 — BACK SIDE (IDENTICAL 960x520 SIZE, IDENTICAL FRAME, HEADER & FOOTER) */}
        <div
          id={`${cardIdPrefix}-back`}
          style={{ width: '960px', height: '520px' }}
          className="w-[960px] h-[520px] bg-[#020618] text-white font-sans overflow-hidden relative border border-[#1c2842] rounded-[24px] flex flex-col justify-between box-border"
        >
          {/* Identical Top Header Bar */}
          <div className="h-[84px] px-9 bg-[#0e162a] border-b border-[#19243d] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-4">
              <div className="w-[52px] h-[52px] bg-white rounded-2xl p-1.5 flex items-center justify-center shrink-0 border border-[#24375c] shadow-sm overflow-hidden">
                {resolvedLogo ? (
                  <img
                    src={resolvedLogo}
                    alt="Unknown Of Physics Logo"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="font-black text-lg text-slate-900">UP</span>
                )}
              </div>
              <div>
                <h2 className="text-[22px] font-black tracking-tight uppercase text-white leading-tight">
                  UNKNOWN OF PHYSICS
                </h2>
                <p className="text-[11px] font-extrabold text-[#4e8df5] uppercase tracking-[0.22em] mt-0.5">
                  OFFICIAL STUDENT IDENTITY CARD
                </p>
              </div>
            </div>

            <div className="text-right">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#8a9bb8]">
                ROLL NUMBER
              </p>
              <p className="text-[23px] font-black text-[#4e8df5] tabular-nums tracking-tight leading-tight">
                {rollValue}
              </p>
            </div>
          </div>

          {/* Centered Back Logo, Optional Custom Text & Exact Equal-Width Brand + Multi-Color Tagline */}
          <div className="flex-1 bg-[#020618] px-12 py-5 flex flex-col items-center justify-center text-center gap-3.5 min-h-0">
            <div className="w-[92px] h-[92px] rounded-2xl bg-white p-2 border-2 border-[#27467a] shadow-xl flex items-center justify-center overflow-hidden shrink-0">
              {resolvedBackLogo ? (
                <img
                  src={resolvedBackLogo}
                  alt="Unknown Of Physics Logo"
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="font-black text-3xl text-slate-900">UP</span>
              )}
            </div>

            {backText && backText.trim() && (
              <p className="max-w-xl text-xs font-semibold text-slate-300 leading-relaxed whitespace-pre-line line-clamp-2">
                {backText.trim()}
              </p>
            )}

            {/* Bold Spaced UNKNOWN OF PHYSICS + Bold Multi-Color EDUCATION FOR THE NEXT GENERATION aligned flush edge-to-edge */}
            <div className="w-[540px] flex flex-col items-stretch gap-2 pt-1 select-none">
              <div
                className="w-full flex items-center justify-between text-[21px] font-black uppercase text-white leading-none"
                aria-label="UNKNOWN OF PHYSICS"
              >
                {brandChars.map((ch, idx) =>
                  ch === ' ' ? (
                    <span key={`b-${idx}`} className="w-4 inline-block" aria-hidden="true" />
                  ) : (
                    <span key={`b-${idx}`}>{ch}</span>
                  )
                )}
              </div>

              <div
                className="w-full flex items-center justify-between text-[16.5px] font-black uppercase leading-none"
                aria-label={taglineText}
              >
                {taglineChars.map((ch, idx) => {
                  if (ch === ' ') {
                    return <span key={`t-${idx}`} className="w-2.5 inline-block" aria-hidden="true" />;
                  }
                  const color = getRainbowCharColor(nonSpaceCursor, nonSpaceTotal);
                  nonSpaceCursor += 1;
                  return (
                    <span key={`t-${idx}`} style={{ color }}>
                      {ch}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Identical Bottom Official Contact Bar */}
          <div className="h-[68px] px-9 bg-[#0f172b] border-t border-[#19243d] flex items-center justify-between gap-6 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#131e36] border border-[#223357] flex items-center justify-center text-[#4e8df5] shrink-0">
                <Mail size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#7b8da8]">
                  OFFICIAL MAIL
                </p>
                <p className="text-[13px] font-bold text-white truncate">{fixedMail}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-[#131e36] border border-[#223357] flex items-center justify-center text-[#f59e0b] shrink-0">
                <Phone size={15} />
              </div>
              <div>
                <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#7b8da8]">
                  OFFICIAL NUMBER
                </p>
                <p className="text-[13px] font-bold text-white tabular-nums">{fixedNumber}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

