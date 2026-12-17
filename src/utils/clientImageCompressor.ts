/**
 * Client-side Image Optimization & Compression Utility (Group 2)
 * Universal Mall Homepage Sections Management
 * 
 * - Converts images to standard WebP
 * - Scales down to maximum dimensions: Banner (1200px / 300KB), Icon/Small (400px / 100KB)
 * - Measures payload size before and after compression
 * - Safe fallback: returns original file if browser does not support WebP canvas encoding
 */

export type TargetImageType = 'banner' | 'icon';

export interface CompressionOptions {
  targetType: TargetImageType;
  maxBannerDimension?: number;   // default: 1200
  maxIconDimension?: number;     // default: 400
  maxBannerSizeBytes?: number;   // default: 300 * 1024 (300KB)
  maxIconSizeBytes?: number;     // default: 100 * 1024 (100KB)
  initialQuality?: number;       // default: 0.82
}

export interface ClientCompressionResult {
  success: boolean;
  blob: Blob;
  base64: string;
  dataUrl: string; // Synchronized alias for base64 to prevent wiring issues
  fileName: string;
  originalSizeBytes: number;
  compressedSizeBytes: number;
  reductionPercentage: number;
  width: number;
  height: number;
  format: string;
  isCompressed: boolean;
  warning?: string;
  error?: string;
}

export const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
];

export const DISALLOWED_IMAGE_TYPES = [
  'image/svg+xml',
  'image/svg',
];

/**
 * Converts a base64 dataUrl into a standard browser File object
 */
export function dataUrlToFile(dataUrl: string, filename = 'image.webp'): File {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
  const binaryStr = atob(parts[1] || parts[0]);
  let len = binaryStr.length;
  const u8arr = new Uint8Array(len);
  while (len--) {
    u8arr[len] = binaryStr.charCodeAt(len);
  }
  return new File([u8arr], filename, { type: mime });
}

/**
 * Validates image file type, safety, and size before processing
 */
export function validateImageFile(file: File): { valid: boolean; error?: string } {
  if (!file) {
    return { valid: false, error: 'File does not exist.' };
  }

  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  // Strictly block SVG uploads (prevent SVG script injection XSS)
  if (DISALLOWED_IMAGE_TYPES.includes(type) || name.endsWith('.svg')) {
    return {
      valid: false,
      error: 'SVG format is blocked for security. Please use WebP, PNG, or JPG.',
    };
  }

  const isAllowed = ALLOWED_IMAGE_TYPES.includes(type) ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.png') ||
    name.endsWith('.webp') ||
    name.endsWith('.gif') ||
    name.endsWith('.avif');

  if (!isAllowed) {
    return {
      valid: false,
      error: 'Only WebP, PNG, JPG/JPEG, GIF, and AVIF image formats are accepted.',
    };
  }

  // Initial raw upload limit: 10MB max
  if (file.size > 10 * 1024 * 1024) {
    return {
      valid: false,
      error: `Original image is too large (${(file.size / (1024 * 1024)).toFixed(1)}MB). Maximum pre-compression size is 10MB.`,
    };
  }

  return { valid: true };
}

/**
 * Compresses and converts an image to WebP client-side using HTML5 Canvas
 */
export async function compressImageOnClient(
  fileInput: File | Blob | string,
  optionsInput: CompressionOptions | TargetImageType
): Promise<ClientCompressionResult> {
  const options: CompressionOptions = typeof optionsInput === 'string'
    ? { targetType: optionsInput }
    : optionsInput;
  const file: File = typeof fileInput === 'string'
    ? dataUrlToFile(fileInput, `client_img_${Date.now()}.png`)
    : fileInput instanceof File
    ? fileInput
    : new File([fileInput], `client_img_${Date.now()}.png`, { type: fileInput.type || 'image/png' });

  const originalSize = file.size;
  const isBanner = options.targetType === 'banner';
  const maxDim = isBanner
    ? (options.maxBannerDimension || 1200)
    : (options.maxIconDimension || 400);
  const maxSize = isBanner
    ? (options.maxBannerSizeBytes || 300 * 1024)
    : (options.maxIconSizeBytes || 100 * 1024);

  // Fallback helper when browser lacks WebP canvas support or encounters an error
  const createFallbackResult = async (errorMsg?: string): Promise<ClientCompressionResult> => {
    const reader = new FileReader();
    const base64: string = await new Promise((resolve) => {
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(file);
    });

    return {
      success: true,
      blob: file,
      base64,
      dataUrl: base64,
      fileName: file.name,
      originalSizeBytes: originalSize,
      compressedSizeBytes: originalSize,
      reductionPercentage: 0,
      width: 0,
      height: 0,
      format: file.type || 'image/jpeg',
      isCompressed: false,
      warning: errorMsg || 'Browser does not support WebP compression; keeping original file for server processing.',
    };
  };

  try {
    // 1. Create an object URL and load into HTMLImageElement
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to load image data into Canvas.'));
      img.src = objectUrl;
    });

    URL.revokeObjectURL(objectUrl);

    let origWidth = img.naturalWidth || img.width;
    let origHeight = img.naturalHeight || img.height;

    if (!origWidth || !origHeight) {
      return await createFallbackResult('Invalid image dimensions.');
    }

    // 2. Compute resized dimensions while preserving aspect ratio
    let targetWidth = origWidth;
    let targetHeight = origHeight;

    if (origWidth > maxDim || origHeight > maxDim) {
      if (origWidth >= origHeight) {
        targetWidth = maxDim;
        targetHeight = Math.max(1, Math.round((origHeight * maxDim) / origWidth));
      } else {
        targetHeight = maxDim;
        targetWidth = Math.max(1, Math.round((origWidth * maxDim) / origHeight));
      }
    }

    // 3. Initialize Canvas and draw resized image
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return await createFallbackResult('Failed to initialize Canvas 2D context.');
    }

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    // 4. Encode to WebP and step down quality if output still exceeds maxSize
    let quality = options.initialQuality || 0.82;
    let compressedBlob: Blob | null = null;

    // Attempt encoding with initial quality
    const getBlob = (q: number): Promise<Blob | null> =>
      new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', q));

    compressedBlob = await getBlob(quality);

    // Verify browser actually produced a WebP blob
    if (!compressedBlob || compressedBlob.type !== 'image/webp') {
      // Fallback to JPEG if WebP encoding is unsupported on older browsers
      compressedBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    }

    if (!compressedBlob) {
      return await createFallbackResult('Browser failed to export Blob from Canvas.');
    }

    // If payload still exceeds target budget, progressively lower quality
    if (compressedBlob.size > maxSize && quality > 0.6) {
      quality = 0.65;
      const retryBlob = await getBlob(quality);
      if (retryBlob && retryBlob.size < compressedBlob.size) {
        compressedBlob = retryBlob;
      }
    }

    if (compressedBlob.size > maxSize && quality > 0.55) {
      quality = 0.50;
      const retryBlob = await getBlob(quality);
      if (retryBlob && retryBlob.size < compressedBlob.size) {
        compressedBlob = retryBlob;
      }
    }

    const compressedSize = compressedBlob.size;
    const reduction = Math.max(0, Math.round(((originalSize - compressedSize) / originalSize) * 100));

    // Convert Blob to base64 data URL
    const reader = new FileReader();
    const base64: string = await new Promise((resolve) => {
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(compressedBlob!);
    });

    // Generate output filename with .webp extension
    const baseName = file.name.replace(/\.[^/.]+$/, '');
    const newFileName = `${baseName}.webp`;

    const isWithinLimits = compressedSize <= maxSize;

    return {
      success: true,
      blob: compressedBlob,
      base64,
      dataUrl: base64,
      fileName: newFileName,
      originalSizeBytes: originalSize,
      compressedSizeBytes: compressedSize,
      reductionPercentage: reduction,
      width: targetWidth,
      height: targetHeight,
      format: compressedBlob.type,
      isCompressed: true,
      warning: !isWithinLimits
        ? `Compressed image (${(compressedSize / 1024).toFixed(0)}KB) still exceeds the recommended limit (${(maxSize / 1024).toFixed(0)}KB). You may still save or pick a lighter image.`
        : undefined,
    };
  } catch (err: any) {
    return await createFallbackResult(err?.message);
  }
}

/**
 * Formats file byte size into human-readable units (B, KB, MB)
 */
export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
