/**
 * Shared decoded image cache across the entire app (BookEditor, FastPageCanvas,
 * PageThumbnail, PdfElementEditor, and PDF export).
 * Eliminates repeated base64 decoding on every render or keystroke.
 */

const decodedCache = new Map<string, HTMLImageElement>();
const inflightCache = new Map<string, Promise<HTMLImageElement>>();

export function getCachedImageSync(src?: string): HTMLImageElement | null {
  if (!src) return null;
  const img = decodedCache.get(src);
  if (img && img.complete && img.naturalWidth > 0) {
    return img;
  }
  return null;
}

export function loadCachedImage(src: string): Promise<HTMLImageElement> {
  const existing = getCachedImageSync(src);
  if (existing) return Promise.resolve(existing);

  const pending = inflightCache.get(src);
  if (pending) return pending;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      const finish = () => {
        decodedCache.set(src, img);
        inflightCache.delete(src);
        resolve(img);
      };
      if (typeof img.decode === 'function') {
        img.decode().then(finish).catch(finish);
      } else {
        finish();
      }
    };
    img.onerror = (err) => {
      inflightCache.delete(src);
      reject(err);
    };
    img.src = src;
  });

  inflightCache.set(src, promise);
  return promise;
}

export function prewarmImageCache(src?: string): void {
  if (!src || decodedCache.has(src) || inflightCache.has(src)) return;
  loadCachedImage(src).catch(() => {});
}
