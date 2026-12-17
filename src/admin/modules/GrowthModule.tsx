import React, { useState, useEffect } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  Rocket,
  Gift,
  Users,
  Dices,
  Calendar,
  Trophy,
  Save,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  Percent,
  Coins,
  ShieldCheck,
  Plus,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { StatCard } from '../components/ui/StatCard';
import { growthService, DEFAULT_GROWTH_CONFIG } from '../../services/growthService';
import { dataService } from '../../services/dataService';
import type { GrowthConfig, WheelSlice } from '../../types/growth';
import { formatCore } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';

interface GrowthModuleProps {
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const GrowthModule: React.FC<GrowthModuleProps> = ({ onShowToast }) => {
  const { t, language, formatCurrency } = useLanguage();
  const [config, setConfig] = useState<GrowthConfig>(() => growthService.getConfig());
  const [activeTab, setActiveTab] = useState<'welcome' | 'referral' | 'wheel' | 'checkin' | 'leaderboard'>('welcome');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    // Ensure fresh server config is pulled on mount
    dataService.syncWithCloudflareKV();
    const handleUpdate = (e?: any) => {
      const cfg = e?.detail || growthService.getConfig();
      if (cfg) setConfig(cfg);
    };
    window.addEventListener('pine_growth_config_updated', handleUpdate);
    return () => {
      window.removeEventListener('pine_growth_config_updated', handleUpdate);
    };
  }, []);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const saved = growthService.saveConfig(config);
      await dataService.pushToCloudflareKV('pine_growth_config_v1', saved);
      onShowToast(
        t('admGrowthExt.grwSaveSuccessTitle'),
        t('admGrowthExt.grwSaveSuccessDesc'),
        'success'
      );
    } catch {
      onShowToast(t('admGrowthExt.grwErrTitle'), t('admGrowthExt.grwSaveErrDesc'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    if (await appConfirm(t('admGrowthExt.grwConfirmReset'), { tone: 'danger' })) {
      setConfig(DEFAULT_GROWTH_CONFIG);
      const saved = growthService.saveConfig(DEFAULT_GROWTH_CONFIG);
      await dataService.pushToCloudflareKV('pine_growth_config_v1', saved);
      onShowToast(t('admGrowthExt.grwResetSuccessTitle'), t('admGrowthExt.grwResetSuccessDesc'), 'info');
    }
  };

  const updateSlice = (index: number, field: keyof WheelSlice, value: any) => {
    const updatedSlices = [...config.slices];
    updatedSlices[index] = { ...updatedSlices[index], [field]: value };
    setConfig({ ...config, slices: updatedSlices });
  };

  return (
    <div className="space-y-6 animate-fade-in text-xs">
      {/* Module Header & Top KPI */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 rounded-3xl bg-gradient-to-r from-amber-500/10 via-rose-500/10 to-indigo-500/10 border border-border/80 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-500 border border-amber-500/30 flex items-center justify-center shadow-sm shrink-0">
            <Rocket className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-heading font-extrabold text-xl text-slate-900 dark:text-white">
                {t('admGrowthExt.grwTitle')}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                  config.isEnabled
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                }`}
              >
                {config.isEnabled ? t('admGrowthExt.grwStatusOn') : t('admGrowthExt.grwStatusOff')}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-400 text-xs mt-0.5">
              {t('admGrowthExt.grwSubtitle')}
            </p>
          </div>
        </div>

        {/* Master Control & Action Buttons */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer shadow-sm">
            <input
              type="checkbox"
              checked={config.isEnabled}
              onChange={(e) => setConfig({ ...config, isEnabled: e.target.checked })}
              className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
            />
            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">{t('admGrowthExt.grwEnableSystem')}</span>
          </label>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 transition-all cursor-pointer"
            title={t('admGrowthExt.grwResetTitle')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? t('admGrowthExt.grwSavingBtn') : t('admGrowthExt.grwSaveBtn')}</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard
          title={t('admGrowthExt.grwKpiWelcomeTitle')}
          value={formatCore(config.welcomeBonusCore, language)}
          icon={Gift}
          color="amber"
          subtext={t('admGrowthExt.grwKpiWelcomeSub', { count: config.welcomeBonusSpins })}
        />
        <StatCard
          title={t('admGrowthExt.grwKpiRefTitle')}
          value={`${config.referralCommissionPercent}%`}
          icon={Users}
          color="emerald"
          subtext={t('admGrowthExt.grwKpiRefSub')}
        />
        <StatCard
          title={t('admGrowthExt.grwKpiFirstDepTitle')}
          value={`+${config.firstDepositBonusPercent}%`}
          icon={Percent}
          color="indigo"
          subtext={t('admGrowthExt.grwKpiFirstDepSub')}
        />
        <StatCard
          title={t('admGrowthExt.grwKpiWheelTitle')}
          value={t('admGrowthExt.grwKpiWheelVal', { count: config.slices.length })}
          icon={Dices}
          color="rose"
          subtext={t('admGrowthExt.grwKpiWheelSub', { count: config.dailyFreeSpins })}
        />
      </div>

      {/* Sub-tab Navigation */}
      <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveTab('welcome')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'welcome'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Gift className="w-3.5 h-3.5" />
          <span>{t('admGrowthExt.grwTabWelcome')}</span>
        </button>

        <button
          onClick={() => setActiveTab('referral')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'referral'
              ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>{t('admGrowthExt.grwTabReferral')}</span>
        </button>

        <button
          onClick={() => setActiveTab('wheel')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'wheel'
              ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Dices className="w-3.5 h-3.5" />
          <span>{t('admGrowthExt.grwTabWheel')}</span>
        </button>

        <button
          onClick={() => setActiveTab('checkin')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'checkin'
              ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>{t('admGrowthExt.grwTabCheckin')}</span>
        </button>

        <button
          onClick={() => setActiveTab('leaderboard')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'leaderboard'
              ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Trophy className="w-3.5 h-3.5" />
          <span>{t('admGrowthExt.grwTabLeaderboard')}</span>
        </button>
      </div>

      {/* Tab 1: Quà Tân Thủ & Ưu Đãi Nạp Đầu */}
      {activeTab === 'welcome' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Section 1: Gói Quà Tân Thủ */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-amber-500" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('admGrowthExt.grwWelcomeHeading')}</h3>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.welcomeBonusEnabled}
                  onChange={(e) => setConfig({ ...config, welcomeBonusEnabled: e.target.checked })}
                  className="w-4 h-4 text-indigo-600 rounded cursor-pointer"
                />
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{t('admGrowthExt.grwEnableLabel')}</span>
              </label>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwWelcomeCoreLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={config.welcomeBonusCore}
                  onChange={(e) => setConfig({ ...config, welcomeBonusCore: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  {t('admGrowthExt.grwWelcomeCoreHint', { amount: formatCore(config.welcomeBonusCore, language) })}
                </span>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwWelcomeSpinsLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={config.welcomeBonusSpins}
                  onChange={(e) => setConfig({ ...config, welcomeBonusSpins: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Ưu Đãi Nạp Đầu (First Deposit Bonus) */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Percent className="w-4 h-4 text-indigo-500" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('admGrowthExt.grwFirstDepHeading')}</h3>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.firstDepositBonusEnabled}
                  onChange={(e) => setConfig({ ...config, firstDepositBonusEnabled: e.target.checked })}
                  className="w-4 h-4 text-indigo-600 rounded cursor-pointer"
                />
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{t('admGrowthExt.grwEnableLabel')}</span>
              </label>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwFirstDepPctLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={config.firstDepositBonusPercent}
                    onChange={(e) =>
                      setConfig({ ...config, firstDepositBonusPercent: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                  <span className="font-bold text-slate-500">%</span>
                </div>
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  {t('admGrowthExt.grwFirstDepExample', {
                    deposit: formatCurrency(100000),
                    receive: formatCore(Math.round(100000 * (1 + (config.firstDepositBonusPercent || 0) / 100)), language),
                    percent: config.firstDepositBonusPercent,
                  })}
                </span>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwFirstDepVipCodeLabel')}
                </label>
                <input
                  type="text"
                  value={config.firstDepositVipCode || ''}
                  onChange={(e) => setConfig({ ...config, firstDepositVipCode: e.target.value })}
                  placeholder={t('admGrowthExt.grwFirstDepVipCodePlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Mời Bạn & Hoa Hồng (Referral & Commissions) */}
      {activeTab === 'referral' && (
        <div className="space-y-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-500" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('admGrowthExt.grwRefHeading')}</h3>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.referralEnabled}
                  onChange={(e) => setConfig({ ...config, referralEnabled: e.target.checked })}
                  className="w-4 h-4 text-emerald-600 rounded cursor-pointer"
                />
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{t('admGrowthExt.grwEnableLabel')}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwRefCommLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={config.referralCommissionPercent}
                  onChange={(e) =>
                    setConfig({ ...config, referralCommissionPercent: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[10px] text-slate-400 block mt-0.5">{t('admGrowthExt.grwRefCommHint')}</span>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwRefereeBonusLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={config.refereeBonusCore}
                  onChange={(e) =>
                    setConfig({ ...config, refereeBonusCore: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[10px] text-slate-400 block mt-0.5">{t('admGrowthExt.grwRefereeBonusHint')}</span>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwReferrerBonusLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={config.referrerBonusCore}
                  onChange={(e) =>
                    setConfig({ ...config, referrerBonusCore: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[10px] text-slate-400 block mt-0.5">{t('admGrowthExt.grwReferrerBonusHint')}</span>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwReferrerSpinsLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  max="5"
                  value={config.referrerBonusSpins}
                  onChange={(e) =>
                    setConfig({ ...config, referrerBonusSpins: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[10px] text-slate-400 block mt-0.5">{t('admGrowthExt.grwReferrerSpinsHint')}</span>
              </div>
            </div>
          </div>

          {/* Mốc Giới Thiệu (Milestones) */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 shadow-sm">
            <span className="font-bold text-slate-900 dark:text-white text-sm block">
              {t('admGrowthExt.grwMilestonesHeading')}
            </span>
            <div className="space-y-2">
              {config.milestones.map((ms, idx) => (
                <div
                  key={ms.id}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 items-center"
                >
                  <div>
                    <span className="text-[10px] text-slate-400 block">{t('admGrowthExt.grwMilestoneReqLabel')}</span>
                    <input
                      type="number"
                      min="1"
                      value={ms.requiredInvites}
                      onChange={(e) => {
                        const updated = [...config.milestones];
                        updated[idx].requiredInvites = Number(e.target.value) || 1;
                        setConfig({ ...config, milestones: updated });
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <span className="text-[10px] text-slate-400 block">{t('admGrowthExt.grwMilestoneTitleLabel')}</span>
                    <input
                      type="text"
                      value={ms.title}
                      onChange={(e) => {
                        const updated = [...config.milestones];
                        updated[idx].title = e.target.value;
                        setConfig({ ...config, milestones: updated });
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
                    />
                  </div>

                  <div>
                    <span className="text-[10px] text-slate-400 block">{t('admGrowthExt.grwMilestoneValLabel')}</span>
                    <input
                      type="text"
                      value={String(ms.rewardValue)}
                      onChange={(e) => {
                        const updated = [...config.milestones];
                        updated[idx].rewardValue = e.target.value;
                        setConfig({ ...config, milestones: updated });
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-emerald-500"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Vòng Quay May Mắn (Lucky Wheel Gamification) */}
      {activeTab === 'wheel' && (
        <div className="space-y-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Dices className="w-4 h-4 text-amber-500" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('admGrowthExt.grwWheelHeading')}</h3>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.wheelEnabled}
                  onChange={(e) => setConfig({ ...config, wheelEnabled: e.target.checked })}
                  className="w-4 h-4 text-amber-600 rounded cursor-pointer"
                />
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{t('admGrowthExt.grwEnableLabel')}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwDailyFreeSpinsLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={config.dailyFreeSpins}
                  onChange={(e) => setConfig({ ...config, dailyFreeSpins: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admGrowthExt.grwExtraSpinCostLabel')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={config.costPerSpinCore}
                  onChange={(e) => setConfig({ ...config, costPerSpinCore: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Slices Table */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 shadow-sm">
            <span className="font-bold text-slate-900 dark:text-white text-sm block">
              {t('admGrowthExt.grwWheelSlicesHeading')}
            </span>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
                    <th className="pb-2">{t('admGrowthExt.grwColSlot')}</th>
                    <th className="pb-2">{t('admGrowthExt.grwColPrize')}</th>
                    <th className="pb-2">{t('admGrowthExt.grwColType')}</th>
                    <th className="pb-2">{t('admGrowthExt.grwColVal')}</th>
                    <th className="pb-2">{t('admGrowthExt.grwColColor')}</th>
                    <th className="pb-2 text-right">{t('admGrowthExt.grwColRate')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {config.slices.map((slice, i) => (
                    <tr key={slice.id} className="text-xs">
                      <td className="py-2.5 font-bold font-mono text-slate-400">#{i + 1}</td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="text"
                          value={slice.label}
                          onChange={(e) => updateSlice(i, 'label', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold"
                        />
                      </td>
                      <td className="py-2.5 pr-2">
                        <select
                          value={slice.type}
                          onChange={(e) => updateSlice(i, 'type', e.target.value)}
                          className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                        >
                          <option value="CORE">{t('admGrowthExt.grwSliceOptCore')}</option>
                          <option value="SPIN">{t('admGrowthExt.grwSliceOptSpin')}</option>
                          <option value="VOUCHER">{t('admGrowthExt.grwSliceOptVoucher')}</option>
                          <option value="GIFTCODE">{t('admGrowthExt.grwSliceOptGiftcode')}</option>
                          <option value="EMPTY">{t('admGrowthExt.grwSliceOptEmpty')}</option>
                        </select>
                      </td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="text"
                          value={String(slice.value)}
                          onChange={(e) => updateSlice(i, 'value', isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                        />
                      </td>
                      <td className="py-2.5 pr-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="color"
                            value={slice.color}
                            onChange={(e) => updateSlice(i, 'color', e.target.value)}
                            className="w-7 h-7 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                          />
                          <span className="font-mono text-[10px] text-slate-400">{slice.color}</span>
                        </div>
                      </td>
                      <td className="py-2.5 text-right pl-2">
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={slice.probability}
                          onChange={(e) => updateSlice(i, 'probability', Number(e.target.value) || 1)}
                          className="w-16 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs font-bold text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Điểm Danh 7 Ngày (Daily Check-in Streak) */}
      {activeTab === 'checkin' && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-purple-500" />
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('admGrowthExt.grwCheckinHeading')}</h3>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.checkInEnabled}
                onChange={(e) => setConfig({ ...config, checkInEnabled: e.target.checked })}
                className="w-4 h-4 text-purple-600 rounded cursor-pointer"
              />
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{t('admGrowthExt.grwEnableLabel')}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {config.dailyRewards.map((reward, i) => (
              <div
                key={reward.day}
                className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-white">{t('admGrowthExt.grwDayLabel', { day: reward.day })}</span>
                  {reward.highlight && (
                    <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950">
                      {t('admGrowthExt.grwJackpotBadge')}
                    </span>
                  )}
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 block">{t('admGrowthExt.grwCoreRewardLabel')}</span>
                  <input
                    type="number"
                    min="0"
                    step="500"
                    value={reward.core}
                    onChange={(e) => {
                      const updated = [...config.dailyRewards];
                      updated[i].core = Number(e.target.value) || 0;
                      setConfig({ ...config, dailyRewards: updated });
                    }}
                    className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-amber-500"
                  />
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 block">{t('admGrowthExt.grwBonusSpinsLabel')}</span>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    value={reward.spins}
                    onChange={(e) => {
                      const updated = [...config.dailyRewards];
                      updated[i].spins = Number(e.target.value) || 0;
                      setConfig({ ...config, dailyRewards: updated });
                    }}
                    className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 5: Bảng Xếp Hạng Đua Top (Leaderboard Contests) */}
      {activeTab === 'leaderboard' && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-rose-500" />
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('admGrowthExt.grwLeaderboardHeading')}</h3>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.leaderboardEnabled}
                onChange={(e) => setConfig({ ...config, leaderboardEnabled: e.target.checked })}
                className="w-4 h-4 text-rose-600 rounded cursor-pointer"
              />
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{t('admGrowthExt.grwEnableLabel')}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('admGrowthExt.grwLeaderboardTitleLabel')}
              </label>
              <input
                type="text"
                value={config.leaderboardTitle}
                onChange={(e) => setConfig({ ...config, leaderboardTitle: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('admGrowthExt.grwLeaderboardPeriodLabel')}
              </label>
              <select
                value={config.leaderboardPeriod}
                onChange={(e) => setConfig({ ...config, leaderboardPeriod: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs"
              >
                <option value="weekly">{t('admGrowthExt.grwPeriodWeekly')}</option>
                <option value="monthly">{t('admGrowthExt.grwPeriodMonthly')}</option>
              </select>
            </div>
          </div>

          {/* Cơ cấu giải thưởng */}
          <div className="space-y-2 pt-2">
            <span className="font-bold text-slate-900 dark:text-white text-xs block">
              {t('admGrowthExt.grwPrizesHeading')}
            </span>
            <div className="space-y-2">
              {config.leaderboardPrizes.map((pz, idx) => (
                <div
                  key={pz.rank}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 items-center"
                >
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {t('admGrowthExt.grwRankLabel', {
                      rank: pz.rank,
                      title: pz.rank === 1 ? t('admGrowthExt.grwRank1') : pz.rank === 2 ? t('admGrowthExt.grwRank2') : t('admGrowthExt.grwRank3'),
                    })}
                  </span>
                  <input
                    type="text"
                    value={pz.prize}
                    onChange={(e) => {
                      const updated = [...config.leaderboardPrizes];
                      updated[idx].prize = e.target.value;
                      setConfig({ ...config, leaderboardPrizes: updated });
                    }}
                    placeholder={t('admGrowthExt.grwPrizeDescPlaceholder')}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium"
                  />
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">Core:</span>
                    <input
                      type="number"
                      min="0"
                      step="10000"
                      value={pz.coreReward}
                      onChange={(e) => {
                        const updated = [...config.leaderboardPrizes];
                        updated[idx].coreReward = Number(e.target.value) || 0;
                        setConfig({ ...config, leaderboardPrizes: updated });
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-amber-500"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
