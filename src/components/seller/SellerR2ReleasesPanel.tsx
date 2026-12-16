import React, { useCallback, useEffect, useState } from 'react';
import { Upload, Trash2, FileArchive, ShieldCheck, AlertCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface ReleaseItem {
  id: string;
  version: string;
  file_name: string;
  file_size_bytes: number;
  sha256_hex: string;
  changelog?: string | null;
  status: string;
  created_at: string;
}

interface SellerR2ReleasesPanelProps {
  productId?: string;
  getHeaders: () => Record<string, string>;
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SellerR2ReleasesPanel: React.FC<SellerR2ReleasesPanelProps> = ({ productId, getHeaders }) => {
  const { t } = useLanguage();
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [r2Configured, setR2Configured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [version, setVersion] = useState<string>('1.0.0');
  const [changelog, setChangelog] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadReleases = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/seller/products/${encodeURIComponent(productId)}/releases`, {
        headers: getHeaders(),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setReleases(Array.isArray(data.releases) ? data.releases : []);
        setR2Configured(Boolean(data.r2_configured));
      }
    } catch {
      // keep silent in modal
    } finally {
      setLoading(false);
    }
  }, [productId, getHeaders]);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  if (!productId) {
    return (
      <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{t('r2Releases.saveProductFirst')}</span>
      </div>
    );
  }

  const handleUpload = async () => {
    if (!selectedFile) {
      setFeedback({ kind: 'err', text: t('r2Releases.fileRequired') });
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      const baseHeaders = { ...getHeaders() };
      delete baseHeaders['Content-Type'];
      const res = await fetch(
        `/api/seller/products/${encodeURIComponent(productId)}/releases?version=${encodeURIComponent(version.trim())}&file_name=${encodeURIComponent(selectedFile.name)}&changelog=${encodeURIComponent(changelog.trim())}`,
        {
          method: 'POST',
          headers: {
            ...baseHeaders,
            'Content-Type': selectedFile.type || 'application/octet-stream',
            'X-Release-Version': encodeURIComponent(version.trim()),
            'X-File-Name': encodeURIComponent(selectedFile.name),
            'X-Release-Changelog': encodeURIComponent(changelog.trim()),
          },
          body: selectedFile,
        }
      );
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setFeedback({ kind: 'ok', text: t('r2Releases.uploadSuccess') });
        setSelectedFile(null);
        setChangelog('');
        await loadReleases();
      } else {
        setFeedback({ kind: 'err', text: data?.error || t('r2Releases.uploadFailed') });
      }
    } catch {
      setFeedback({ kind: 'err', text: t('r2Releases.uploadFailed') });
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (releaseId: string) => {
    try {
      const res = await fetch(
        `/api/seller/products/${encodeURIComponent(productId)}/releases/${encodeURIComponent(releaseId)}`,
        { method: 'DELETE', headers: getHeaders() }
      );
      if (res.ok) {
        await loadReleases();
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="p-3 rounded-xl border border-border bg-background/80 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-extrabold text-foreground">
          <FileArchive className="w-4 h-4 text-primary shrink-0" />
          <span>{t('r2Releases.title')}</span>
        </div>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
          {r2Configured ? t('r2Releases.r2Ready') : t('r2Releases.r2OptionalPending')}
        </span>
      </div>

      <p className="text-[11px] text-muted-foreground">{t('r2Releases.subtitle')}</p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          type="text"
          value={version}
          onChange={(e) => setVersion(e.target.value)}
          placeholder="1.0.0"
          className="px-2.5 py-1.5 rounded-lg border border-border bg-background font-mono"
          aria-label={t('r2Releases.versionLabel')}
        />
        <input
          type="text"
          value={changelog}
          onChange={(e) => setChangelog(e.target.value)}
          placeholder={t('r2Releases.changelogPlaceholder')}
          className="px-2.5 py-1.5 rounded-lg border border-border bg-background sm:col-span-2"
          aria-label={t('r2Releases.changelogLabel')}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          className="text-[11px] flex-1 min-w-0"
          aria-label={t('r2Releases.chooseFile')}
        />
        <button
          type="button"
          onClick={handleUpload}
          disabled={uploading || !selectedFile}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold disabled:opacity-50 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{uploading ? t('r2Releases.uploading') : t('r2Releases.uploadBtn')}</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${
            feedback.kind === 'ok'
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <p className="text-[11px] text-muted-foreground">{t('r2Releases.loading')}</p>
      ) : releases.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{t('r2Releases.empty')}</p>
      ) : (
        <div className="space-y-1.5 max-h-40 overflow-y-auto">
          {releases.map((rel) => (
            <div
              key={rel.id}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border bg-card/50"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-bold text-foreground">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="font-mono">v{rel.version}</span>
                  <span className="truncate">{rel.file_name}</span>
                  <span className="text-[10px] text-muted-foreground shrink-0">
                    ({formatBytesCompact(rel.file_size_bytes)})
                  </span>
                </div>
                <p className="text-[10px] font-mono text-muted-foreground truncate">
                  SHA-256: {rel.sha256_hex.slice(0, 16)}…
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(rel.id)}
                className="p-1 rounded hover:bg-red-500/10 text-muted-foreground hover:text-red-500 cursor-pointer shrink-0"
                title={t('r2Releases.deleteRelease')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
