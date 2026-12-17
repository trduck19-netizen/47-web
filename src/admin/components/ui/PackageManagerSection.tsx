import React, { useState } from 'react';
import { Plus, Trash2, Package } from 'lucide-react';
import type { ProductPackageVariant } from '../../../types/game';
import { formatCore } from '../../../utils/textUtils';
import { useLanguage } from '../../../context/LanguageContext';

interface PackageManagerSectionProps {
  packages: ProductPackageVariant[];
  onChange: (packages: ProductPackageVariant[]) => void;
}

export const PackageManagerSection: React.FC<PackageManagerSectionProps> = ({
  packages = [],
  onChange,
}) => {
  const { language, t } = useLanguage();
  const [newPkgName, setNewPkgName] = useState('');
  const [newPkgPrice, setNewPkgPrice] = useState<number>(20000);
  const [newPkgOriginalPrice, setNewPkgOriginalPrice] = useState<number>(0);
  const [newPkgNote, setNewPkgNote] = useState('');
  const [newPkgBadge, setNewPkgBadge] = useState('');
  const [newPkgStock] = useState<number>(50);

  const handleAddPackage = () => {
    if (!newPkgName.trim()) return;

    const newPackage: ProductPackageVariant = {
      id: `pkg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: newPkgName.trim(),
      price: Math.max(0, Number(newPkgPrice) || 0),
      original_price: newPkgOriginalPrice > 0 ? Number(newPkgOriginalPrice) : undefined,
      note: newPkgNote.trim() || t('admShellExt.pkgStandardProcessing'),
      badge: newPkgBadge.trim() || undefined,
      stock_quantity: Math.max(0, Number(newPkgStock) || 0),
      is_active: true,
    };

    onChange([...packages, newPackage]);

    // Reset inputs
    setNewPkgName('');
    setNewPkgBadge('');
  };

  const handleRemovePackage = (id: string) => {
    onChange(packages.filter((p) => p.id !== id));
  };

  const handleApplyTemplate = (type: 'duration' | 'social' | 'game') => {
    let tpl: ProductPackageVariant[] = [];
    const baseId = Date.now();

    if (type === 'duration') {
      tpl = [
        {
          id: `pkg_${baseId}_1d`,
          name: t('admShellExt.pkgTplDur1dName'),
          price: 15000,
          original_price: 25000,
          note: t('admShellExt.pkgTplDur1dNote'),
          stock_quantity: 50,
          is_active: true,
        },
        {
          id: `pkg_${baseId}_7d`,
          name: t('admShellExt.pkgTplDur7dName'),
          price: 69000,
          original_price: 105000,
          badge: t('admShellExt.pkgTplDur7dBadge'),
          note: t('admShellExt.pkgTplDur7dNote'),
          stock_quantity: 50,
          is_active: true,
        },
        {
          id: `pkg_${baseId}_30d`,
          name: t('admShellExt.pkgTplDur30dName'),
          price: 199000,
          original_price: 350000,
          badge: t('admShellExt.pkgTplDur30dBadge'),
          note: t('admShellExt.pkgTplDur30dNote'),
          stock_quantity: 100,
          is_active: true,
        },
      ];
    } else if (type === 'social') {
      tpl = [
        {
          id: `pkg_${baseId}_100`,
          name: t('admShellExt.pkgTplSoc100Name'),
          price: 2500,
          original_price: 5000,
          note: t('admShellExt.pkgStandardProcessing'),
          stock_quantity: 999,
          is_active: true,
        },
        {
          id: `pkg_${baseId}_500`,
          name: t('admShellExt.pkgTplSoc500Name'),
          price: 12500,
          original_price: 25000,
          note: t('admShellExt.pkgStandardProcessing'),
          stock_quantity: 999,
          is_active: true,
        },
        {
          id: `pkg_${baseId}_1000`,
          name: t('admShellExt.pkgTplSoc1000Name'),
          price: 25000,
          original_price: 50000,
          badge: t('admShellExt.pkgTplSoc1000Badge'),
          note: t('admShellExt.pkgTplSoc1000Note'),
          stock_quantity: 999,
          is_active: true,
        },
        {
          id: `pkg_${baseId}_50cmt`,
          name: t('admShellExt.pkgTplSoc50CmtName'),
          price: 25000,
          original_price: 50000,
          note: t('admShellExt.pkgTplSoc50CmtNote'),
          stock_quantity: 999,
          is_active: true,
        },
      ];
    } else if (type === 'game') {
      tpl = [
        {
          id: `pkg_${baseId}_pack1`,
          name: t('admShellExt.pkgTplGame1Name'),
          price: 20000,
          original_price: 25000,
          note: t('admShellExt.pkgTplGameInstantNote'),
          stock_quantity: 50,
          is_active: true,
        },
        {
          id: `pkg_${baseId}_pack2`,
          name: t('admShellExt.pkgTplGame2Name'),
          price: 99000,
          original_price: 120000,
          badge: t('admShellExt.pkgTplGame2Badge'),
          note: t('admShellExt.pkgTplGameInstantNote'),
          stock_quantity: 50,
          is_active: true,
        },
        {
          id: `pkg_${baseId}_pass`,
          name: t('admShellExt.pkgTplGamePassName'),
          price: 109000,
          original_price: 150000,
          badge: t('admShellExt.status_HOT'),
          note: t('admShellExt.pkgTplGamePassNote'),
          stock_quantity: 50,
          is_active: true,
        },
      ];
    }

    onChange([...packages, ...tpl]);
  };

  return (
    <div className="space-y-4 p-4 rounded-2xl bg-card/60 border border-border/80">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-secondary/15 text-secondary">
            <Package className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-heading font-bold text-sm text-foreground">
              {t('admShellExt.pkgSectionTitle')}
            </h4>
            <p className="text-[11px] text-muted-foreground">
              {t('admShellExt.pkgSectionSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] text-muted-foreground font-semibold">{t('admShellExt.pkgQuickTemplates')}</span>
          <button
            type="button"
            onClick={() => handleApplyTemplate('duration')}
            className="px-2 py-1 rounded-lg bg-muted hover:bg-muted/80 text-[10px] font-bold text-foreground border border-border cursor-pointer transition-all active:scale-95"
          >
            {t('admShellExt.pkgTplBtnDuration')}
          </button>
          <button
            type="button"
            onClick={() => handleApplyTemplate('social')}
            className="px-2 py-1 rounded-lg bg-muted hover:bg-muted/80 text-[10px] font-bold text-foreground border border-border cursor-pointer transition-all active:scale-95"
          >
            {t('admShellExt.pkgTplBtnSocial')}
          </button>
          <button
            type="button"
            onClick={() => handleApplyTemplate('game')}
            className="px-2 py-1 rounded-lg bg-muted hover:bg-muted/80 text-[10px] font-bold text-foreground border border-border cursor-pointer transition-all active:scale-95"
          >
            {t('admShellExt.pkgTplBtnGame')}
          </button>
        </div>
      </div>

      {/* Existing packages list */}
      {packages.length === 0 ? (
        <div className="p-4 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
          {t('admShellExt.pkgEmptyNote')}
        </div>
      ) : (
        <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1 scrollbar-thin">
          {packages.map((pkg, idx) => (
            <div
              key={pkg.id || idx}
              className="p-3 rounded-xl bg-card border border-border/80 flex items-center justify-between gap-3 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-foreground truncate">{pkg.name}</span>
                  {pkg.badge && (
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                      {pkg.badge}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                  <span>{pkg.note || t('admShellExt.pkgStandardProcessing')}</span>
                  <span>•</span>
                  <span>{t('admShellExt.pkgStockLabel')} <strong className="text-foreground font-mono">{pkg.stock_quantity ?? t('admShellExt.pkgStockReady')}</strong></span>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <span className="font-mono font-bold text-emerald-400 block">
                    {formatCore(pkg.price, language)}
                  </span>
                  {Number(pkg.original_price || 0) > Number(pkg.price || 0) && (
                    <span className="font-mono text-[10px] text-muted-foreground line-through block">
                      {formatCore(Number(pkg.original_price || 0), language)}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleRemovePackage(pkg.id)}
                  className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 cursor-pointer transition-all active:scale-95"
                  title={t('admShellExt.pkgDeleteTitle')}
                  aria-label={t('admShellExt.pkgDeleteAria')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Quick add package form */}
      <div className="pt-3 border-t border-border/60 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
        <div className="sm:col-span-4">
          <input
            type="text"
            value={newPkgName}
            onChange={(e) => setNewPkgName(e.target.value)}
            placeholder={t('admShellExt.pkgNamePlaceholder')}
            className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-secondary"
          />
        </div>

        <div className="sm:col-span-2">
          <input
            type="number"
            value={newPkgPrice || ''}
            onChange={(e) => setNewPkgPrice(Number(e.target.value))}
            placeholder={t('admShellExt.pkgPricePlaceholder')}
            className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-secondary"
          />
        </div>

        <div className="sm:col-span-2">
          <input
            type="number"
            value={newPkgOriginalPrice || ''}
            onChange={(e) => setNewPkgOriginalPrice(Number(e.target.value))}
            placeholder={t('admShellExt.pkgOriginalPricePlaceholder')}
            className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-secondary"
          />
        </div>

        <div className="sm:col-span-2">
          <input
            type="text"
            value={newPkgNote}
            onChange={(e) => setNewPkgNote(e.target.value)}
            placeholder={t('admShellExt.pkgNotePlaceholder')}
            className="w-full px-3 py-2 rounded-xl bg-muted/60 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-secondary"
          />
        </div>

        <div className="sm:col-span-2">
          <button
            type="button"
            onClick={handleAddPackage}
            disabled={!newPkgName.trim()}
            className="w-full h-full py-2 px-3 rounded-xl bg-secondary hover:bg-secondary/90 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1 cursor-pointer transition-all active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('admShellExt.pkgAddBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
