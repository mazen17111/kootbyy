/**
 * Utilities for pasting, picking, and quickly sizing images
 * so they remain crisp while keeping storage and canvas rendering fast.
 */

export interface PreparedImage {
  dataUrl: string;
  width: number;
  height: number;
  name: string;
}

export async function prepareImageFile(
  blob: Blob,
  name = 'صورة ملصقة',
  maxDim = 1600
): Promise<PreparedImage> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image'));
    el.src = rawUrl;
  });

  const origW = img.naturalWidth || img.width || 600;
  const origH = img.naturalHeight || img.height || 400;
  const needsResize = origW > maxDim || origH > maxDim;

  if (!needsResize && rawUrl.length < 900_000) {
    return { dataUrl: rawUrl, width: origW, height: origH, name };
  }

  const ratio = Math.min(1, maxDim / Math.max(origW, origH));
  const targetW = Math.max(1, Math.round(origW * ratio));
  const targetH = Math.max(1, Math.round(origH * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: rawUrl, width: origW, height: origH, name };
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Preserve PNG for smaller transparent screenshots; JPEG for huge photos
  const preferPng = blob.type === 'image/png' && targetW * targetH <= 1_400_000;
  const dataUrl = preferPng
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', 0.88);

  return { dataUrl, width: targetW, height: targetH, name };
}

export function extractImageFilesFromClipboardEvent(e: ClipboardEvent): File[] {
  const items = e.clipboardData?.items;
  if (!items) return [];
  const files: File[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  return files;
}

export async function readImageFromClipboardApi(): Promise<Blob | null> {
  if (!navigator.clipboard || !navigator.clipboard.read) {
    return null;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        return await item.getType(imgType);
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function computeInsertedImageBox(
  naturalW: number,
  naturalH: number,
  containerW: number,
  containerH: number,
  maxRatioW = 0.62,
  maxRatioH = 0.56
): { x: number; y: number; w: number; h: number } {
  const maxW = Math.max(120, containerW * maxRatioW);
  const maxH = Math.max(120, containerH * maxRatioH);
  const scale = Math.min(1, maxW / Math.max(1, naturalW), maxH / Math.max(1, naturalH));
  const w = Math.max(60, Math.round(naturalW * scale));
  const h = Math.max(60, Math.round(naturalH * scale));
  return {
    x: Math.round((containerW - w) / 2),
    y: Math.round((containerH - h) / 2),
    w,
    h,
  };
}
