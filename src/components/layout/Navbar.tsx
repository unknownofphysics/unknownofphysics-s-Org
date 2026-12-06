import React, { useEffect, useState } from 'react';
import {
  LogIn,
  LogOut,
  LayoutDashboard,
  Menu,
  X,
  User as UserIcon,
  BookOpen,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import StudentAuthModal from '../auth/StudentAuthModal';
import ThemeSwitcher from '../theme/ThemeSwitcher';
import DailyIslamicMotivationBanner from '../common/DailyIslamicMotivationBanner';
import NotificationBell from '../notifications/NotificationBell';
import { DEFAULT_SITE_SETTINGS, loadSettingsSynced } from '../../lib/catalogSync';

export default function Navbar() {
  const { user, isAdmin, signOut } = useAuth();
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [logoError, setLogoError] = useState(false);
  const location = useLocation();

  useEffect(() => {
    let active = true;
    const syncLogo = () => {
      loadSettingsSynced().then((settings) => {
        if (!active) return;
        const nextLogo =
          typeof settings?.logoUrl === 'string' && settings.logoUrl.trim()
            ? settings.logoUrl.trim()
            : DEFAULT_SITE_SETTINGS.logoUrl;
        setLogoUrl(nextLogo);
        setLogoError(false);
      });
    };
    syncLogo();
    window.addEventListener('uop-settings-updated', syncLogo);
    return () => {
      active = false;
      window.removeEventListener('uop-settings-updated', syncLogo);
    };
  }, []);

  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0];
  const photoURL =
    user?.user_metadata?.avatar_url ||
    user?.user_metadata?.picture ||
    `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(displayName || 'User')}`;

  const navLinks = [
    { to: '/', label: 'Home' },
    { to: '/courses', label: 'Courses' },
    { to: '/shop', label: 'Shop' },
    { to: '/routine', label: 'Routine' },
    { to: '/study-room', label: 'Study Room' },
    { to: '/instructor', label: 'Instructors' },
    { to: '/about', label: 'About' },
  ];

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  const resolvedLogoSrc = logoUrl && logoUrl !== '/logo.png' ? logoUrl : '';

  return (
    <>
      <header className="sticky top-0 z-50 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/90 transition-colors">
      <nav className="max-w-7xl mx-auto min-h-[4.5rem] py-2 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sm:gap-6">
        {/* Zone 1: Brand Lockup */}
        <Link
          to="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5 sm:gap-3 shrink-0 group"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center overflow-hidden border border-slate-800 dark:border-slate-700 shadow-sm shrink-0">
            {resolvedLogoSrc && !logoError ? (
              <img
                src={resolvedLogoSrc}
                alt="Unknown Of Physics"
                className="w-full h-full object-cover"
                onError={() => setLogoError(true)}
              />
            ) : (
              <span className="flex items-center justify-center font-extrabold text-sm tracking-tight text-white">
                UP
              </span>
            )}
          </div>
          <span className="text-base sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            Unknown Of Physics
          </span>
        </Link>

        {/* Zone 2: Primary Navigation (Desktop) */}
        <div className="hidden md:flex items-center gap-1 lg:gap-2">
          {navLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={`px-3 py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors relative ${
                isActive(link.to)
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {link.label}
              {isActive(link.to) && (
                <span className="absolute left-3 right-3 -bottom-[1px] h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full" />
              )}
            </Link>
          ))}
          {user && (
            <Link
              to="/dashboard/courses"
              className={`px-3 py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors relative ${
                isActive('/dashboard/courses')
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              My Courses
              {isActive('/dashboard/courses') && (
                <span className="absolute left-3 right-3 -bottom-[1px] h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full" />
              )}
            </Link>
          )}
          {isAdmin && (
            <Link
              to="/admin"
              className={`px-3 py-2 text-sm font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                isActive('/admin')
                  ? 'text-indigo-700 dark:text-indigo-300'
                  : 'text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-200'
              }`}
            >
              <LayoutDashboard className="w-4 h-4" />
              Admin
            </Link>
          )}
        </div>

        {/* Zone 3: Theme Switcher + Auth & Account Controls */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <div className="hidden lg:block">
            <ThemeSwitcher compact />
          </div>

          {user && <NotificationBell userId={user.id} variant="navbar" />}

          {user ? (
            <div className="hidden md:flex items-center gap-2">
              <Link
                to="/profile"
                className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-slate-50/60 dark:bg-slate-900 hover:bg-slate-100/80 dark:hover:bg-slate-800 transition-colors"
              >
                <img
                  src={photoURL}
                  alt={displayName || 'User'}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                      displayName || 'User'
                    )}`;
                  }}
                  className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 object-cover bg-white"
                />
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 max-w-[110px] truncate">
                  {displayName}
                </span>
              </Link>
              <button
                onClick={() => signOut()}
                className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                <span>Logout</span>
              </button>
            </div>
          ) : (
            <div className="hidden md:flex items-center gap-2">
              <button
                onClick={() => setIsAuthOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>Log In</span>
              </button>
              <button
                onClick={() => setIsAuthOpen(true)}
                className="px-4 py-2 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
              >
                Get Started
              </button>
            </div>
          )}

          {/* Mobile Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </nav>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              থিম / Background
            </span>
            <ThemeSwitcher />
          </div>

          <div className="flex flex-col space-y-1">
            {navLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setMobileOpen(false)}
                className={`px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  isActive(link.to)
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-900'
                }`}
              >
                {link.label}
              </Link>
            ))}
            {user && (
              <>
                <Link
                  to="/dashboard/courses"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-900 flex items-center gap-2"
                >
                  <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  My Courses
                </Link>
                <Link
                  to="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-900 flex items-center gap-2"
                >
                  <UserIcon className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  My Profile ({displayName})
                </Link>
              </>
            )}
            {isAdmin && (
              <Link
                to="/admin"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 rounded-xl text-sm font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 flex items-center gap-2"
              >
                <LayoutDashboard className="w-4 h-4" />
                Admin Panel
              </Link>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2">
            {user ? (
              <button
                onClick={() => {
                  setMobileOpen(false);
                  signOut();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            ) : (
              <>
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    setIsAuthOpen(true);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-sm font-semibold"
                >
                  Log In
                </button>
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    setIsAuthOpen(true);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-sm font-semibold"
                >
                  Get Started
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <StudentAuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />
    </header>
    <DailyIslamicMotivationBanner />
    </>
  );
}
