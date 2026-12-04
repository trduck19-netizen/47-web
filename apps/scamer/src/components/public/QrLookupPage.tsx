import React, { useEffect, useRef, useState } from 'react';
import { QrCode, Upload, Camera, Search, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import {
  decodeQrFromImageFile,
  decodeQrFromVideoFrame,
  parseVietQrClient,
  type ClientVietQrResult,
} from '../../utils/vietqrClient';

interface QrLookupPageProps {
  onLookupDecoded: (account: string, bankBin: string) => void;
}

export const QrLookupPage: React.FC<QrLookupPageProps> = ({ onLookupDecoded }) => {
  const { t, language } = useLanguage();
  const { bootstrap } = useBrand();
  const [rawPayload, setRawPayload] = useState('');
  const [decoded, setDecoded] = useState<ClientVietQrResult | null>(null);
  const [error, setError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const banks = bootstrap?.banks || [];
  const bankMatch = decoded ? banks.find((b) => b.bin === decoded.bankBin) : null;

  const stopCamera = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  const processQrText = (text: string) => {
    setError('');
    setRawPayload(text);
    const parsed = parseVietQrClient(text);
    if (!parsed) {
      setDecoded(null);
      setError(t('qr.errNotVietQr'));
      return;
    }
    setDecoded(parsed);
    stopCamera();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setDecoded(null);
    try {
      const qrText = await decodeQrFromImageFile(file);
      if (!qrText) {
        setError(t('qr.errNoQr'));
        return;
      }
      processQrText(qrText);
    } catch {
      setError(t('qr.errNoQr'));
    } finally {
      e.target.value = '';
    }
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 100);
      timerRef.current = window.setInterval(async () => {
        if (!videoRef.current) return;
        const found = await decodeQrFromVideoFrame(videoRef.current).catch(() => null);
        if (found) processQrText(found);
      }, 500);
    } catch {
      setError(t('qr.errCamera'));
    }
  };

  const handleManualDecode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawPayload.trim()) return;
    processQrText(rawPayload.trim());
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white">
          <QrCode className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold">{t('qr.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t('qr.subtitle')}</p>
        </div>
      </div>

      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center dark:border-slate-700 dark:bg-slate-900">
          <Upload className="mx-auto h-9 w-9 text-blue-600" />
          <h2 className="mt-3 font-bold">{t('qr.uploadTitle')}</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('qr.uploadHint')}</p>
          <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700">
            <Upload className="h-4 w-4" />
            <span>{t('qr.chooseImage')}</span>
            <input type="file" accept="image/*" onChange={handleFileChange} className="visually-hidden" />
          </label>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
          <Camera className="mx-auto h-9 w-9 text-emerald-600" />
          <h2 className="mt-3 font-bold">{t('qr.cameraBtn')}</h2>
          {cameraActive ? (
            <div className="mt-3">
              <video ref={videoRef} playsInline muted className="mx-auto h-40 w-full rounded-xl bg-black object-cover" />
              <button
                type="button"
                onClick={stopCamera}
                className="mt-3 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white"
              >
                {t('qr.stopCameraBtn')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startCamera}
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            >
              <Camera className="h-4 w-4" />
              <span>{t('qr.cameraBtn')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Paste Raw VietQR Payload */}
      <form
        onSubmit={handleManualDecode}
        className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <label htmlFor="qr-raw-payload" className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
          {t('qr.pastePayloadLabel')}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="qr-raw-payload"
            name="qrPayload"
            type="text"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={rawPayload}
            onChange={(e) => setRawPayload(e.target.value)}
            placeholder="00020101021138570010A000000727..."
            className="h-11 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="submit"
            className="h-11 shrink-0 rounded-xl bg-slate-900 px-5 text-xs font-bold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
          >
            {t('qr.decodeBtn')}
          </button>
        </div>
      </form>

      {error && (
        <div role="alert" className="mt-4 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {decoded && (
        <div className="mt-5 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-5 dark:border-emerald-800 dark:bg-emerald-950/50">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-extrabold">{t('qr.decodedTitle')}</h2>
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs opacity-70">{t('qr.bankLabel')}</dt>
              <dd className="font-bold">
                {bankMatch ? `${bankMatch.shortName} (${bankMatch.bin})` : decoded.bankBin}
              </dd>
            </div>
            <div>
              <dt className="text-xs opacity-70">{t('qr.accountLabel')}</dt>
              <dd className="font-mono font-extrabold">{decoded.accountNumber}</dd>
            </div>
            {decoded.amountVnd && (
              <div>
                <dt className="text-xs opacity-70">{t('qr.amountLabel')}</dt>
                <dd className="font-bold">
                  {decoded.amountVnd.toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} {t('common.vnd')}
                </dd>
              </div>
            )}
            {decoded.memo && (
              <div>
                <dt className="text-xs opacity-70">{t('qr.memoLabel')}</dt>
                <dd className="font-medium">{decoded.memo}</dd>
              </div>
            )}
          </dl>
          <button
            type="button"
            onClick={() => onLookupDecoded(decoded.accountNumber, decoded.bankBin)}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
          >
            <Search className="h-4 w-4" />
            <span>{t('qr.lookupNowBtn')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
