import React, { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, Eye, ShieldAlert, Scale, Send, Image as ImageIcon } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';
import { NativeModalDialog } from '../shared/ConfirmDialog';

interface ReportDetailPageProps {
  slug: string;
  onNavigate: (path: string) => void;
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}

export const ReportDetailPage: React.FC<ReportDetailPageProps> = ({ slug, onNavigate, onToast }) => {
  const { t, language } = useLanguage();
  const { bootstrap } = useBrand();
  const sources = bootstrap?.sources || [];
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [claimantName, setClaimantName] = useState('');
  const [claimantContact, setClaimantContact] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeLinks, setDisputeLinks] = useState('');
  const [submittingDispute, setSubmittingDispute] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch(`/api/reports/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (active && res?.ok) setReport(res.report);
      })
      .catch(() => {
        if (active) setReport(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const handleDisputeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!report) return;
    setSubmittingDispute(true);
    try {
      const links = disputeLinks
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch('/api/disputes', {
        method: 'POST',
        body: JSON.stringify({
          reportId: report.id,
          identifierId: report.identifiers?.[0]?.id || null,
          claimantName,
          claimantContact,
          reason: disputeReason,
          evidenceLinks: links,
        }),
      });
      onToast(
        t('reports.disputeSuccess', { code: res.disputeCode, sla: res.slaDeadline }),
        undefined,
        'success'
      );
      setDisputeOpen(false);
      setClaimantName('');
      setClaimantContact('');
      setDisputeReason('');
      setDisputeLinks('');
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSubmittingDispute(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-slate-500">
        {t('common.loading')}
      </div>
    );
  }

  if (!report) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center">
        <p className="text-sm text-slate-500">{t('common.noData')}</p>
        <button
          type="button"
          onClick={() => onNavigate('/to-cao-lua-dao')}
          className="mt-4 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white"
        >
          {t('common.back')}
        </button>
      </div>
    );
  }

  const formatMoney = (v: number) =>
    v > 0 ? `${Number(v).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}` : '—';

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <button
        type="button"
        onClick={() => onNavigate('/to-cao-lua-dao')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 dark:text-slate-300"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>{t('common.back')}</span>
      </button>

      <article className="mt-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-red-100 px-2.5 py-1 font-bold text-red-700 dark:bg-red-950 dark:text-red-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              {t(`categories.${report.category}`)}
            </span>
            <span className="rounded-md bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              {getSourceDisplayName(report.source_key, sources, language, t)}
            </span>
            <span className="font-mono text-slate-400">{report.tracking_code}</span>
          </div>
          <div className="flex items-center gap-3 text-slate-400">
            <span className="flex items-center gap-1">
              <Eye className="h-3.5 w-3.5" /> {report.view_count}
            </span>
            <span>{report.reported_at}</span>
          </div>
        </div>

        <h1 className="mt-3 text-2xl font-extrabold text-slate-900 dark:text-white">{report.title}</h1>

        {/* Structured Info Box */}
        <div className="mt-5 grid gap-3 rounded-2xl border border-red-200/80 bg-red-50/50 p-4 text-sm sm:grid-cols-3 dark:border-red-900/50 dark:bg-red-950/20">
          <div>
            <div className="text-xs text-slate-500">{t('reports.accusedLabel')}</div>
            <div className="mt-0.5 font-bold">{report.accused_name || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">{t('reports.lossLabel')}</div>
            <div className="mt-0.5 font-extrabold text-red-600 dark:text-red-400">
              {formatMoney(report.amount_vnd)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">{t('reports.sourceOrigin')}</div>
            <div className="mt-0.5 font-semibold">
              {report.source_url ? (
                <a
                  href={report.source_url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                >
                  <span>{getSourceDisplayName(report.source_key, sources, language, t)}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                getSourceDisplayName(report.source_key, sources, language, t)
              )}
            </div>
          </div>
        </div>

        {/* Reported Identifiers */}
        <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
          {(report.identifiers || []).map((idf: any, idx: number) => (
            <div
              key={idf.id || idx}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <div>
                <div className="font-semibold text-slate-500">{t(`idTypes.${idf.id_type}`)}</div>
                <div className="mt-0.5 font-mono text-sm font-extrabold text-red-700 dark:text-red-300">
                  {idf.value}
                </div>
              </div>
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:bg-red-950 dark:text-red-300">
                {t('common.reportsCount', { count: idf.report_count })}
              </span>
            </div>
          ))}
        </div>

        {/* Full Description */}
        <div className="mt-6 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {report.description}
        </div>

        {/* Evidence Images */}
        <div className="mt-7 border-t border-slate-200 pt-6 dark:border-slate-800">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <ImageIcon className="h-4 w-4 text-blue-600" />
            <span>{t('reports.evidenceTitle')}</span>
          </h2>
          {(report.evidence_images || []).length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">{t('reports.noEvidence')}</p>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {report.evidence_images.map((img: any) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setLightboxUrl(img.url)}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                >
                  <img
                    src={img.url}
                    alt={img.caption || report.title}
                    loading="lazy"
                    className="h-40 w-full object-cover transition hover:scale-105"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Action Row */}
        <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-6 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onNavigate('/gui-to-cao')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-red-700"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{t('reports.alsoScammedBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => setDisputeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Scale className="h-3.5 w-3.5" />
            <span>{t('reports.disputeReportBtn')}</span>
          </button>
        </div>
      </article>

      {/* Native <dialog> Evidence Lightbox */}
      <NativeModalDialog
        open={Boolean(lightboxUrl)}
        title={t('reports.evidenceTitle')}
        onClose={() => setLightboxUrl(null)}
        maxWidthClass="max-w-3xl"
      >
        {lightboxUrl && (
          <img src={lightboxUrl} alt={report.title} className="mx-auto max-h-[68vh] rounded-xl object-contain" />
        )}
      </NativeModalDialog>

      {/* Native <dialog> Dispute / Takedown Request */}
      <NativeModalDialog
        open={disputeOpen}
        title={t('reports.disputeTitle')}
        onClose={() => setDisputeOpen(false)}
      >
        <p className="text-xs text-slate-600 dark:text-slate-400">{t('reports.disputeDesc')}</p>
        <form onSubmit={handleDisputeSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="dsp-name" className="mb-1 block text-xs font-semibold">
              {t('reports.disputeName')} *
            </label>
            <input
              id="dsp-name"
              name="claimantName"
              required
              value={claimantName}
              onChange={(e) => setClaimantName(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="dsp-contact" className="mb-1 block text-xs font-semibold">
              {t('reports.disputeContact')} *
            </label>
            <input
              id="dsp-contact"
              name="claimantContact"
              required
              value={claimantContact}
              onChange={(e) => setClaimantContact(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="dsp-reason" className="mb-1 block text-xs font-semibold">
              {t('reports.disputeReason')} *
            </label>
            <textarea
              id="dsp-reason"
              name="reason"
              required
              rows={4}
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="dsp-links" className="mb-1 block text-xs font-semibold">
              {t('reports.disputeLinks')}
            </label>
            <textarea
              id="dsp-links"
              name="evidenceLinks"
              rows={2}
              value={disputeLinks}
              onChange={(e) => setDisputeLinks(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDisputeOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold dark:border-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={submittingDispute}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {t('reports.disputeSubmit')}
            </button>
          </div>
        </form>
      </NativeModalDialog>
    </div>
  );
};
