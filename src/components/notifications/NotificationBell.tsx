import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BookOpen,
  CalendarDays,
  CheckCheck,
  ClipboardCheck,
  Megaphone,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export interface NotificationItem {
  id: string;
  type: 'NEW_CLASS' | 'LIVE_EXAM' | 'ROUTINE' | 'ANNOUNCEMENT';
  title: string;
  message: string;
  courseId?: string;
  link?: string;
  createdAt: string;
  isRead: boolean;
}

interface NotificationBellProps {
  userId?: string;
  variant?: 'navbar' | 'profile';
}

function formatRelativeBn(iso: string): string {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.max(0, Math.floor(diffMs / 60000));
    if (mins < 1) return 'এইমাত্র';
    if (mins < 60) return `${mins} মিনিট আগে`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} ঘণ্টা আগে`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days} দিন আগে`;
    return new Date(iso).toLocaleDateString('bn-BD', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export default function NotificationBell({
  userId,
  variant = 'navbar',
}: NotificationBellProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(
        `/api/notifications?userId=${encodeURIComponent(userId)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = await res.json();
        const rawList = Array.isArray(data.notifications) ? data.notifications : [];
        const normalized: NotificationItem[] = rawList.map((n: any) => ({
          id: String(n.id),
          type: n.type || 'ANNOUNCEMENT',
          title: String(n.title || ''),
          message: String(n.message || ''),
          courseId: n.courseId,
          link: n.link,
          createdAt: String(n.createdAt || new Date().toISOString()),
          isRead: Boolean(n.isRead ?? n.read),
        }));
        setNotifications(normalized);
        setUnreadCount(Number(data.unreadCount ?? normalized.filter((n) => !n.isRead).length));
      }
    } catch {
      // keep existing notifications on transient errors
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    fetchNotifications().finally(() => setLoading(false));

    const timer = setInterval(fetchNotifications, 25000);
    const onFocus = () => fetchNotifications();
    window.addEventListener('focus', onFocus);

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [userId, fetchNotifications]);

  const updatePanelCoords = useCallback(() => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const top = Math.round(rect.bottom + 8);
    const right = Math.max(12, Math.round(window.innerWidth - rect.right));
    setPanelPos({ top, right });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePanelCoords();
    window.addEventListener('resize', updatePanelCoords);
    window.addEventListener('scroll', updatePanelCoords, true);
    return () => {
      window.removeEventListener('resize', updatePanelCoords);
      window.removeEventListener('scroll', updatePanelCoords, true);
    };
  }, [open, updatePanelCoords]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!userId) return null;

  const markAsRead = async (ids?: string[]) => {
    try {
      const res = await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          ids,
          all: !ids,
        }),
      });
      if (res.ok) {
        if (!ids) {
          setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
          setUnreadCount(0);
        } else {
          const idSet = new Set(ids);
          setNotifications((prev) => {
            const next = prev.map((n) =>
              idSet.has(n.id) ? { ...n, isRead: true } : n
            );
            setUnreadCount(next.filter((n) => !n.isRead).length);
            return next;
          });
        }
      }
    } catch {
      // ignore
    }
  };

  const handleNotificationClick = async (item: NotificationItem) => {
    if (!item.isRead) {
      await markAsRead([item.id]);
    }
    setOpen(false);
    if (item.type === 'LIVE_EXAM') {
      if (item.link && item.link.includes('tab=exams')) {
        navigate(item.link);
        return;
      }
      if (item.courseId) {
        navigate(`/dashboard/courses/${encodeURIComponent(item.courseId)}?tab=exams`);
        return;
      }
      if (item.link && item.link.startsWith('/course/')) {
        const cid = item.link.replace(/^\/course\//, '').split(/[?#]/)[0];
        navigate(`/dashboard/courses/${encodeURIComponent(cid)}?tab=exams`);
        return;
      }
    }
    if (item.link) {
      navigate(item.link);
    }
  };

  const renderIcon = (type: NotificationItem['type']) => {
    switch (type) {
      case 'NEW_CLASS':
        return <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'LIVE_EXAM':
        return <ClipboardCheck className="w-4 h-4 text-rose-600 dark:text-rose-400" />;
      case 'ROUTINE':
        return <CalendarDays className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      default:
        return <Megaphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    }
  };

  const typeLabel = (type: NotificationItem['type']) => {
    switch (type) {
      case 'NEW_CLASS':
        return 'নতুন ক্লাস';
      case 'LIVE_EXAM':
        return 'লাইভ পরীক্ষা';
      case 'ROUTINE':
        return 'নতুন রুটিন';
      default:
        return 'নোটিশ';
    }
  };

  const dropdownPortal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Student notifications"
            style={
              typeof window !== 'undefined' && window.innerWidth >= 640 && panelPos
                ? { top: `${panelPos.top}px`, right: `${panelPos.right}px` }
                : { top: `${Math.max(68, panelPos?.top || 68)}px`, left: '12px', right: '12px' }
            }
            className="fixed sm:w-96 max-h-[75vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl z-[9999] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  নোটিফিকেশন
                  {unreadCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px] font-black tabular-nums">
                      {unreadCount} নতুন
                    </span>
                  )}
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markAsRead()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 text-[10px] font-bold hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    সব পঠিত
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Close notifications"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {loading && notifications.length === 0 ? (
                <div className="p-8 text-center text-xs font-bold text-slate-400">
                  লোড হচ্ছে...
                </div>
              ) : notifications.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Bell className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    এখনো কোনো নোটিফিকেশন আসেনি। নতুন ক্লাস বা লাইভ পরীক্ষা শুরু হলে এখানে নোটিফিকেশন দেখতে পাবেন।
                  </p>
                </div>
              ) : (
                notifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNotificationClick(item)}
                    className={`w-full text-left px-5 py-4 flex items-start gap-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                      !item.isRead ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                      {renderIcon(item.type)}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400">
                          {typeLabel(item.type)}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-400 tabular-nums shrink-0">
                          {formatRelativeBn(item.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                        {item.message}
                      </p>
                    </div>
                    {!item.isRead && (
                      <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 mt-2" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const next = !open;
          setOpen(next);
          if (next) {
            updatePanelCoords();
            fetchNotifications();
          }
        }}
        aria-expanded={open}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        className={
          variant === 'profile'
            ? 'relative inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 transition-colors shadow-sm text-xs font-extrabold cursor-pointer'
            : 'relative p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer flex items-center gap-1'
        }
      >
        <Bell className={variant === 'profile' ? 'w-4 h-4 text-blue-600 dark:text-blue-400' : 'w-4 h-4'} />
        {variant === 'profile' && <span>Notifications</span>}
        {unreadCount > 0 && (
          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center leading-none tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {dropdownPortal}
    </div>
  );
}
