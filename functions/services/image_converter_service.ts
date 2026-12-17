import { decode, Image } from 'imagescript';

export interface WebpConvertResult {
  success: boolean;
  webpBytes?: Uint8Array;
  width?: number;
  height?: number;
  error?: string;
}

/**
 * Converts image formats (JPEG, PNG, GIF, BMP, etc.) into true WebP format.
 * Automatically resizes oversized images (exceeding 512px) to keep icon size <= 500KB.
 */
export async function convertToWebp(
  inputBytes: Uint8Array,
  maxDimension: number = 512
): Promise<WebpConvertResult> {
  try {
    const decoded: any = await decode(inputBytes);
    if (!decoded || !decoded.width || !decoded.height) {
      return { success: false, error: 'Unable to decode image data.' };
    }

    const origWidth = decoded.width;
    const origHeight = decoded.height;

    let targetWidth = origWidth;
    let targetHeight = origHeight;

    if (origWidth > maxDimension || origHeight > maxDimension) {
      if (origWidth >= origHeight) {
        targetWidth = maxDimension;
        targetHeight = Math.max(1, Math.round((origHeight * maxDimension) / origWidth));
      } else {
        targetHeight = maxDimension;
        targetWidth = Math.max(1, Math.round((origWidth * maxDimension) / origHeight));
      }
      decoded.resize(targetWidth, targetHeight);
    }

    // Encode to true WebP
    const webpUint8 = await decoded.encodeWebP(80);

    return {
      success: true,
      webpBytes: webpUint8,
      width: targetWidth,
      height: targetHeight,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Failed to convert image to WebP format',
    };
  }
}
