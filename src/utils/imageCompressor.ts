export interface CompressedImageResult {
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
}

const MAX_WIDTH = 1600;
const INITIAL_QUALITY = 0.8;
const TARGET_MAX_BYTES = 450 * 1024; // ~450KB soft target for sharp 1600px text & OMR bubbles

/**
 * Estimates decoded byte length from a base64 JPEG data URL.
 */
function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.floor((base64Len * 3) / 4);
}

/**
 * Compresses an HTMLCanvasElement into a fast ~1600px / 80% JPEG data URL.
 */
export function compressCanvasToJpeg(
  sourceCanvas: HTMLCanvasElement,
  maxWidth = MAX_WIDTH,
  quality = INITIAL_QUALITY,
): CompressedImageResult {
  const ratio = sourceCanvas.width > maxWidth ? maxWidth / sourceCanvas.width : 1;
  const width = Math.max(1, Math.round(sourceCanvas.width * ratio));
  const height = Math.max(1, Math.round(sourceCanvas.height * ratio));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    const fallback = sourceCanvas.toDataURL('image/jpeg', quality);
    return {dataUrl: fallback, sizeBytes: estimateDataUrlBytes(fallback), width: sourceCanvas.width, height: sourceCanvas.height};
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(sourceCanvas, 0, 0, width, height);

  let q = quality;
  let dataUrl = outCanvas.toDataURL('image/jpeg', q);
  let sizeBytes = estimateDataUrlBytes(dataUrl);

  // If image is dense/noisy and exceeds soft target, step quality down slightly without blurring text
  while (sizeBytes > TARGET_MAX_BYTES && q > 0.6) {
    q = Math.round((q - 0.08) * 100) / 100;
    dataUrl = outCanvas.toDataURL('image/jpeg', q);
    sizeBytes = estimateDataUrlBytes(dataUrl);
  }

  return {dataUrl, sizeBytes, width, height};
}

/**
 * Compresses a File/Blob image client-side using HTML5 Canvas.
 */
export async function compressImageFile(file: File | Blob): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const ratio = img.naturalWidth > MAX_WIDTH ? MAX_WIDTH / img.naturalWidth : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * ratio));
    const height = Math.max(1, Math.round(img.naturalHeight * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    return compressCanvasToJpeg(canvas, MAX_WIDTH, INITIAL_QUALITY);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
