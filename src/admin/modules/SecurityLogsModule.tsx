import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { FormModal } from '../components/ui/FormModal';
import { adminDataService } from '../services/adminDataService';
import { SecurityLog } from '../types/adminTypes';
import { formatFullDateTime } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';

interface SecurityLogsModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const SecurityLogsModule: React.FC<SecurityLogsModuleProps> = ({ onShowToast }) => {
  const { t } = useLanguage();
  const [logs, setLogs] = useState<SecurityLog[]>([]);
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [selectedLog, setSelectedLog] = useState<SecurityLog | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminDataService.fetchSecurityLogs({
        severity: severityFilter,
        search: debouncedSearch || undefined,
        page,
        limit,
      });
      setLogs(res.logs);
      setPagination(res.pagination);
    } catch (err: any) {
      setLogs([]);
      onShowToast(t('securityLogsModule.loadErrorTitle'), err?.message || t('securityLogsModule.loadErrorDesc'), 'error');
    } finally {
      setIsLoading(false);
    }
  }, [severityFilter, debouncedSearch, page, limit, onShowToast, t]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleExportCsv = () => {
    const header = 'ID,Timestamp,ActorName,ActorEmail,Action,TargetId,Severity,IPAddress,Details\n';
    const rows = logs
      .map(
        (l) =>
          `"${l.id}","${l.createdAt}","${l.actorName}","${l.actorEmail}","${l.action}","${l.targetId || ''}","${l.severity}","${l.ipAddress || ''}","${JSON.stringify(l.details || {}).replace(/"/g, '""')}"`
      )
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `security_logs_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onShowToast(t('securityLogsModule.exportSuccessTitle'), t('securityLogsModule.exportSuccessDesc'), 'success');
  };

  const formatSeverityLabel = (sev: string) => {
    const upper = String(sev || 'INFO').toUpperCase();
    if (upper === 'CRITICAL') return t('securityLogsModule.severityCriticalShort');
    if (upper === 'WARN' || upper === 'WARNING') return t('securityLogsModule.severityWarnShort');
    return t('securityLogsModule.severityInfoShort');
  };

  const columns: Column<SecurityLog>[] = [
    {
      key: 'createdAt',
      header: t('securityLogsModule.colTime'),
      sortable: true,
      width: '16%',
      render: (item) => {
        const formatted = formatFullDateTime(item?.createdAt);
        return (
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate block max-w-full" title={formatted}>
            {formatted}
          </span>
        );
      },
    },
    {
      key: 'actorName',
      header: t('securityLogsModule.colActor'),
      sortable: true,
      width: '18%',
      render: (item) => (
        <div className="text-xs min-w-0 overflow-hidden">
          <p className="font-bold text-slate-800 dark:text-slate-200 truncate" title={item.actorName}>
            {item.actorName}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={item.actorEmail}>
            {item.actorEmail}
          </p>
        </div>
      ),
    },
    {
      key: 'action',
      header: t('securityLogsModule.colAction'),
      sortable: true,
      width: '21%',
      render: (item) => (
        <span
          className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded truncate block max-w-full"
          title={item.action}
        >
          {item.action}
        </span>
      ),
    },
    {
      key: 'targetId',
      header: t('securityLogsModule.colTarget'),
      width: '14%',
      render: (item) => (
        <span
          className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate block max-w-full"
          title={item.targetId || t('admOpsAExt.secSystemGlobal')}
        >
          {item.targetId || t('admOpsAExt.secSystemGlobal')}
        </span>
      ),
    },
    {
      key: 'severity',
      header: t('securityLogsModule.colSeverity'),
      sortable: true,
      width: '10%',
      align: 'center',
      render: (item) => <StatusBadge status={item.severity} label={formatSeverityLabel(item.severity)} size="sm" />,
    },
    {
      key: 'ipAddress',
      header: t('securityLogsModule.colIp'),
      width: '10%',
      render: (item) => (
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate block max-w-full" title={item.ipAddress || '—'}>
          {item.ipAddress || '—'}
        </span>
      ),
    },
    {
      key: 'details',
      header: t('securityLogsModule.colDetails'),
      width: '11%',
      align: 'right',
      sticky: 'right',
      render: (item) => (
        <button
          type="button"
          onClick={() => setSelectedLog(item)}
          className="px-2 py-1 rounded-lg border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
        >
          {t('securityLogsModule.viewJson')}
        </button>
      ),
    },
  ];

  const totalPages = Math.max(1, pagination.totalPages || 1);

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Overview Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 shrink-0">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('securityLogsModule.bannerTitle')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('securityLogsModule.bannerDesc')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('securityLogsModule.searchPlaceholder')}
              className="pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white w-64 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>
      </div>

      {/* DataTable */}
      <DataTable
        data={logs}
        columns={columns}
        keyExtractor={(item) => item.id}
        isLoading={isLoading}
        defaultPageSize={limit}
        pageSizeOptions={[limit]}
        onRefresh={loadLogs}
        onExportCsv={handleExportCsv}
        filters={[
          {
            key: 'severity',
            label: t('securityLogsModule.filterLabel'),
            selectedValue: severityFilter,
            options: [
              { label: t('securityLogsModule.filterAll'), value: 'ALL' },
              { label: t('securityLogsModule.filterInfo'), value: 'INFO' },
              { label: t('securityLogsModule.filterWarn'), value: 'WARN' },
              { label: t('securityLogsModule.filterCritical'), value: 'CRITICAL' },
            ],
            onChange: (val) => {
              setPage(1);
              setSeverityFilter(val);
            },
          },
        ]}
      />

      {/* Server Pagination Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
        <span>
          {t('securityLogsModule.paginationSummary')
            .replace('{page}', String(pagination.page))
            .replace('{totalPages}', String(totalPages))
            .replace('{total}', String(pagination.total))}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1 || isLoading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>{t('securityLogsModule.prevPage')}</span>
          </button>
          <button
            type="button"
            disabled={page >= totalPages || isLoading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <span>{t('securityLogsModule.nextPage')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Detail JSON Modal */}
      <FormModal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={`${t('securityLogsModule.modalTitlePrefix')}: ${selectedLog?.action || ''}`}
        subtitle={`${t('securityLogsModule.modalRecordedAt')}: ${formatFullDateTime(selectedLog?.createdAt)}`}
        maxWidth="lg"
      >
        {selectedLog && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-xl dark:bg-slate-800/60">
              <div>
                <span className="text-slate-400">{t('securityLogsModule.modalActorLabel')}:</span>
                <p className="font-bold text-slate-800 dark:text-slate-200">
                  {selectedLog.actorName} ({selectedLog.actorEmail})
                </p>
              </div>
              <div>
                <span className="text-slate-400">{t('securityLogsModule.modalIpSeverityLabel')}:</span>
                <p className="font-mono text-slate-800 dark:text-slate-200">
                  {selectedLog.ipAddress || '—'} • {selectedLog.severity}
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('securityLogsModule.modalPayloadLabel')}:
              </p>
              <pre className="p-4 rounded-xl bg-slate-900 text-emerald-400 font-mono text-xs overflow-x-auto max-h-64">
                {JSON.stringify(selectedLog.details, null, 2)}
              </pre>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
              >
                {t('securityLogsModule.closeBtn')}
              </button>
            </div>
          </div>
        )}
      </FormModal>
    </div>
  );
};
