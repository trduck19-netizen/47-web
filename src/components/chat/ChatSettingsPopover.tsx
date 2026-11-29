import React, { useEffect, useRef, useState } from 'react';
import { BellRing, Settings, Volume2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  playChatNotificationChime,
  useChatNotificationSettings,
} from '../../hooks/useAdaptiveMessaging';

export const ChatSettingsPopover: React.FC = () => {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [settings, updateSettings] = useChatNotificationSettings();
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`p-2 rounded-xl border text-slate-600 dark:text-slate-300 transition cursor-pointer ${
          open
            ? 'bg-orange-50 dark:bg-orange-500/15 border-orange-300 dark:border-orange-500/40 text-[#ee4d2d] dark:text-orange-300'
            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
        }`}
        aria-label={t('messaging.settingsTitle')}
        aria-expanded={open}
        title={t('messaging.settingsTitle')}
      >
        <Settings className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('messaging.settingsTitle')}
          className="absolute right-0 top-full mt-2 w-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-3.5 z-50 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <Settings className="w-4 h-4 text-[#ee4d2d] shrink-0" />
              <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                {t('messaging.settingsTitle')}
              </span>
            </div>
          </div>

          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>{t('messaging.settingSoundLabel')}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {t('messaging.settingSoundDesc')}
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => {
                const nextVal = e.target.checked;
                updateSettings({ soundEnabled: nextVal });
                if (nextVal) playChatNotificationChime(true);
              }}
              className="mt-0.5 h-4 w-4 rounded accent-[#ee4d2d] cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>{t('messaging.settingTabBadgeLabel')}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {t('messaging.settingTabBadgeDesc')}
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.tabBadgeEnabled}
              onChange={(e) => updateSettings({ tabBadgeEnabled: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded accent-[#ee4d2d] cursor-pointer shrink-0"
            />
          </label>

          <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              onClick={() => playChatNotificationChime(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition"
            >
              <Volume2 className="w-3 h-3 text-[#ee4d2d]" />
              <span>{t('messaging.testSoundBtn')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
