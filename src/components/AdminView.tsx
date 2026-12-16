import React, { useState } from 'react';
import {
  ShieldAlert,
  Gamepad2,
  Gift,
  ShoppingBag,
  PlusCircle,
  Trash2,
  Server,
  Activity,
  Sparkles,
} from 'lucide-react';
import { dataService } from '../services/dataService';
import type { GiveawayCampaign, StoreProduct } from '../types/game';
import { useLanguage } from '../context/LanguageContext';
import { getActiveBrandIdentity } from '../utils/brandRuntime';

interface AdminViewProps {
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  onSelectGame?: (game: any) => void;
}

export const AdminView: React.FC<AdminViewProps> = ({
  onShowToast,
}) => {
  const { t, formatCurrency, formatNumber } = useLanguage();
  const [activeTab, setActiveTab] = useState<'overview' | 'games' | 'giveaways' | 'store'>('overview');
  const [giveaways, setGiveaways] = useState<GiveawayCampaign[]>(() => dataService.getGiveaways());
  const [storeProducts, setStoreProducts] = useState<StoreProduct[]>(() => dataService.getStoreProducts());

  // New Giveaway Form State
  const [newGaTitle, setNewGaTitle] = useState('');
  const [newGaGame, setNewGaGame] = useState(() => t('sfViewsExt.adminLegacy_defaultGaGame'));
  const [newGaSlug, setNewGaSlug] = useState('3q-dao-dao-dao');
  const [newGaTotal, setNewGaTotal] = useState(0);
  const [newGaRewards, setNewGaRewards] = useState(() => t('sfViewsExt.adminLegacy_defaultGaRewards'));

  // New Store Product Form State
  const [newSpTitle, setNewSpTitle] = useState('');
  const [newSpGame, setNewSpGame] = useState('Honkai: Star Rail');
  const [newSpSlug] = useState('honkai-star-rail');
  const [newSpPrice, setNewSpPrice] = useState(250000);
  const [newSpDiscount, setNewSpDiscount] = useState(20);
  const [newSpStock, setNewSpStock] = useState(50);
  const [newSpDesc, setNewSpDesc] = useState(() => t('sfViewsExt.adminLegacy_defaultSpDesc'));

  const handleCreateGiveaway = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGaTitle.trim()) return;

    const newCampaign: GiveawayCampaign = {
      id: `ga_${Date.now()}`,
      game_name: newGaGame,
      game_slug: newGaSlug,
      title: newGaTitle.trim(),
      description: t('sfViewsExt.adminLegacy_defaultGaDesc'),
      rewards: newGaRewards,
      total_codes: Number(newGaTotal),
      claimed_codes: 0,
      start_time: new Date().toISOString(),
      end_time: '2026-12-31T23:59:59Z',
      is_active: true,
      game_icon_url: `/game_icons/${newGaSlug}.webp`,
    };

    const updated = [newCampaign, ...giveaways];
    setGiveaways(updated);
    localStorage.setItem('pine_admin_giveaways_v4', JSON.stringify(updated));
    localStorage.setItem('pine_giveaways', JSON.stringify(updated));
    dataService.pushToCloudflareKV('pine_admin_giveaways_v4', updated);
    onShowToast(t('sfViewsExt.adminLegacy_toastGaAdded'), newCampaign.title, 'success');
    setNewGaTitle('');
  };

  const handleDeleteGiveaway = (id: string, title: string) => {
    const updated = giveaways.filter((g) => g.id !== id);
    setGiveaways(updated);
    localStorage.setItem('pine_admin_giveaways_v4', JSON.stringify(updated));
    localStorage.setItem('pine_giveaways', JSON.stringify(updated));
    dataService.pushToCloudflareKV('pine_admin_giveaways_v4', updated);
    onShowToast(t('sfViewsExt.adminLegacy_toastGaDeletedTitle'), t('sfViewsExt.adminLegacy_toastGaDeletedDesc', { title }), 'info');
  };

  const handleCreateStoreProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSpTitle.trim()) return;

    const currentPrice = Math.round(newSpPrice * (1 - newSpDiscount / 100));

    const newProduct: StoreProduct = {
      id: `sp_${Date.now()}`,
      title: newSpTitle.trim(),
      game_name: newSpGame,
      game_slug: newSpSlug,
      game_icon_url: `/game_icons/${newSpSlug}.webp`,
      cover_image_url: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&auto=format&fit=crop&q=80',
      description: newSpDesc,
      original_price: Number(newSpPrice),
      discount_percent: Number(newSpDiscount),
      current_price: currentPrice,
      stock_quantity: Number(newSpStock),
      is_active: true,
      package_type: 'pack',
    };

    const updated = [newProduct, ...storeProducts];
    setStoreProducts(updated);
    localStorage.setItem('pine_admin_store_products_v4', JSON.stringify(updated));
    localStorage.setItem('pine_store_products', JSON.stringify(updated));
    dataService.pushToCloudflareKV('pine_admin_store_products_v4', updated);
    onShowToast(t('sfViewsExt.adminLegacy_toastSpAdded'), newProduct.title, 'success');
    setNewSpTitle('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8 animate-fade-in">
      {/* Admin Top Header */}
      <div className="p-6 sm:p-8 rounded-3xl bg-card border border-border shadow-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-accent/20 text-accent flex items-center justify-center shadow-glow-accent">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display font-extrabold text-2xl text-foreground">
                {t('sfViewsExt.adminLegacy_title')}
              </h1>
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-accent text-white">
                {t('sfViewsExt.adminLegacy_badge')}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t('sfViewsExt.adminLegacy_subtitle', { brandName: getActiveBrandIdentity().brandName })}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 bg-muted/60 p-1.5 rounded-2xl border border-border">
          {[
            { id: 'overview', label: t('sfViewsExt.adminLegacy_tabOverview'), icon: <Activity className="w-3.5 h-3.5" /> },
            { id: 'giveaways', label: t('sfViewsExt.adminLegacy_tabGiveaways'), icon: <Gift className="w-3.5 h-3.5" /> },
            { id: 'store', label: t('sfViewsExt.adminLegacy_tabStore'), icon: <ShoppingBag className="w-3.5 h-3.5" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab 1: Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-semibold">{t('sfViewsExt.adminLegacy_statGames')}</span>
                <Gamepad2 className="w-4 h-4 text-primary" />
              </div>
              <div className="font-display font-bold text-3xl text-foreground">{formatNumber(343)}</div>
              <span className="text-[11px] text-emerald-400 font-mono">{t('sfViewsExt.adminLegacy_statGamesSub')}</span>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-semibold">{t('sfViewsExt.adminLegacy_statCodes')}</span>
                <Gift className="w-4 h-4 text-accent" />
              </div>
              <div className="font-display font-bold text-3xl text-foreground">{formatNumber(4408)}</div>
              <span className="text-[11px] text-primary-light font-mono">{t('sfViewsExt.adminLegacy_statCodesSub', { count: formatNumber(3177) })}</span>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-semibold">{t('sfViewsExt.adminLegacy_statGiveaways')}</span>
                <Sparkles className="w-4 h-4 text-amber-400" />
              </div>
              <div className="font-display font-bold text-3xl text-foreground">{giveaways.length}</div>
              <span className="text-[11px] text-amber-400 font-mono">{t('sfViewsExt.adminLegacy_statGiveawaysSub')}</span>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-semibold">{t('sfViewsExt.adminLegacy_statPackages')}</span>
                <ShoppingBag className="w-4 h-4 text-secondary" />
              </div>
              <div className="font-display font-bold text-3xl text-foreground">{storeProducts.length}</div>
              <span className="text-[11px] text-secondary font-mono">{t('sfViewsExt.adminLegacy_statPackagesSub')}</span>
            </div>
          </div>

          {/* Cloudflare Edge Status */}
          <div className="p-6 rounded-3xl bg-muted/40 border border-border space-y-4">
            <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400" />
              <span>{t('sfViewsExt.adminLegacy_infraTitle')}</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono">
              <div className="p-4 rounded-xl bg-card border border-border space-y-1">
                <span className="text-muted-foreground block">{t('sfViewsExt.adminLegacy_cfPagesLabel')}</span>
                <strong className="text-emerald-400 block text-sm">web-code-game.pages.dev</strong>
                <span className="text-[10px] text-muted-foreground">{t('sfViewsExt.adminLegacy_cfPagesSub')}</span>
              </div>

              <div className="p-4 rounded-xl bg-card border border-border space-y-1">
                <span className="text-muted-foreground block">{t('sfViewsExt.adminLegacy_cfKvLabel')}</span>
                <strong className="text-primary-light block text-sm">web-code-game-kv</strong>
                <span className="text-[10px] text-muted-foreground">ID: 09226ab144a34523bb2d43f182d576b8</span>
              </div>

              <div className="p-4 rounded-xl bg-card border border-border space-y-1">
                <span className="text-muted-foreground block">{t('sfViewsExt.adminLegacy_cfAccountLabel')}</span>
                <strong className="text-secondary block text-sm">Synqpe@gmail.com</strong>
                <span className="text-[10px] text-muted-foreground">ID: 9e6387498b4b3426ea4bd7656ff5142d</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Giveaways Management */}
      {activeTab === 'giveaways' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Create Form */}
          <div className="bg-card p-6 rounded-3xl border border-border space-y-4">
            <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
              <PlusCircle className="w-4 h-4 text-accent" />
              <span>{t('sfViewsExt.adminLegacy_addGaTitle')}</span>
            </h3>

            <form onSubmit={handleCreateGiveaway} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_gaNameLabel')}</label>
                <input
                  type="text"
                  value={newGaTitle}
                  onChange={(e) => setNewGaTitle(e.target.value)}
                  placeholder={t('sfViewsExt.adminLegacy_gaNamePlaceholder')}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs focus:ring-2 focus:ring-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_gameNameLabel')}</label>
                <input
                  type="text"
                  value={newGaGame}
                  onChange={(e) => setNewGaGame(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs focus:ring-2 focus:ring-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_gameSlugLabel')}</label>
                <input
                  type="text"
                  value={newGaSlug}
                  onChange={(e) => setNewGaSlug(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs font-mono focus:ring-2 focus:ring-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_codeCountLabel')}</label>
                <input
                  type="number"
                  value={newGaTotal}
                  onChange={(e) => setNewGaTotal(Number(e.target.value))}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs font-mono focus:ring-2 focus:ring-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_rewardsLabel')}</label>
                <textarea
                  rows={2}
                  value={newGaRewards}
                  onChange={(e) => setNewGaRewards(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs focus:ring-2 focus:ring-accent focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white font-bold text-xs shadow-sm cursor-pointer"
              >
                {t('sfViewsExt.adminLegacy_saveGaBtn')}
              </button>
            </form>
          </div>

          {/* List of active giveaways */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="font-heading font-bold text-base text-foreground">
              {t('sfViewsExt.adminLegacy_gaListTitle', { count: giveaways.length })}
            </h3>

            <div className="space-y-3">
              {giveaways.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-muted overflow-hidden shrink-0 border border-border">
                      <img src={item.game_icon_url || `/game_icons/${item.game_slug}.webp`} alt={item.game_name} className="w-full h-full object-cover" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-foreground truncate">{item.title}</h4>
                      <p className="text-xs text-muted-foreground">
                        {t('sfViewsExt.adminLegacy_gaItemMeta', { gameName: item.game_name, claimed: item.claimed_codes, total: item.total_codes })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-400 font-semibold shrink-0">
                      {t('sfViewsExt.adminLegacy_statusRunning')}
                    </span>
                    <button
                      onClick={() => handleDeleteGiveaway(item.id, item.title)}
                      className="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors cursor-pointer"
                      title={t('sfViewsExt.adminLegacy_deleteGaTitle')}
                      type="button"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Store Products Management */}
      {activeTab === 'store' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Create Form */}
          <div className="bg-card p-6 rounded-3xl border border-border space-y-4">
            <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
              <PlusCircle className="w-4 h-4 text-secondary" />
              <span>{t('sfViewsExt.adminLegacy_addSpTitle')}</span>
            </h3>

            <form onSubmit={handleCreateStoreProduct} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_spNameLabel')}</label>
                <input
                  type="text"
                  value={newSpTitle}
                  onChange={(e) => setNewSpTitle(e.target.value)}
                  placeholder={t('sfViewsExt.adminLegacy_spNamePlaceholder')}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs focus:ring-2 focus:ring-secondary focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_gameNameLabel')}</label>
                <input
                  type="text"
                  value={newSpGame}
                  onChange={(e) => setNewSpGame(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs focus:ring-2 focus:ring-secondary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_origPriceLabel')}</label>
                  <input
                    type="number"
                    value={newSpPrice}
                    onChange={(e) => setNewSpPrice(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs font-mono focus:ring-2 focus:ring-secondary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_discountLabel')}</label>
                  <input
                    type="number"
                    value={newSpDiscount}
                    onChange={(e) => setNewSpDiscount(Number(e.target.value))}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs font-mono focus:ring-2 focus:ring-secondary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_stockLabel')}</label>
                <input
                  type="number"
                  value={newSpStock}
                  onChange={(e) => setNewSpStock(Number(e.target.value))}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs font-mono focus:ring-2 focus:ring-secondary focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('sfViewsExt.adminLegacy_descLabel')}</label>
                <textarea
                  rows={2}
                  value={newSpDesc}
                  onChange={(e) => setNewSpDesc(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs focus:ring-2 focus:ring-secondary focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-secondary hover:bg-secondary/90 text-white font-bold text-xs shadow-sm cursor-pointer"
              >
                {t('sfViewsExt.adminLegacy_addSpBtn')}
              </button>
            </form>
          </div>

          {/* List of Store products */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="font-heading font-bold text-base text-foreground">
              {t('sfViewsExt.adminLegacy_spListTitle', { count: storeProducts.length })}
            </h3>

            <div className="space-y-3">
              {storeProducts.map((p) => (
                <div
                  key={p.id}
                  className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-muted overflow-hidden shrink-0 border border-border">
                      <img src={p.game_icon_url || `/game_icons/${p.game_slug}.webp`} alt={p.game_name} className="w-full h-full object-cover" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-foreground truncate">{p.title}</h4>
                      <p className="text-xs text-muted-foreground">
                        {t('sfViewsExt.adminLegacy_spItemMeta', { gameName: p.game_name, stock: p.stock_quantity })}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="font-display font-bold text-sm text-emerald-400 block">{formatCurrency(p.current_price)}</span>
                    <span className="text-[10px] text-muted-foreground line-through font-mono">{formatCurrency(p.original_price)}</span>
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
