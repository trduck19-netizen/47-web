import React, { useState, useEffect } from 'react';
import {
  Send,
  Users,
  Bell,
  Sparkles,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  Terminal,
  Zap,
  Gift,
  ArrowRight,
  MessageSquare,
} from 'lucide-react';
import { telegramService, TelegramPublicConfig } from '../services/telegramService';
import { authService } from '../services/authService';
import { dataService } from '../services/dataService';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';

interface TelegramViewProps {
  onOpenAuth?: () => void;
  onOpenProfile?: () => void;
  onBackToHome?: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const TelegramView: React.FC<TelegramViewProps> = ({
  onOpenAuth,
  onOpenProfile,
  onBackToHome,
  onShowToast,
}) => {
  const { t } = useLanguage();
  const [config, setConfig] = useState<TelegramPublicConfig>({
    enabled: false,
    bot_username: null,
    group_link: null,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isLinking, setIsLinking] = useState(false);

  useEffect(() => {
    let mounted = true;
    telegramService.getConfig().then((cfg) => {
      if (mounted) {
        setConfig(cfg);
        setIsLoading(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleLinkBot = async () => {
    const currentUser = dataService.getCurrentUser();
    if (!currentUser) {
      if (onShowToast) {
        onShowToast(
          t('sfModulesExt.tg_loginRequiredTitle'),
          t('sfModulesExt.tg_loginRequiredMsg'),
          'info'
        );
      }
      if (onOpenAuth) onOpenAuth();
      return;
    }

    const token = authService.getAuthToken();
    if (!token) {
      if (onOpenProfile) onOpenProfile();
      return;
    }

    setIsLinking(true);
    const res = await telegramService.generateLinkToken(token);
    setIsLinking(false);

    if (res.success && res.link_url) {
      window.open(res.link_url, '_blank', 'noopener,noreferrer');
    } else {
      if (config.bot_username) {
        window.open(`https://t.me/${config.bot_username}`, '_blank', 'noopener,noreferrer');
      } else if (onShowToast) {
        onShowToast(
          t('sfModulesExt.tg_linkErrorTitle'),
          res.error || t('sfModulesExt.tg_linkErrorMsg'),
          'error'
        );
      }
    }
  };

  const { brand } = useBrand();
  const groupUrl = [config.group_link, brand.telegramUrl]
    .map((u) => String(u || '').trim())
    .find((u) => Boolean(u) && !/webcodegame_vn/i.test(u)) || '';
  const botUrl = config.bot_username ? `https://t.me/${config.bot_username}` : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-10 px-4 sm:px-6 lg:px-8 animate-in fade-in duration-300">
      <div className="max-w-4xl mx-auto space-y-10">
        {/* Banner Hero */}
        <div className="relative overflow-hidden rounded-3xl border border-sky-500/30 bg-gradient-to-b from-sky-950/40 via-slate-900/80 to-slate-950 p-6 sm:p-10 text-center shadow-2xl backdrop-blur-md">
          <div className="absolute -top-24 -left-24 w-72 h-72 bg-sky-500/15 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -right-24 w-72 h-72 bg-blue-500/15 rounded-full blur-3xl pointer-events-none" />

          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-400 text-xs sm:text-sm font-bold mb-4 shadow-sm">
            <Send className="w-4 h-4 text-sky-400 animate-pulse" />
            <span>{t('sfModulesExt.tg_heroBadge')}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight">
            {t('sfModulesExt.tg_heroTitle', { brand: brand.brandName })}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 max-w-2xl mx-auto mt-3 leading-relaxed font-normal">
            {t('sfModulesExt.tg_heroDesc')}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 mt-8">
            {groupUrl && (
              <a
                href={groupUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-slate-950 font-black text-sm transition-all shadow-lg shadow-sky-500/25 hover:scale-[1.02] active:scale-[0.98]"
              >
                <Users className="w-5 h-5 text-slate-950" />
                <span>{t('sfModulesExt.tg_joinGroupBtn')}</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            )}

            <button
              onClick={handleLinkBot}
              disabled={isLinking}
              className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-2xl bg-slate-900/90 hover:bg-slate-850 text-sky-400 hover:text-sky-300 border border-sky-500/30 hover:border-sky-500/50 font-bold text-sm transition-all shadow-md hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
            >
              <Bell className="w-5 h-5" />
              <span>{isLinking ? t('sfModulesExt.tg_linkingBtn') : t('sfModulesExt.tg_linkBotBtn')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 3 Core Activity Pillars (Section 3.1) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Column 1: Telegram Community Group */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 sm:p-8 space-y-4 shadow-lg backdrop-blur-sm relative overflow-hidden">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">{t('sfModulesExt.tg_col1Title')}</h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('sfModulesExt.tg_col1Desc')}
            </p>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{t('sfModulesExt.tg_col1Feat1')}</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{t('sfModulesExt.tg_col1Feat2')}</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{t('sfModulesExt.tg_col1Feat3')}</span>
              </li>
            </ul>
          </div>

          {/* Column 2: Personal Alert Bot */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 sm:p-8 space-y-4 shadow-lg backdrop-blur-sm relative overflow-hidden">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
              <Bell className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">{t('sfModulesExt.tg_col2Title')}</h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('sfModulesExt.tg_col2Desc')}
            </p>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>{t('sfModulesExt.tg_col2Feat1')}</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>{t('sfModulesExt.tg_col2Feat2')}</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>{t('sfModulesExt.tg_col2Feat3')}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Column 3: Bot Command Reference */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 sm:p-8 space-y-6 shadow-lg backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{t('sfModulesExt.tg_cmdTitle')}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">{t('sfModulesExt.tg_cmdSubtitle')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/80 space-y-1">
              <div className="font-mono text-sm font-bold text-sky-500 dark:text-sky-400">/theodoi &lt;slug-game&gt;</div>
              <div className="text-xs text-slate-700 dark:text-slate-300">{t('sfModulesExt.tg_cmdFollowDesc')}</div>
              <div className="text-[11px] text-slate-500 font-mono">{t('sfModulesExt.tg_cmdFollowExample')}</div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/80 space-y-1">
              <div className="font-mono text-sm font-bold text-sky-500 dark:text-sky-400">/huytheodoi &lt;slug-game&gt;</div>
              <div className="text-xs text-slate-700 dark:text-slate-300">{t('sfModulesExt.tg_cmdUnfollowDesc')}</div>
              <div className="text-[11px] text-slate-500 font-mono">{t('sfModulesExt.tg_cmdUnfollowExample')}</div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/80 space-y-1">
              <div className="font-mono text-sm font-bold text-sky-500 dark:text-sky-400">/danhsach</div>
              <div className="text-xs text-slate-700 dark:text-slate-300">{t('sfModulesExt.tg_cmdListDesc')}</div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/80 space-y-1">
              <div className="font-mono text-sm font-bold text-sky-500 dark:text-sky-400">/dung</div>
              <div className="text-xs text-slate-700 dark:text-slate-300">{t('sfModulesExt.tg_cmdStopDesc')}</div>
            </div>
          </div>
        </div>

        {/* Privacy & Security Commitment Footer */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{t('sfModulesExt.tg_privacyPromise', { brand: brand.brandName })}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (onBackToHome) {
                onBackToHome();
              } else {
                window.history.pushState(null, '', '/');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-sky-500 dark:text-sky-400 hover:text-sky-600 dark:hover:text-sky-300 font-bold transition-colors shrink-0 cursor-pointer"
          >
            {t('sfModulesExt.tg_backToHome')}
          </button>
        </div>
      </div>
    </div>
  );
};
