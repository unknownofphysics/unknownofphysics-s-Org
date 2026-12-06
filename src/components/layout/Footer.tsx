import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Facebook,
  Youtube,
  Mail,
  MapPin,
  Phone,
  FileCheck2,
  Building2,
} from 'lucide-react';
import {
  BranchContactItem,
  DEFAULT_SITE_SETTINGS,
  loadSettingsSynced,
} from '../../lib/catalogSync';
import ThemeSwitcher from '../theme/ThemeSwitcher';

const SECRET_ADMIN_PATH = '/uop-vault-9x7k';

export default function Footer() {
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);
  const [logoError, setLogoError] = useState(false);
  const [ownerImgError, setOwnerImgError] = useState(false);
  const [devImgError, setDevImgError] = useState(false);
  const navigate = useNavigate();
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const syncSettings = () => {
      loadSettingsSynced().then((settings) => {
        if (!active) return;
        setSiteSettings({ ...DEFAULT_SITE_SETTINGS, ...settings });
        setLogoError(false);
        setOwnerImgError(false);
        setDevImgError(false);
      });
    };
    syncSettings();
    window.addEventListener('uop-settings-updated', syncSettings);
    const handleKeyShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        navigate(SECRET_ADMIN_PATH);
      }
    };
    window.addEventListener('keydown', handleKeyShortcut);
    return () => {
      active = false;
      window.removeEventListener('uop-settings-updated', syncSettings);
      window.removeEventListener('keydown', handleKeyShortcut);
    };
  }, [navigate]);

  const handleCopyrightTap = () => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current);
    }
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      navigate(SECRET_ADMIN_PATH);
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 3000);
  };

  const resolvedLogoSrc =
    typeof siteSettings.logoUrl === 'string' &&
    siteSettings.logoUrl.trim() &&
    siteSettings.logoUrl.trim() !== '/logo.png'
      ? siteSettings.logoUrl.trim()
      : '';

  return (
    <footer className="bg-slate-950 text-slate-400 border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-14 space-y-10">
        {/* Top Row: Brand & Platform Navigation */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 pb-8 border-b border-slate-800/80">
          <div className="flex items-start gap-3.5 max-w-md">
            <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden shrink-0">
              {resolvedLogoSrc && !logoError ? (
                <img
                  src={resolvedLogoSrc}
                  alt="Unknown Of Physics"
                  className="w-full h-full object-cover"
                  onError={() => setLogoError(true)}
                />
              ) : (
                <span className="font-extrabold text-sm text-white">UP</span>
              )}
            </div>
            <div className="space-y-1.5">
              <h3 className="text-xl font-extrabold text-white tracking-tight">
                Unknown Of Physics
              </h3>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-400">
                EDUCATION FOR THE NEXT GENERATION
              </p>
              <p className="text-sm text-slate-400 leading-relaxed">
                Building a deeper understanding of science through structured lessons, interactive tools, and guided mentorship.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold">
            <Link to="/courses" className="hover:text-white transition-colors">
              All Courses
            </Link>
            <Link to="/shop" className="hover:text-white transition-colors">
              Book Shop
            </Link>
            <Link to="/routine" className="hover:text-white transition-colors">
              Routine
            </Link>
            <Link to="/study-room" className="hover:text-white transition-colors">
              Study Room
            </Link>
            <Link to="/instructor" className="hover:text-white transition-colors">
              Instructors
            </Link>
            <Link to="/about" className="hover:text-white transition-colors">
              About Us
            </Link>
          </div>
        </div>

        {/* Center Showcase Strip: Founder, Developer & Channels */}
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6 items-center text-center py-2">
          {/* Founder */}
          <div className="flex flex-col items-center space-y-2.5 bg-slate-900/60 border border-slate-800/90 rounded-2xl p-6">
            {siteSettings.ownerImage && !ownerImgError ? (
              <img
                src={siteSettings.ownerImage}
                alt={siteSettings.ownerName}
                referrerPolicy="no-referrer"
                onError={() => setOwnerImgError(true)}
                className="w-16 h-16 rounded-full border-2 border-blue-500/40 object-cover bg-slate-800 shadow-lg"
              />
            ) : (
              <div className="w-16 h-16 rounded-full border-2 border-blue-500/40 bg-slate-800 shadow-lg flex items-center justify-center font-extrabold text-lg text-blue-300">
                UP
              </div>
            )}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-400">
                {siteSettings.ownerTitle}
              </p>
              <p className="text-base font-bold text-white mt-0.5">
                {siteSettings.ownerName}
              </p>
              {siteSettings.ownerOrganization && (
                <p className="text-xs text-slate-400 mt-0.5">
                  {siteSettings.ownerOrganization}
                </p>
              )}
            </div>
          </div>

          {/* Developer */}
          <div className="flex flex-col items-center space-y-2.5 bg-slate-900/60 border border-slate-800/90 rounded-2xl p-6">
            {siteSettings.developerImage && !devImgError ? (
              <img
                src={siteSettings.developerImage}
                alt={siteSettings.developerName}
                referrerPolicy="no-referrer"
                onError={() => setDevImgError(true)}
                className="w-16 h-16 rounded-full border-2 border-indigo-500/40 object-cover bg-slate-800 shadow-lg"
              />
            ) : (
              <div className="w-16 h-16 rounded-full border-2 border-indigo-500/40 bg-slate-800 shadow-lg flex items-center justify-center font-extrabold text-lg text-indigo-300">
                UP
              </div>
            )}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                {siteSettings.developerTitle}
              </p>
              <p className="text-base font-bold text-white mt-0.5">
                {siteSettings.developerName}
              </p>
            </div>
          </div>

          {/* Official Channels */}
          <div className="flex flex-col items-center justify-center space-y-3 bg-slate-900/60 border border-slate-800/90 rounded-2xl p-6 h-full">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-300">
              Connect With Us
            </p>
            <div className="flex items-center justify-center gap-3">
              <a
                href={siteSettings.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="w-11 h-11 rounded-xl bg-slate-950 border border-slate-800 text-blue-400 hover:bg-blue-600 hover:text-white flex items-center justify-center transition-colors"
              >
                <Facebook className="w-5 h-5" />
              </a>
              <a
                href={siteSettings.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="YouTube"
                className="w-11 h-11 rounded-xl bg-slate-950 border border-slate-800 text-red-400 hover:bg-red-600 hover:text-white flex items-center justify-center transition-colors"
              >
                <Youtube className="w-5 h-5" />
              </a>
            </div>
            <p className="text-xs text-slate-400">
              Follow official classes &amp; updates
            </p>
          </div>
        </div>

        {/* Official Contact Details Strip */}
        <div className="rounded-2xl bg-slate-900/50 border border-slate-800/90 px-5 py-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-blue-400 shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Official Mail
                </p>
                <a
                  href={`mailto:${siteSettings.officialEmail || 'contact@unknownofphysics.com'}`}
                  className="text-slate-200 font-semibold hover:text-white truncate block"
                >
                  {siteSettings.officialEmail || 'contact@unknownofphysics.com'}
                </a>
              </div>
            </div>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-emerald-400 shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Head Branch
                </p>
                <p className="text-slate-200 font-semibold truncate">
                  {siteSettings.officialLocation || 'Dhaka, Bangladesh'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-amber-400 shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Official Number
                </p>
                <a
                  href={`tel:${(siteSettings.officialPhone || '+8801XXXXXXXXX').replace(/\s+/g, '')}`}
                  className="text-slate-200 font-semibold hover:text-white tabular-nums truncate block"
                >
                  {siteSettings.officialPhone || '+880 1XXX-XXXXXX'}
                </a>
              </div>
            </div>
          </div>

          {/* Other Branch Locations & Numbers + Trade License */}
          {(() => {
            const branches: BranchContactItem[] = Array.isArray(siteSettings.otherBranches)
              ? siteSettings.otherBranches.filter(
                  (b) => b && (b.branchName?.trim() || b.location?.trim() || b.phone?.trim())
                )
              : [];
            const tradeLicenseText =
              typeof siteSettings.tradeLicense === 'string' ? siteSettings.tradeLicense.trim() : '';

            return (
              <div className="pt-4 border-t border-slate-800/80 grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                <div className="lg:col-span-2 flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-cyan-400 shrink-0 mt-0.5">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Other Branch Locations &amp; Numbers
                    </p>
                    {branches.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {branches.map((br) => (
                          <div
                            key={br.id}
                            className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3.5 py-2.5 space-y-0.5"
                          >
                            {br.branchName && (
                              <p className="text-slate-100 font-bold text-xs truncate">
                                {br.branchName}
                              </p>
                            )}
                            {br.location && (
                              <p className="text-slate-300 text-[11px] flex items-center gap-1.5 truncate">
                                <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                                <span className="truncate">{br.location}</span>
                              </p>
                            )}
                            {br.phone && (
                              <a
                                href={`tel:${br.phone.replace(/\s+/g, '')}`}
                                className="text-amber-300 hover:text-amber-200 font-semibold text-[11px] tabular-nums inline-flex items-center gap-1.5"
                              >
                                <Phone className="w-3 h-3 shrink-0" />
                                <span>{br.phone}</span>
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-400 font-medium text-xs">
                        Additional branch locations and contact numbers will be updated soon.
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-purple-400 shrink-0 mt-0.5">
                    <FileCheck2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Trade License
                    </p>
                    <p className="text-slate-200 font-semibold tabular-nums break-words mt-0.5">
                      {tradeLicenseText || 'Information will be updated soon'}
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Bottom Copyright & Theme Selector */}
        <div className="pt-6 border-t border-slate-800/80 flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-slate-500">
          <p onClick={handleCopyrightTap} className="select-none">
            &copy; {new Date().getFullYear()} Unknown Of Physics &mdash; EDUCATION FOR THE NEXT GENERATION
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <ThemeSwitcher />
          </div>
        </div>
      </div>
    </footer>
  );
}
