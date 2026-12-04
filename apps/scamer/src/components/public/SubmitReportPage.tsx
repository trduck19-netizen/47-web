import React, { useState } from 'react';
import { Plus, Trash2, Upload, CheckCircle2, Send, Copy } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { apiFetch } from '../../utils/apiClient';
import { compressImageToWebp, type CompressedEvidenceImage } from '../../utils/imageWebpCompressor';

interface SubmitReportPageProps {
  onNavigate: (path: string) => void;
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}

interface IdentifierRow {
  idType: string;
  value: string;
  bankHint: string;
}

export const SubmitReportPage: React.FC<SubmitReportPageProps> = ({ onNavigate, onToast }) => {
  const { t } = useLanguage();
  const { bootstrap } = useBrand();
  const banks = bootstrap?.banks || [];

  const [category, setCategory] = useState<'BANK_SCAM' | 'FAKE_WEBSITE' | 'ACCOUNT_BACK'>('BANK_SCAM');
  const [identifiers, setIdentifiers] = useState<IdentifierRow[]>([
    { idType: 'BANK_ACCOUNT', value: '', bankHint: '' },
    { idType: 'PHONE', value: '', bankHint: '' },
  ]);
  const [title, setTitle] = useState('');
  const [accusedName, setAccusedName] = useState('');
  const [amountVnd, setAmountVnd] = useState('');
  const [incidentDate, setIncidentDate] = useState('');
  const [description, setDescription] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [reporterContact, setReporterContact] = useState('');
  const [legalConfirmed, setLegalConfirmed] = useState(false);
  const [images, setImages] = useState<CompressedEvidenceImage[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);

  const updateRow = (idx: number, patch: Partial<IdentifierRow>) => {
    setIdentifiers((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    if (identifiers.length >= 8) return;
    setIdentifiers((prev) => [...prev, { idType: 'FACEBOOK', value: '', bankHint: '' }]);
  };

  const removeRow = (idx: number) => {
    setIdentifiers((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleImageFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, Math.max(0, 6 - images.length));
    for (const file of files) {
      try {
        const compressed = await compressImageToWebp(file);
        setImages((prev) => (prev.length < 6 ? [...prev, compressed] : prev));
      } catch {
        onToast(t('common.error'), file.name, 'error');
      }
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validIds = identifiers.filter((i) => i.value.trim().length >= 2);
    if (validIds.length === 0) {
      onToast(t('common.error'), t('submit.errMissingIdentifier'), 'error');
      return;
    }
    if (!legalConfirmed) {
      onToast(t('common.error'), t('submit.errMissingLegal'), 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          category,
          title,
          accusedName: accusedName || null,
          amountVnd: Number(String(amountVnd).replace(/[^\d]/g, '') || 0),
          incidentDate: incidentDate || null,
          description,
          reporterName: reporterName || null,
          reporterContact: reporterContact || null,
          legalConfirmed: true,
          identifiers: validIds.map((v, idx) => ({
            idType: v.idType,
            value: v.value.trim(),
            bankHint: v.idType === 'BANK_ACCOUNT' ? v.bankHint || null : null,
            isPrimary: idx === 0,
          })),
          evidenceImages: images.map((im) => ({
            mimeType: im.mimeType,
            base64: im.base64,
          })),
        }),
      });
      setSubmittedCode(res.trackingCode);
      onToast(t('submit.successTitle'), res.trackingCode, 'success');
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedCode) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <div className="rounded-3xl border-2 border-emerald-300 bg-white p-8 text-center shadow-sm dark:border-emerald-800 dark:bg-slate-900">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <h1 className="mt-4 text-2xl font-extrabold">{t('submit.successTitle')}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{t('submit.successDesc')}</p>
          <div className="mx-auto mt-5 flex max-w-xs items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 dark:border-emerald-800 dark:bg-emerald-950/60">
            <span className="font-mono text-2xl font-black tracking-wider text-emerald-800 dark:text-emerald-200">
              {submittedCode}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(submittedCode);
                onToast(t('common.copied'), submittedCode, 'info');
              }}
              aria-label={t('common.copy')}
              className="rounded-lg p-1.5 hover:bg-emerald-200/60"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate(`/theo-doi-don?code=${encodeURIComponent(submittedCode)}`)}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
            >
              {t('submit.trackNowBtn')}
            </button>
            <button
              type="button"
              onClick={() => {
                setSubmittedCode(null);
                setTitle('');
                setDescription('');
                setImages([]);
              }}
              className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold dark:border-slate-700"
            >
              {t('submit.submitAnother')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-extrabold">{t('submit.title')}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t('submit.subtitle')}</p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-6">
        {/* Category Selector (3 mutually exclusive choices -> visible radio buttons per modern-web-guidance: forms) */}
        <fieldset className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <legend className="px-1 text-sm font-bold">{t('submit.categoryStep')}</legend>
          <div className="mt-2 grid gap-2.5 sm:grid-cols-3">
            {(['BANK_SCAM', 'FAKE_WEBSITE', 'ACCOUNT_BACK'] as const).map((cat) => (
              <label
                key={cat}
                className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 text-xs font-bold transition ${
                  category === cat
                    ? 'border-red-500 bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="category"
                  value={cat}
                  checked={category === cat}
                  onChange={() => setCategory(cat)}
                  className="accent-red-600"
                />
                <span>{t(`categories.${cat}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Multi-Identifier Builder */}
        <fieldset className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <legend className="px-1 text-sm font-bold">{t('submit.identifiersTitle')}</legend>
          <div className="mt-2 space-y-3">
            {identifiers.map((row, idx) => (
              <div key={idx} className="grid gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label htmlFor={`id-type-${idx}`} className="mb-1 block text-[11px] font-semibold text-slate-500">
                    {t('submit.idTypeLabel')}
                  </label>
                  <select
                    id={`id-type-${idx}`}
                    value={row.idType}
                    onChange={(e) => updateRow(idx, { idType: e.target.value })}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {['BANK_ACCOUNT', 'PHONE', 'WEBSITE', 'FACEBOOK', 'ZALO', 'TELEGRAM', 'TIKTOK', 'CRYPTO', 'EMAIL'].map(
                      (tp) => (
                        <option key={tp} value={tp}>
                          {t(`idTypes.${tp}`)}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className={row.idType === 'BANK_ACCOUNT' ? 'sm:col-span-4' : 'sm:col-span-8'}>
                  <label htmlFor={`id-val-${idx}`} className="mb-1 block text-[11px] font-semibold text-slate-500">
                    {t('submit.idValueLabel')}
                  </label>
                  <input
                    id={`id-val-${idx}`}
                    type="text"
                    inputMode={row.idType === 'PHONE' || row.idType === 'BANK_ACCOUNT' ? 'numeric' : 'text'}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={row.value}
                    onChange={(e) => updateRow(idx, { value: e.target.value })}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                {row.idType === 'BANK_ACCOUNT' && (
                  <div className="sm:col-span-4">
                    <label htmlFor={`id-bank-${idx}`} className="mb-1 block text-[11px] font-semibold text-slate-500">
                      {t('submit.bankLabel')}
                    </label>
                    <select
                      id={`id-bank-${idx}`}
                      value={row.bankHint}
                      onChange={(e) => updateRow(idx, { bankHint: e.target.value })}
                      className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">{t('home.bankAny')}</option>
                      {banks.map((b) => (
                        <option key={b.bin} value={b.bin}>
                          {b.shortName} ({b.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex items-end sm:col-span-1">
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    disabled={identifiers.length <= 1}
                    aria-label={t('common.delete')}
                    className="flex h-10 w-full items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:border-slate-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={addRow}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('submit.addIdentifier')}</span>
          </button>
        </fieldset>

        {/* Case Details */}
        <fieldset className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <legend className="px-1 text-sm font-bold">{t('submit.detailsTitle')}</legend>

          <div>
            <label htmlFor="sub-title" className="mb-1 block text-xs font-semibold">
              {t('submit.reportTitleLabel')} *
            </label>
            <input
              id="sub-title"
              name="title"
              required
              minLength={6}
              maxLength={220}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('submit.reportTitlePlaceholder')}
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="sub-accused" className="mb-1 block text-xs font-semibold">
                {t('submit.accusedNameLabel')}
              </label>
              <input
                id="sub-accused"
                name="accusedName"
                value={accusedName}
                onChange={(e) => setAccusedName(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label htmlFor="sub-amount" className="mb-1 block text-xs font-semibold">
                {t('submit.amountLabel')}
              </label>
              <input
                id="sub-amount"
                name="amountVnd"
                type="text"
                inputMode="numeric"
                value={amountVnd}
                onChange={(e) => setAmountVnd(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label htmlFor="sub-date" className="mb-1 block text-xs font-semibold">
                {t('submit.incidentDateLabel')}
              </label>
              <input
                id="sub-date"
                name="incidentDate"
                type="date"
                value={incidentDate}
                onChange={(e) => setIncidentDate(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sub-desc" className="mb-1 block text-xs font-semibold">
              {t('submit.descriptionLabel')} *
            </label>
            <textarea
              id="sub-desc"
              name="description"
              required
              minLength={15}
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('submit.descriptionPlaceholder')}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </fieldset>

        {/* Evidence Images Uploader (Client WebP <= 350 KB) */}
        <fieldset className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <legend className="px-1 text-sm font-bold">{t('submit.evidenceTitle')}</legend>
          <p className="text-xs text-slate-500">{t('submit.evidenceHint')}</p>
          <div className="mt-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-blue-300 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
              <Upload className="h-4 w-4" />
              <span>{t('submit.uploadEvidenceBtn')} ({images.length}/6)</span>
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={images.length >= 6}
                onChange={handleImageFiles}
                className="visually-hidden"
              />
            </label>
          </div>
          {images.length > 0 && (
            <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
              {images.map((im, idx) => (
                <div key={idx} className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                  <img src={im.previewUrl} alt={`Evidence ${idx + 1}`} className="h-20 w-full object-cover" />
                  <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[10px] text-white">
                    {Math.round(im.sizeBytes / 1024)}KB
                  </span>
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={t('common.delete')}
                    className="absolute right-1 top-1 rounded bg-red-600 p-1 text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </fieldset>

        {/* Private Reporter Info & Legal Commitment */}
        <fieldset className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <legend className="px-1 text-sm font-bold">{t('submit.reporterTitle')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sub-rname" className="mb-1 block text-xs font-semibold">
                {t('submit.reporterNameLabel')}
              </label>
              <input
                id="sub-rname"
                name="reporterName"
                autoComplete="name"
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label htmlFor="sub-rcontact" className="mb-1 block text-xs font-semibold">
                {t('submit.reporterContactLabel')} *
              </label>
              <input
                id="sub-rcontact"
                name="reporterContact"
                required
                value={reporterContact}
                onChange={(e) => setReporterContact(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="flex items-start gap-2.5 pt-2">
            <input
              id="sub-legal"
              type="checkbox"
              required
              checked={legalConfirmed}
              onChange={(e) => setLegalConfirmed(e.target.checked)}
              className="mt-1 h-4 w-4 accent-red-600"
            />
            <label htmlFor="sub-legal" className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {t('submit.legalConfirm')}
            </label>
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-red-600 px-6 text-sm font-bold text-white shadow-md hover:bg-red-700 disabled:opacity-60"
        >
          <Send className="h-4 w-4" />
          <span>{submitting ? t('submit.submitting') : t('submit.submitBtn')}</span>
        </button>
      </form>
    </div>
  );
};
