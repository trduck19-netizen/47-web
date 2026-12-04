/**
 * Browser-side WebP Image Compressor (Lean Architecture Rule 3: <= 350 KB per evidence image)
 */

const MAX_BYTES = 340 * 1024; // stay safely under 350 KB server limit

export interface CompressedEvidenceImage {
  mimeType: string;
  base64: string;
  sizeBytes: number;
  previewUrl: string;
  caption?: string;
}

export async function compressImageToWebp(file: File): Promise<CompressedEvidenceImage> {
  const bitmap = await createImageBitmap(file);
  try {
    let maxSide = 1400;
    let quality = 0.82;
    let dataUrl = '';
    let mimeType = 'image/webp';
    let approxBytes = Infinity;

    for (let attempt = 0; attempt < 5; attempt++) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.drawImage(bitmap, 0, 0, width, height);

      dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl.startsWith('data:image/webp')) {
        mimeType = 'image/jpeg';
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      } else {
        mimeType = 'image/webp';
      }
      const b64 = dataUrl.split(',')[1] || '';
      approxBytes = Math.floor((b64.length * 3) / 4);
      if (approxBytes <= MAX_BYTES) {
        return {
          mimeType,
          base64: b64,
          sizeBytes: approxBytes,
          previewUrl: dataUrl,
        };
      }
      quality = Math.max(0.45, quality - 0.12);
      maxSide = Math.max(720, Math.round(maxSide * 0.8));
    }

    const b64 = dataUrl.split(',')[1] || '';
    return {
      mimeType,
      base64: b64,
      sizeBytes: approxBytes,
      previewUrl: dataUrl,
    };
  } finally {
    bitmap.close();
  }
}
