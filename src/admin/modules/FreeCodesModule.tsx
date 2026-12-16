import React, { useState, useEffect } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Upload,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  Globe,
  Save,
  Clock,
  Calendar,
} from 'lucide-react';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { FormModal } from '../components/ui/FormModal';
import { SearchableGameSelect } from '../components/ui/SearchableGameSelect';
import { adminDataService } from '../services/adminDataService';
import { FreeCodeRecord, GameAdminRecord } from '../types/adminTypes';
import { smartVietnameseMatch } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface FreeCodesModuleProps {
  initialGameSlug?: string;
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const FreeCodesModule: React.FC<FreeCodesModuleProps> = ({
  initialGameSlug,
  onShowToast,
}) => {
  const { language, t, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [codes, setCodes] = useState<FreeCodeRecord[]>([]);
  const [games, setGames] = useState<GameAdminRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [gameFilter, setGameFilter] = useState(initialGameSlug || 'ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [lastUpdatedTime, setLastUpdatedTime] = useState<string>('');

  // Fast game lookup map for Vietnamese game names, categories, publishers
  const gamesMap = React.useMemo(() => {
    const map = new Map<string, GameAdminRecord>();
    games.forEach((g) => {
      if (g.slug) map.set(g.slug.toLowerCase(), g);
      if (g.id) map.set(g.id.toLowerCase(), g);
    });
    return map;
  }, [games]);

  // Add / Edit Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCode, setEditingCode] = useState<Partial<FreeCodeRecord> | null>(null);

  // Bulk Import Modal
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [bulkGameSlug, setBulkGameSlug] = useState('');
  const [bulkRawText, setBulkRawText] = useState('');

  // Delete Modal
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deletingCode, setDeletingCode] = useState<FreeCodeRecord | null>(null);

  // Bulk Delete Modal
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);

  useEffect(() => {
    setGames(adminDataService.getGames());

    const handleSyncGames = () => {
      setGames(adminDataService.getGames());
    };

    window.addEventListener('pine_admin_data_updated', handleSyncGames);
    window.addEventListener('storage', handleSyncGames);
    return () => {
      window.removeEventListener('pine_admin_data_updated', handleSyncGames);
      window.removeEventListener('storage', handleSyncGames);
    };
  }, []);

  useEffect(() => {
    loadCodes();

    const handleSync = () => {
      loadCodes();
    };

    window.addEventListener('pine_admin_data_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('pine_admin_data_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [gameFilter, statusFilter]);

  const loadCodes = () => {
    setIsLoading(true);
    const filterObj: any = {};
    if (gameFilter !== 'ALL') filterObj.gameSlug = gameFilter;
    if (statusFilter !== 'ALL') filterObj.status = statusFilter;

    const data = adminDataService.getFreeCodes(filterObj);
    const sorted = [...data].sort((a: any, b: any) => {
      const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return timeB - timeA;
    });
    setCodes(sorted);
    setLastUpdatedTime(new Date().toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    setIsLoading(false);
  };

  const handleCopyCode = (code: string, id: string) => {
    navigator.clipboard.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
    onShowToast(t('admOpsBExt.fc_copiedTitle'), t('admOpsBExt.fc_copiedDesc', { code }), 'info');
  };

  const handleCreateNew = () => {
    const defaultGame = gameFilter !== 'ALL' ? gameFilter : (games[0]?.slug || '');
    setEditingCode({
      id: '',
      gameSlug: defaultGame,
      codeValue: '',
      rewards: t('admOpsBExt.fc_defaultRewards'),
      status: 'ACTIVE',
      expiresAt: '',
      isVerified: true,
      notes: '',
    });
    setIsFormOpen(true);
  };

  const handleEdit = (c: FreeCodeRecord) => {
    setEditingCode({ ...c });
    setIsFormOpen(true);
  };

  const handleSaveCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCode || !editingCode.codeValue?.trim() || !editingCode.gameSlug) {
      onShowToast(t('admOpsBExt.fc_errorTitle'), t('admOpsBExt.fc_errCodeGameRequired'), 'error');
      return;
    }

    try {
      if (editingCode.id && codes.some((c) => c.id === editingCode.id)) {
        adminDataService.updateFreeCode(editingCode.id, editingCode);
        onShowToast(t('admOpsBExt.fc_successTitle'), t('admOpsBExt.fc_updatedMsg'), 'success');
      } else {
        adminDataService.createFreeCode(editingCode as any);
        onShowToast(t('admOpsBExt.fc_successTitle'), t('admOpsBExt.fc_createdMsg'), 'success');
      }

      setIsFormOpen(false);
      setEditingCode(null);
      loadCodes();
    } catch (err: any) {
      onShowToast(t('admOpsBExt.fc_failedTitle'), err?.message || t('admOpsBExt.fc_genericError'), 'error');
    }
  };

  const handleDeleteConfirm = () => {
    if (!deletingCode) return;
    const ok = adminDataService.deleteFreeCode(deletingCode.id);
    if (ok) {
      onShowToast(t('admOpsBExt.fc_deletedTitle'), t('admOpsBExt.fc_deletedMsg'), 'success');
      setIsDeleteOpen(false);
      setDeletingCode(null);
      loadCodes();
    }
  };

  const handleBulkDeleteConfirm = () => {
    if (selectedIds.length === 0) return;
    const count = adminDataService.deleteFreeCodesBulk(selectedIds);
    onShowToast(t('admOpsBExt.fc_bulkDeleteTitle'), t('admOpsBExt.fc_bulkDeleteMsg', { count }), 'success');
    setSelectedIds([]);
    setIsBulkDeleteOpen(false);
    loadCodes();
  };

  const handleBulkImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkGameSlug || !bulkRawText.trim()) {
      onShowToast(t('admOpsBExt.fc_errorTitle'), t('admOpsBExt.fc_errBulkRequired'), 'error');
      return;
    }

    const lines = bulkRawText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const itemsToImport: Array<{ code: string; rewards?: string; expiresAt?: string }> = [];

    for (const line of lines) {
      const parts = line.split(/[|,\t-]+/).map((p) => p.trim());
      const code = parts[0];
      const rewards = parts[1] || t('admOpsBExt.fc_defaultNewbieGift');
      const expiresAt = parts[2] ? parts[2].trim() : '';
      if (code) {
        itemsToImport.push({ code, rewards, expiresAt });
      }
    }

    const result = adminDataService.bulkImportCodes(bulkGameSlug, itemsToImport);
    onShowToast(
      t('admOpsBExt.fc_bulkImportTitle'),
      t('admOpsBExt.fc_bulkImportMsg', { imported: result.imported, duplicates: result.duplicates }),
      'success'
    );

    setIsBulkOpen(false);
    setBulkRawText('');
    loadCodes();
  };

  const handleBulkStatus = (status: 'ACTIVE' | 'EXPIRED') => {
    let count = 0;
    selectedIds.forEach((id) => {
      if (adminDataService.updateFreeCode(id, { status })) count++;
    });
    onShowToast(t('admOpsBExt.fc_successTitle'), t('admOpsBExt.fc_bulkStatusMsg', { count, status }), 'success');
    setSelectedIds([]);
    loadCodes();
  };

  const handleExportCsv = () => {
    const header = 'ID,GameSlug,CodeValue,Rewards,Status,ExpiresAt,CopyCount\n';
    const rows = codes
      .map(
        (c) =>
          `"${c.id}","${c.gameSlug}","${c.codeValue}","${c.rewards}","${c.status}","${c.expiresAt || ''}",${c.copyCount || 0}`
      )
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `danh_sach_free_codes_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onShowToast(t('admOpsBExt.fc_exportSuccessTitle'), t('admOpsBExt.fc_exportSuccessMsg'), 'success');
  };

  // Table Columns
  const columns: Column<FreeCodeRecord>[] = [
    {
      key: 'codeValue',
      header: t('admOpsBExt.fc_colCode'),
      sortable: true,
      render: (item) => {
        const displayCode = item.codeValue || (item as any).code || '';
        return (
          <div className="flex items-center gap-1.5">
            <span
              className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800 max-w-[120px] truncate"
              title={displayCode}
            >
              {displayCode}
            </span>
            <button
              onClick={() => handleCopyCode(displayCode, item.id)}
              title={t('admOpsBExt.fc_copyCodeTitle')}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 shrink-0"
            >
              {copiedId === item.id ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        );
      },
    },
    {
      key: 'gameSlug',
      header: t('admOpsBExt.fc_colGame'),
      sortable: true,
      render: (item) => {
        const game = gamesMap.get(item.gameSlug?.toLowerCase());
        const gameName = game?.name || item.gameSlug;
        return (
          <div className="flex flex-col max-w-[130px] lg:max-w-[160px]">
            <span
              className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate"
              title={gameName}
            >
              {gameName}
            </span>
            <span
              className="font-mono text-[10px] text-slate-400 dark:text-slate-500 truncate"
              title={item.gameSlug}
            >
              {item.gameSlug}
            </span>
          </div>
        );
      },
    },
    {
      key: 'rewards',
      header: t('admOpsBExt.fc_colRewards'),
      render: (item) => (
        <span
          className="text-xs text-slate-600 dark:text-slate-400 max-w-[130px] lg:max-w-[170px] xl:max-w-[210px] truncate block"
          title={item.rewards}
        >
          {item.rewards}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('admOpsBExt.fc_colStatus'),
      sortable: true,
      render: (item) => <StatusBadge status={item.status} size="sm" />,
    },
    {
      key: 'expiresAt',
      header: t('admOpsBExt.fc_colExpires'),
      render: (item) => (
        <div className="text-xs whitespace-nowrap">
          {item.expiresAt ? (
            <p className="font-mono text-slate-600 dark:text-slate-300">
              {item.expiresAt}
            </p>
          ) : (
            <p className="text-[11px] text-slate-400 italic">
              {t('admOpsBExt.fc_unknownExpiry')}
            </p>
          )}
          <p className="text-[10px] text-slate-400">
            {t('admOpsBExt.fc_copyCount', { count: formatNumber(item.copyCount || 0) })}
          </p>
        </div>
      ),
    },
    {
      key: 'updatedAt',
      header: t('admOpsBExt.fc_colUpdated'),
      sortable: true,
      render: (item) => {
        const timeStr = item.updatedAt || item.createdAt;
        if (!timeStr) {
          return (
            <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
              {t('admOpsBExt.fc_originTime')}
            </span>
          );
        }
        try {
          const d = new Date(timeStr);
          if (isNaN(d.getTime())) {
            return <span className="text-[11px] text-slate-400 font-mono">{timeStr}</span>;
          }
          return (
            <div className="flex flex-col text-xs leading-tight whitespace-nowrap">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {d.toLocaleDateString(localeTag)}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                <Clock className="w-2.5 h-2.5 text-indigo-400 shrink-0 inline" />
                {d.toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          );
        } catch {
          return <span className="text-[11px] text-slate-400 font-mono">{timeStr}</span>;
        }
      },
    },
    {
      key: 'actions',
      header: t('admOpsBExt.fc_colActions'),
      align: 'right',
      sticky: 'right',
      render: (item) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <a
            href={`https://universal-mall-shop.pages.dev/game/${item.gameSlug}`}
            target="_blank"
            rel="noreferrer"
            title={t('admOpsBExt.fc_viewStorefrontTitle')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400"
          >
            <Globe className="h-3.5 w-3.5" />
          </a>
          <button
            onClick={() => handleEdit(item)}
            title={t('admOpsBExt.fc_editCodeTitle')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => {
              setDeletingCode(item);
              setIsDeleteOpen(true);
            }}
            title={t('admOpsBExt.fc_deleteCodeTitle')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const totalDetailedRowsUnfiltered = React.useMemo(() => {
    return adminDataService.getFreeCodes().length;
  }, [codes]);

  const totalCatalogCodesAcrossGames = React.useMemo(() => {
    const cachedStats = adminDataService.getCachedServerDashboardStats();
    const serverTotal = Number(cachedStats?.stats?.catalog?.totalCodes);
    if (Number.isFinite(serverTotal) && serverTotal > 0) return serverTotal;
    return games.reduce((sum, g: any) => {
      const activeCnt = Math.max(0, Number(g?.active_codes_count ?? g?.codes_count ?? g?.free_codes_count ?? 0) || 0);
      const totalCnt = Math.max(activeCnt, Number(g?.total_codes_count ?? g?.codes_count ?? 0) || 0);
      return sum + totalCnt;
    }, 0);
  }, [games]);

  const isFilteredTable = gameFilter !== 'ALL' || statusFilter !== 'ALL';

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* §7(d) Scope clarification: detailed per-code table rows vs aggregated game counters on Dashboard */}
      <div
        data-testid="free-codes-scope-banner"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            {t('admOpsBExt.fc_scopeRowsLabel')}{' '}
            <strong className="font-mono text-slate-900 dark:text-white">
              {formatNumber(codes.length)}
            </strong>
            {isFilteredTable && totalDetailedRowsUnfiltered !== codes.length && (
              <span className="text-slate-500 dark:text-slate-400">
                {' '}
                / {formatNumber(totalDetailedRowsUnfiltered)}
              </span>
            )}{' '}
            <span className="text-slate-500 dark:text-slate-400">
              {t('admOpsBExt.fc_scopeRowsHint')}
            </span>
          </span>
          {totalCatalogCodesAcrossGames > 0 && (
            <span className="text-slate-500 dark:text-slate-400">
              • {t('admOpsBExt.fc_scopeDashPrefix')}
              <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                {t('admOpsBExt.fc_scopeGamesCount', { count: formatNumber(games.length) })}
              </strong>
              {t('admOpsBExt.fc_scopeDashClose')}{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                {formatNumber(totalCatalogCodesAcrossGames)}
              </strong>{' '}
              {t('admOpsBExt.fc_scopeDashHint')}
            </span>
          )}
        </div>
      </div>

      <DataTable
        data={codes}
        columns={columns}
        keyExtractor={(item) => item.id}
        isLoading={isLoading}
        searchPlaceholder={t('admOpsBExt.fc_searchPlaceholder')}
        searchKeys={['codeValue', 'gameSlug', 'rewards', 'notes']}
        customSearchFn={(item, term) => {
          const game = gamesMap.get(item.gameSlug?.toLowerCase());
          return smartVietnameseMatch(
            [
              item.codeValue,
              item.gameSlug,
              item.rewards,
              item.notes,
              game?.name,
              game?.publisher,
              game?.category,
            ],
            term
          );
        }}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRefresh={loadCodes}
        onExportCsv={handleExportCsv}
        filters={[
          {
            key: 'gameSlug',
            label: t('admOpsBExt.fc_colGame'),
            customRender: (
              <div className="w-52 sm:w-64">
                <SearchableGameSelect
                  games={games}
                  selectedGameSlug={gameFilter === 'ALL' ? '' : gameFilter}
                  onSelectGame={(g) => setGameFilter(g ? (g.slug || g.id) : 'ALL')}
                  placeholder={t('admOpsBExt.fc_filterGamePlaceholder')}
                  allowClear={true}
                  clearLabel={t('admOpsBExt.fc_filterGameAll')}
                />
              </div>
            ),
          },
          {
            key: 'status',
            label: t('admOpsBExt.fc_filterStatusLabel'),
            selectedValue: statusFilter,
            options: [
              { label: t('admOpsBExt.fc_statusAll'), value: 'ALL' },
              { label: t('admOpsBExt.fc_statusActive'), value: 'ACTIVE' },
              { label: t('admOpsBExt.fc_statusExpired'), value: 'EXPIRED' },
            ],
            onChange: setStatusFilter,
          },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <Clock className="w-3.5 h-3.5 text-indigo-500" />
              <span>{t('admOpsBExt.fc_updatedLabel')} <strong className="text-slate-700 dark:text-slate-200 font-mono">{lastUpdatedTime || t('admOpsBExt.fc_justNow')}</strong></span>
            </div>
            <button
              onClick={() => {
                setBulkGameSlug(gameFilter !== 'ALL' ? gameFilter : (games[0]?.slug || ''));
                setIsBulkOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-300 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>{t('admOpsBExt.fc_bulkImportBtn')}</span>
            </button>
            <button
              onClick={handleCreateNew}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t('admOpsBExt.fc_addNewBtn')}</span>
            </button>
          </div>
        }
        batchActions={[
          {
            label: t('admOpsBExt.fc_batchActive'),
            icon: <CheckCircle2 className="h-3.5 w-3.5" />,
            onClick: () => handleBulkStatus('ACTIVE'),
          },
          {
            label: t('admOpsBExt.fc_batchExpired'),
            icon: <XCircle className="h-3.5 w-3.5" />,
            onClick: () => handleBulkStatus('EXPIRED'),
          },
          {
            label: t('admOpsBExt.fc_batchDelete'),
            icon: <Trash2 className="h-3.5 w-3.5" />,
            variant: 'danger',
            onClick: () => setIsBulkDeleteOpen(true),
          },
        ]}
      />

      {/* Create / Edit Modal */}
      <FormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingCode(null);
        }}
        title={editingCode?.id ? t('admOpsBExt.fc_modalEditTitle') : t('admOpsBExt.fc_modalAddTitle')}
        subtitle={t('admOpsBExt.fc_modalSubtitle')}
      >
        <form onSubmit={handleSaveCode} className="space-y-4">
          <div>
            <SearchableGameSelect
              games={games}
              selectedGameSlug={editingCode?.gameSlug || ''}
              onSelectGame={(g) =>
                setEditingCode((prev) =>
                  prev ? { ...prev, gameSlug: g ? (g.slug || g.id) : '' } : null
                )
              }
              label={t('admOpsBExt.fc_selectGameLabel')}
              required
              placeholder={t('admOpsBExt.fc_selectGamePlaceholder')}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.fc_fieldCode')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={editingCode?.codeValue || ''}
                onChange={(e) =>
                  setEditingCode((prev) => (prev ? { ...prev, codeValue: e.target.value.toUpperCase() } : null))
                }
                placeholder={t('admOpsBExt.fc_fieldCodePlaceholder')}
                className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.fc_fieldStatus')}
              </label>
              <select
                value={editingCode?.status || 'ACTIVE'}
                onChange={(e) =>
                  setEditingCode((prev) =>
                    prev ? { ...prev, status: e.target.value as any } : null
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="ACTIVE">{t('admOpsBExt.fc_optActive')}</option>
                <option value="EXPIRED">{t('admOpsBExt.fc_optExpired')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.fc_fieldExpires')}
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditingCode((prev) => (prev ? { ...prev, expiresAt: '' } : null))}
                    className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                      !editingCode?.expiresAt
                        ? 'bg-indigo-600 text-white border-indigo-500'
                        : 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {t('admOpsBExt.fc_btnUnknownExpiry')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCode((prev) => (prev ? { ...prev, expiresAt: 'Vĩnh viễn' } : null))}
                    className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                      editingCode?.expiresAt === 'Vĩnh viễn'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {t('admOpsBExt.fc_btnPermanent')}
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={editingCode?.expiresAt || ''}
                onChange={(e) =>
                  setEditingCode((prev) => (prev ? { ...prev, expiresAt: e.target.value } : null))
                }
                placeholder={t('admOpsBExt.fc_fieldExpiresPlaceholder')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {!editingCode?.expiresAt && (
                <p className="text-[11px] text-slate-400 italic mt-1">{t('admOpsBExt.fc_nullExpiryNote')}</p>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.fc_fieldVerified')}
              </label>
              <select
                value={editingCode?.isVerified ? 'yes' : 'no'}
                onChange={(e) =>
                  setEditingCode((prev) =>
                    prev ? { ...prev, isVerified: e.target.value === 'yes' } : null
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="yes">{t('admOpsBExt.fc_optVerifiedYes')}</option>
                <option value="no">{t('admOpsBExt.fc_optVerifiedNo')}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admOpsBExt.fc_fieldRewards')}
            </label>
            <textarea
              rows={2}
              value={editingCode?.rewards || ''}
              onChange={(e) =>
                setEditingCode((prev) => (prev ? { ...prev, rewards: e.target.value } : null))
              }
              placeholder={t('admOpsBExt.fc_fieldRewardsPlaceholder')}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setIsFormOpen(false);
                setEditingCode(null);
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('admOpsBExt.fc_btnCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <Save className="h-4 w-4" />
              <span>{editingCode?.id ? t('admOpsBExt.fc_btnSaveChanges') : t('admOpsBExt.fc_btnAddCode')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Bulk Import Modal */}
      <FormModal
        isOpen={isBulkOpen}
        onClose={() => {
          setIsBulkOpen(false);
          setBulkRawText('');
        }}
        title={t('admOpsBExt.fc_bulkTitle')}
        subtitle={t('admOpsBExt.fc_bulkSubtitle')}
        maxWidth="xl"
      >
        <form onSubmit={handleBulkImport} className="space-y-4">
          <div>
            <SearchableGameSelect
              games={games}
              selectedGameSlug={bulkGameSlug}
              onSelectGame={(g) => setBulkGameSlug(g ? (g.slug || g.id) : '')}
              label={t('admOpsBExt.fc_bulkGameLabel')}
              required
              placeholder={t('admOpsBExt.fc_selectGamePlaceholder')}
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.fc_bulkListLabel')}
              </label>
              <span className="text-[11px] text-slate-400">
                {t('admOpsBExt.fc_bulkFormatPrefix')} <code>{t('admOpsBExt.fc_bulkFormatSpec')}</code>
              </span>
            </div>
            <textarea
              rows={8}
              required
              value={bulkRawText}
              onChange={(e) => setBulkRawText(e.target.value)}
              placeholder={t('admOpsBExt.fc_bulkPlaceholder')}
              className="mt-1 w-full font-mono text-xs rounded-xl border border-slate-200 bg-white p-3 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="rounded-xl bg-indigo-50 p-3 text-xs text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200">
            <p className="font-semibold">{t('admOpsBExt.fc_bulkDedupTitle')}</p>
            <p className="text-[11px] opacity-80 mt-0.5">
              {t('admOpsBExt.fc_bulkDedupDesc')}
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setIsBulkOpen(false);
                setBulkRawText('');
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('admOpsBExt.fc_btnCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <Upload className="h-4 w-4" />
              <span>{t('admOpsBExt.fc_bulkSubmitBtn')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Delete Confirm */}
      <ConfirmModal
        isOpen={isDeleteOpen}
        onClose={() => {
          setIsDeleteOpen(false);
          setDeletingCode(null);
        }}
        onConfirm={handleDeleteConfirm}
        title={t('admOpsBExt.fc_delTitle')}
        message={
          <span>
            {t('admOpsBExt.fc_delMsgBefore')}{' '}
            <strong className="font-mono text-rose-600 dark:text-rose-400">
              {deletingCode?.codeValue}
            </strong>{' '}
            {t('admOpsBExt.fc_delMsgOfGame', { gameSlug: deletingCode?.gameSlug || '' })}
          </span>
        }
        confirmText={t('admOpsBExt.fc_delConfirm')}
        variant="danger"
      />

      {/* Bulk Delete Confirm */}
      <ConfirmModal
        isOpen={isBulkDeleteOpen}
        onClose={() => setIsBulkDeleteOpen(false)}
        onConfirm={handleBulkDeleteConfirm}
        title={t('admOpsBExt.fc_bulkDelTitle')}
        message={
          <span>
            {t('admOpsBExt.fc_bulkDelMsgBefore')} <strong className="font-bold text-rose-600 dark:text-rose-400">{selectedIds.length}</strong> {t('admOpsBExt.fc_bulkDelMsgAfter')}
          </span>
        }
        confirmText={t('admOpsBExt.fc_bulkDelConfirm', { count: selectedIds.length })}
        variant="danger"
      />
    </div>
  );
};
