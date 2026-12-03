import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { ThemePreference, useTheme } from './ThemeProvider';

interface ThemeSwitcherProps {
  compact?: boolean;
}

const OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  bnLabel: string;
  icon: typeof Monitor;
}> = [
  { id: 'system', label: 'System', bnLabel: 'সিস্টেম', icon: Monitor },
  { id: 'light', label: 'Light', bnLabel: 'লাইট', icon: Sun },
  { id: 'dark', label: 'Dark', bnLabel: 'ডার্ক', icon: Moon },
];

export default function ThemeSwitcher({ compact = false }: ThemeSwitcherProps) {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="group"
      aria-label="Theme preference"
      className={`inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-900/90 p-0.5 ${
        compact ? 'gap-0.5' : 'gap-1'
      }`}
    >
      {OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => setTheme(opt.id)}
            aria-pressed={active}
            title={`${opt.label} (${opt.bnLabel})`}
            className={`inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
              compact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
            } ${
              active
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {!compact && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
