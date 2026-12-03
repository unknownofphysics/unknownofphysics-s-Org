import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import {
  DEFAULT_SITE_SETTINGS,
  loadSettingsSynced,
  sanitizeExternalUrl,
} from '../../lib/catalogSync';

function FacebookLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-7 h-7" aria-hidden="true" fill="none">
      <circle cx="12" cy="12" r="11" fill="#1877F2" />
      <path
        d="M15.12 12.78l.45-2.94h-2.82V7.93c0-.8.4-1.59 1.66-1.59h1.28V3.83s-1.16-.2-2.28-.2c-2.32 0-3.84 1.41-3.84 3.96v2.25H6.98v2.94h2.59v7.1a10.4 10.4 0 003.18 0v-7.1h2.37z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function TelegramLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-7 h-7" aria-hidden="true" fill="none">
      <circle cx="12" cy="12" r="11" fill="#229ED9" />
      <path
        d="M17.3 7.66L15.33 17c-.15.66-.54.82-1.09.51l-3-2.21-1.45 1.39c-.16.16-.3.3-.61.3l.22-3.05 5.56-5.02c.24-.21-.05-.33-.37-.12L7.72 13.13 4.76 12.2c-.64-.2-.66-.64.14-.95l11.55-4.45c.54-.2 1.01.13.85.86z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function WhatsAppLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-7 h-7" aria-hidden="true" fill="none">
      <circle cx="12" cy="12" r="11" fill="#25D366" />
      <path
        d="M16.47 14.37c-.24-.12-1.44-.71-1.66-.79-.22-.08-.39-.12-.55.12-.16.24-.63.79-.77.96-.14.16-.29.18-.53.06-.24-.12-1.03-.38-1.96-1.21-.72-.65-1.21-1.45-1.35-1.69-.14-.24-.02-.37.1-.49.11-.11.24-.29.37-.43.12-.14.16-.24.24-.41.08-.16.04-.31-.02-.43-.06-.12-.55-1.33-.75-1.82-.2-.48-.4-.41-.55-.42h-.47c-.16 0-.43.06-.65.31-.22.24-.86.84-.86 2.04 0 1.2.88 2.36 1 2.53.12.16 1.72 2.63 4.18 3.69.58.25 1.04.4 1.4.51.59.19 1.12.16 1.54.1.47-.07 1.44-.59 1.64-1.16.2-.57.2-1.06.14-1.16-.06-.1-.22-.16-.47-.29z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function normalizeWhatsappHref(rawNumber: string): string {
  const digits = rawNumber.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) {
    return `https://wa.me/88${digits}`;
  }
  return `https://wa.me/${digits}`;
}

export default function OfficialCommunitySection() {
  const [settings, setSettings] = useState(DEFAULT_SITE_SETTINGS);
  const [copiedWa, setCopiedWa] = useState(false);

  useEffect(() => {
    let active = true;
    const sync = () => {
      loadSettingsSynced().then((loaded) => {
        if (active && loaded) {
          setSettings({ ...DEFAULT_SITE_SETTINGS, ...loaded });
        }
      });
    };
    sync();
    window.addEventListener('uop-settings-updated', sync);
    return () => {
      active = false;
      window.removeEventListener('uop-settings-updated', sync);
    };
  }, []);

  const fbUrl = sanitizeExternalUrl(settings.officialFbGroupUrl);
  const tgUrl = sanitizeExternalUrl(settings.officialTelegramGroupUrl);
  const waRaw = String(settings.officialWhatsappNumber || '').trim();
  const waHref = normalizeWhatsappHref(waRaw);

  const handleCopyWhatsapp = () => {
    if (!waRaw) return;
    navigator.clipboard?.writeText(waRaw).catch(() => {});
    setCopiedWa(true);
    setTimeout(() => setCopiedWa(false), 2000);
  };

  return (
    <section
      aria-label="Official Community Channels"
      className="bg-slate-50 dark:bg-slate-950 border-t border-slate-200/80 dark:border-slate-800/80 py-14 sm:py-18 px-4 sm:px-6 lg:px-8 transition-colors"
    >
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-9">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400 mb-1.5">
              Official Community &amp; Support
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              অফিসিয়াল কমিউনিটি ও যোগাযোগ চ্যানেল
            </h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md">
            ক্লাস আপডেট, রুটিন নোটিশ এবং সরাসরি সাপোর্টের জন্য আমাদের অফিসিয়াল গ্রুপ ও নম্বরে যুক্ত থাকুন।
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Official Facebook Group */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-100 dark:border-blue-900 flex items-center justify-center shrink-0">
                <FacebookLogo />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Official Group
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Facebook Official Student Community · নিয়মিত ঘোষণা ও ডিসকাশন
                </p>
              </div>
            </div>

            {fbUrl ? (
              <a
                href={fbUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 rounded-xl bg-[#1877F2] hover:bg-[#1464cf] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <span>Facebook Group-এ যুক্ত হোন</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <div className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold text-center">
                অফিসিয়াল গ্রুপ লিংক শীঘ্রই যুক্ত হবে
              </div>
            )}
          </div>

          {/* Official Telegram Group */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-100 dark:border-sky-900 flex items-center justify-center shrink-0">
                <TelegramLogo />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Telegram Group
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  তাৎক্ষণিক ক্লাস লিংক, নোট PDF ও এক্সাম রিমাইন্ডার
                </p>
              </div>
            </div>

            {tgUrl ? (
              <a
                href={tgUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 rounded-xl bg-[#229ED9] hover:bg-[#1b87bc] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <span>Telegram Group-এ যুক্ত হোন</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <div className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold text-center">
                Telegram লিংক শীঘ্রই যুক্ত হবে
              </div>
            )}
          </div>

          {/* Official WhatsApp Number */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-100 dark:border-emerald-900 flex items-center justify-center shrink-0">
                <WhatsAppLogo />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Official WhatsApp Number
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {waRaw ? waRaw : 'সাপোর্ট ও ভর্তির তথ্যের জন্য অফিসিয়াল WhatsApp'}
                </p>
              </div>
            </div>

            {waRaw ? (
              <div className="flex items-center gap-2">
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#1eb857] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <span>WhatsApp মেসেজ করুন</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleCopyWhatsapp}
                  className="py-2.5 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 hover:border-emerald-500 transition-colors shrink-0"
                  title="Copy WhatsApp Number"
                >
                  {copiedWa ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedWa ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ) : (
              <div className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold text-center">
                WhatsApp নম্বর শীঘ্রই যুক্ত হবে
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
