/**
 * Client-side EMVCo / VietQR TLV Parser & QR Image Decoder
 * Uses native BarcodeDetector when available, with lazy-loaded jsQR fallback for 100% browser support.
 */

export interface ClientVietQrResult {
  rawPayload: string;
  bankBin: string;
  accountNumber: string;
  amountVnd: number | null;
  memo: string | null;
}

function parseEmvTlv(payload: string): Map<string, string> {
  const map = new Map<string, string>();
  let idx = 0;
  while (idx + 4 <= payload.length) {
    const tag = payload.slice(idx, idx + 2);
    const len = parseInt(payload.slice(idx + 2, idx + 4), 10);
    if (!Number.isFinite(len) || len < 0 || idx + 4 + len > payload.length) break;
    map.set(tag, payload.slice(idx + 4, idx + 4 + len));
    idx += 4 + len;
  }
  return map;
}

export function parseVietQrClient(qrText: string): ClientVietQrResult | null {
  const payload = String(qrText || '').trim();
  if (!payload.startsWith('0002')) return null;
  const top = parseEmvTlv(payload);
  const m38 = top.get('38');
  if (!m38) return null;
  const sub38 = parseEmvTlv(m38);
  if ((sub38.get('00') || '').toUpperCase() !== 'A000000727') return null;
  const benef = sub38.get('01');
  if (!benef) return null;
  const subBenef = parseEmvTlv(benef);
  const bankBin = (subBenef.get('00') || '').trim();
  const accountNumber = (subBenef.get('01') || '').trim();
  if (!/^\d{6}$/.test(bankBin) || !accountNumber) return null;

  const amountRaw = top.get('54');
  const amountVnd = amountRaw && /^\d+(\.\d+)?$/.test(amountRaw) ? Math.round(Number(amountRaw)) : null;
  let memo: string | null = null;
  const m62 = top.get('62');
  if (m62) {
    const sub62 = parseEmvTlv(m62);
    memo = sub62.get('08') || sub62.get('01') || null;
  }
  return { rawPayload: payload, bankBin, accountNumber, amountVnd, memo };
}

export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  try {
    // Try native BarcodeDetector first when supported
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        const Detector = (window as any).BarcodeDetector;
        const detector = new Detector({ formats: ['qr_code'] });
        const detected = await detector.detect(bitmap);
        if (detected && detected[0]?.rawValue) {
          return String(detected[0].rawValue);
        }
      } catch {
        // Fallback to jsQR
      }
    }

    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const jsqrMod = await import('jsqr');
    const jsQR = jsqrMod.default || (jsqrMod as any);
    const code = jsQR(imgData.data, width, height, { inversionAttempts: 'attemptBoth' });
    return code?.data || null;
  } finally {
    bitmap.close();
  }
}

export async function decodeQrFromVideoFrame(video: HTMLVideoElement): Promise<string | null> {
  if (!video.videoWidth || !video.videoHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(800, video.videoWidth);
  canvas.height = Math.round((canvas.width / video.videoWidth) * video.videoHeight);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const jsqrMod = await import('jsqr');
  const jsQR = jsqrMod.default || (jsqrMod as any);
  const code = jsQR(imgData.data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
  return code?.data || null;
}
