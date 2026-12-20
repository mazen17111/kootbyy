import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Book, BookPage, CanvasText } from '../types/book';
import { DEFAULT_PAGE_HEIGHT, DEFAULT_PAGE_WIDTH } from './constants';
import {
  formatPageCount,
  generateId,
  getRawPdf,
  resolveBookCoverImage,
  saveRawPdf,
} from './db';
import { loadCachedImage } from './imageCache';
import { detectTextDirection, renderFullPageToContext } from './shapeRenderer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

// In-memory PDFDocumentProxy cache so page extraction & re-rendering are instantaneous
const pdfDocCache = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();

function getCachedPdfDocFromBytes(rawPdfId: string, bytes: ArrayBuffer): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = pdfDocCache.get(rawPdfId);
  if (existing) return existing;
  // Pass a copy so pdfjs worker transfer never detaches caller's buffer
  const copy = bytes.slice(0);
  const promise = pdfjsLib.getDocument({ data: copy }).promise;
  pdfDocCache.set(rawPdfId, promise);
  promise.catch(() => pdfDocCache.delete(rawPdfId));
  return promise;
}

async function getPdfDocById(rawPdfId: string): Promise<pdfjsLib.PDFDocumentProxy | null> {
  const existing = pdfDocCache.get(rawPdfId);
  if (existing) return existing;
  const record = await getRawPdf(rawPdfId).catch(() => null);
  if (!record?.data) return null;
  return getCachedPdfDocFromBytes(rawPdfId, record.data);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return loadCachedImage(src);
}

export async function renderCoverCanvas(
  book: Book,
  width = DEFAULT_PAGE_WIDTH,
  height = DEFAULT_PAGE_HEIGHT,
  scale = 2
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // Base cover color
  ctx.fillStyle = book.color || '#1E3A5F';
  ctx.fillRect(0, 0, width, height);

  // Optional cover photo
  const coverSrc = resolveBookCoverImage(book);
  if (coverSrc) {
    try {
      const img = await loadImage(coverSrc);
      const imgRatio = img.naturalWidth / img.naturalHeight;
      const boxRatio = width / height;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      let sx = 0;
      let sy = 0;
      if (imgRatio > boxRatio) {
        sw = sh * boxRatio;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = sw / boxRatio;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);

      // Measured dark gradient scrim for crisp readable Arabic cover title
      const grad = ctx.createLinearGradient(0, height * 0.45, 0, height);
      grad.addColorStop(0, 'rgba(15, 23, 42, 0.05)');
      grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.6)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    } catch {
      // Fall back to solid book color
    }
  } else {
    // Refined hairline frame for cloth cover without photo
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(56, 56, width - 112, height - 112);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(68, 68, width - 136, height - 136);

    // Subtle geometric crest
    ctx.save();
    ctx.translate(width / 2, height * 0.36);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -48);
    ctx.lineTo(48, 0);
    ctx.lineTo(0, 48);
    ctx.lineTo(-48, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Book title
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 62px "Amiri", Georgia, serif';

  const titleLines = wrapSimple(ctx, book.title, width - 144);
  const baseY = coverSrc ? height - 180 - (titleLines.length - 1) * 76 : height * 0.56;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, width - 72, baseY + idx * 76);
  });

  if (book.subtitle) {
    ctx.font = '400 24px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.fillText(book.subtitle, width - 72, baseY + titleLines.length * 76 + 18);
  }

  // Quiet bottom imprint
  ctx.font = '400 18px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.fillText(`كتبي · ${formatPageCount(book.pages.length)}`, width - 72, height - 76);
  ctx.restore();

  return canvas;
}

function wrapSimple(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width <= maxW) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function renderPageToCanvas(
  page: BookPage,
  scale = 2
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.width * scale);
  canvas.height = Math.round(page.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  let bgImg: HTMLImageElement | null = null;
  if (page.backgroundImage && !page.hideBackground) {
    try {
      bgImg = await loadImage(page.backgroundImage);
    } catch {
      bgImg = null;
    }
  }

  // Ensure all inserted images are decoded before exporting
  const extraImages = new Map<string, HTMLImageElement>();
  if (page.images && page.images.length > 0) {
    await Promise.all(
      page.images
        .filter((im) => !im.hidden)
        .map(async (im) => {
          try {
            const el = await loadImage(im.dataUrl);
            extraImages.set(im.dataUrl, el);
          } catch {
            // Skip broken image
          }
        })
    );
  }

  renderFullPageToContext(ctx, page, bgImg, extraImages);
  return canvas;
}

export interface ExportPdfOptions {
  includeCover: boolean;
  scale: number; // 1.5 normal, 2.2 high
}

export async function exportBookToPdf(
  book: Book,
  options: ExportPdfOptions,
  onProgress?: (current: number, total: number, label: string) => void
): Promise<void> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const totalSteps = (options.includeCover ? 1 : 0) + book.pages.length;
  let step = 0;

  const firstW = DEFAULT_PAGE_WIDTH;
  const firstH = DEFAULT_PAGE_HEIGHT;
  const doc = new jsPDF({
    orientation: firstW > firstH ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [firstW, firstH],
    compress: true,
  });

  let isFirstPdfPage = true;

  if (options.includeCover) {
    step += 1;
    onProgress?.(step, totalSteps, 'جارٍ تجهيز غلاف الكتاب...');
    const coverCanvas = await renderCoverCanvas(book, firstW, firstH, options.scale);
    const imgData = coverCanvas.toDataURL('image/jpeg', 0.92);
    doc.addImage(imgData, 'JPEG', 0, 0, firstW, firstH, undefined, 'FAST');
    isFirstPdfPage = false;
  }

  for (let i = 0; i < book.pages.length; i++) {
    const page = book.pages[i];
    step += 1;
    onProgress?.(step, totalSteps, `جارٍ تجهيز الصفحة ${i + 1} من ${book.pages.length}...`);

    const pageCanvas = await renderPageToCanvas(page, options.scale);
    const imgData = pageCanvas.toDataURL('image/jpeg', 0.92);

    const orientation = page.width > page.height ? 'landscape' : 'portrait';
    if (isFirstPdfPage) {
      doc.deletePage(1);
      doc.addPage([page.width, page.height], orientation);
      isFirstPdfPage = false;
    } else {
      doc.addPage([page.width, page.height], orientation);
    }

    doc.addImage(imgData, 'JPEG', 0, 0, page.width, page.height, undefined, 'FAST');
  }

  const safeName = (book.title || 'كتبي').replace(/[\\/:*?"<>|]+/g, '_').trim();
  doc.save(`${safeName}.pdf`);
}

export interface RenderedPdfPageInfo {
  dataUrl: string;
  width: number;
  height: number;
  name: string;
  rawPdfId: string;
  pdfPageIndex: number;
}

async function renderSinglePdfPage(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNum: number,
  fileName: string,
  rawPdfId: string
): Promise<RenderedPdfPageInfo> {
  const pdfPage = await pdf.getPage(pageNum);
  const baseVp = pdfPage.getViewport({ scale: 1 });
  // Target crisp ~1120px width for fast rendering & sharp display without bloating memory
  const targetPixelW = baseVp.width > baseVp.height ? 1280 : 1080;
  const renderScale = Math.min(1.8, Math.max(0.85, targetPixelW / baseVp.width));
  const viewport = pdfPage.getViewport({ scale: renderScale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await pdfPage.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  // Slightly faster JPEG compression (0.8) dramatically reduces size & upload/save speed
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  // Release canvas GPU buffer immediately
  canvas.width = 0;
  canvas.height = 0;

  const ratio = viewport.width / viewport.height;
  const width = ratio > 1 ? 1050 : DEFAULT_PAGE_WIDTH;
  const height = Math.round(width / ratio);

  return {
    dataUrl,
    width,
    height,
    name: `${fileName} - صفحة ${pageNum}`,
    rawPdfId,
    pdfPageIndex: pageNum,
  };
}

/**
 * Ultra-fast progressive PDF importer:
 * - Reads ArrayBuffer ONCE (never double-reads with FileReader).
 * - Saves raw PDF bytes asynchronously in IndexedDB for instant "تعديل pdf" extraction later.
 * - Renders Page 1 FIRST and hands it back immediately so the user can start writing in <0.5s!
 * - Renders remaining pages concurrently in batches of 3 in the background.
 */
export async function fastImportPdfProgressive(
  file: File,
  callbacks: {
    onFirstPage: (first: RenderedPdfPageInfo, totalPages: number, rawPdfId: string) => void;
    onBatch: (pages: RenderedPdfPageInfo[], done: number, totalPages: number) => void;
  }
): Promise<RenderedPdfPageInfo[]> {
  const rawPdfId = generateId('rawpdf');
  const arrayBuffer = await file.arrayBuffer();

  // Persist raw PDF binary in IndexedDB in the background (non-blocking for UI!)
  saveRawPdf(rawPdfId, file.name, arrayBuffer.slice(0)).catch(() => {});

  const pdf = await getCachedPdfDocFromBytes(rawPdfId, arrayBuffer);
  const total = pdf.numPages;

  // 1) Render Page 1 immediately!
  const first = await renderSinglePdfPage(pdf, 1, file.name, rawPdfId);
  callbacks.onFirstPage(first, total, rawPdfId);

  const all: RenderedPdfPageInfo[] = [first];
  const BATCH_SIZE = 3;

  // 2) Render remaining pages in fast parallel batches!
  for (let start = 2; start <= total; start += BATCH_SIZE) {
    const end = Math.min(total, start + BATCH_SIZE - 1);
    const nums: number[] = [];
    for (let n = start; n <= end; n++) nums.push(n);

    const batch = await Promise.all(
      nums.map((n) => renderSinglePdfPage(pdf, n, file.name, rawPdfId))
    );
    all.push(...batch);
    callbacks.onBatch(batch, all.length, total);

    // Yield one frame so writing/scrolling stays buttery smooth during background import
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }

  return all;
}

export async function importPdfAsPages(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<RenderedPdfPageInfo[]> {
  const rawPdfId = generateId('rawpdf');
  const arrayBuffer = await file.arrayBuffer();
  saveRawPdf(rawPdfId, file.name, arrayBuffer.slice(0)).catch(() => {});

  const pdf = await getCachedPdfDocFromBytes(rawPdfId, arrayBuffer);
  const total = pdf.numPages;
  const results: RenderedPdfPageInfo[] = [];
  const BATCH_SIZE = 3;

  for (let start = 1; start <= total; start += BATCH_SIZE) {
    const end = Math.min(total, start + BATCH_SIZE - 1);
    onProgress?.(start, total);
    const nums: number[] = [];
    for (let n = start; n <= end; n++) nums.push(n);
    const batch = await Promise.all(
      nums.map((n) => renderSinglePdfPage(pdf, n, file.name, rawPdfId))
    );
    results.push(...batch);
    onProgress?.(end, total);
  }

  return results;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Samples local background color around a text bounding box and dominant dark/ink color inside it.
 */
function sampleRegionColors(
  imgCtx: CanvasRenderingContext2D | null,
  x: number,
  y: number,
  w: number,
  h: number,
  fallbackBg: string
): { bgFill: string; inkColor: string } {
  if (!imgCtx) return { bgFill: fallbackBg || '#FFFFFF', inkColor: '#171C26' };
  const cw = imgCtx.canvas.width;
  const ch = imgCtx.canvas.height;

  try {
    // Sample thin border pixels slightly outside the text box to detect true background color
    const borderPoints = [
      [Math.max(0, x - 3), Math.max(0, y + h / 2)],
      [Math.min(cw - 1, x + w + 3), Math.max(0, y + h / 2)],
      [Math.min(cw - 1, Math.max(0, x + w / 2)), Math.max(0, y - 3)],
      [Math.min(cw - 1, Math.max(0, x + w / 2)), Math.min(ch - 1, y + h + 3)],
    ];
    let br = 0;
    let bg = 0;
    let bb = 0;
    let bCount = 0;
    for (const [px, py] of borderPoints) {
      const d = imgCtx.getImageData(Math.floor(px), Math.floor(py), 1, 1).data;
      br += d[0];
      bg += d[1];
      bb += d[2];
      bCount++;
    }
    const bgR = br / Math.max(1, bCount);
    const bgG = bg / Math.max(1, bCount);
    const bgB = bb / Math.max(1, bCount);
    const bgFill = rgbToHex(bgR, bgG, bgB);

    // Sample pixels inside the box to find strongest contrasting pixel color (real ink color!)
    const rx = Math.max(0, Math.floor(x));
    const ry = Math.max(0, Math.floor(y));
    const rw = Math.max(1, Math.min(cw - rx, Math.ceil(w)));
    const rh = Math.max(1, Math.min(ch - ry, Math.ceil(h)));
    const data = imgCtx.getImageData(rx, ry, rw, rh).data;

    let bestDist = 0;
    let ir = 23;
    let ig = 28;
    let ib = 38;
    const step = Math.max(4, Math.floor(data.length / (4 * 350)) * 4);
    for (let i = 0; i < data.length; i += step) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      if (dist > bestDist) {
        bestDist = dist;
        ir = r;
        ig = g;
        ib = b;
      }
    }

    const inkColor = bestDist > 38 ? rgbToHex(ir, ig, ib) : '#171C26';
    return { bgFill, inkColor };
  } catch {
    return { bgFill: fallbackBg || '#FFFFFF', inkColor: '#171C26' };
  }
}

/**
 * Extracts real editable PDF text elements (grouped cleanly by line) with accurate position,
 * font size, bold/italic hints, direction, sampled ink color, and auto-masking origRect.
 */
export async function extractPdfPageElements(page: BookPage): Promise<CanvasText[]> {
  if (!page.rawPdfId || !page.pdfPageIndex) return [];
  const pdf = await getPdfDocById(page.rawPdfId);
  if (!pdf) return [];

  const pdfPage = await pdf.getPage(page.pdfPageIndex);
  const baseVp = pdfPage.getViewport({ scale: 1 });
  const scaleX = page.width / baseVp.width;
  const scaleY = page.height / baseVp.height;
  const vp = pdfPage.getViewport({ scale: scaleX });

  // Prepare sampling canvas from page backgroundImage to detect true ink & background colors
  let imgCtx: CanvasRenderingContext2D | null = null;
  if (page.backgroundImage) {
    try {
      const bgImg = await loadImage(page.backgroundImage);
      const sCanvas = document.createElement('canvas');
      sCanvas.width = page.width;
      sCanvas.height = page.height;
      const sCtx = sCanvas.getContext('2d', { willReadFrequently: true });
      if (sCtx) {
        sCtx.fillStyle = page.paperColor || '#FFFFFF';
        sCtx.fillRect(0, 0, page.width, page.height);
        sCtx.drawImage(bgImg, 0, 0, page.width, page.height);
        imgCtx = sCtx;
      }
    } catch {
      imgCtx = null;
    }
  }

  const content = await pdfPage.getTextContent();
  const styles = (content.styles || {}) as Record<string, { fontFamily?: string }>;

  interface RawItem {
    str: string;
    x: number;
    y: number;
    w: number;
    h: number;
    fontSize: number;
    fontName: string;
    bold: boolean;
    italic: boolean;
  }

  const rawItems: RawItem[] = [];
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    if (!str || !str.trim()) continue;

    // Transform PDF coords [a,b,c,d,e,f] into viewport coordinates
    const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
    const fontH = Math.max(8, Math.hypot(tx[2], tx[3]) || Math.abs(item.height * scaleY) || 14);
    const x = tx[4];
    const y = tx[5] - fontH * 0.9;
    const w = Math.max(8, item.width * scaleX);
    const h = Math.max(fontH * 1.15, item.height * scaleY || fontH * 1.15);

    const fontStyle = styles[item.fontName]?.fontFamily || '';
    const fn = `${item.fontName} ${fontStyle}`.toLowerCase();
    const bold = fn.includes('bold') || fn.includes('black') || fn.includes('heavy') || fn.includes('bd');
    const italic = fn.includes('italic') || fn.includes('oblique');

    rawItems.push({ str, x, y, w, h, fontSize: fontH, fontName: fn, bold, italic });
  }

  // Group items sharing approximately the same vertical line into clean editable phrases/lines
  rawItems.sort((a, b) => {
    const dy = a.y - b.y;
    if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.55) return dy;
    return a.x - b.x;
  });

  const groups: RawItem[][] = [];
  for (const it of rawItems) {
    const lastGroup = groups[groups.length - 1];
    if (!lastGroup) {
      groups.push([it]);
      continue;
    }
    const ref = lastGroup[lastGroup.length - 1];
    const sameLine = Math.abs(it.y - ref.y) <= Math.max(ref.fontSize, it.fontSize) * 0.55;
    const gap = it.x - (ref.x + ref.w);
    const similarSize = Math.abs(it.fontSize - ref.fontSize) <= 5;
    // Split columns far apart horizontally (> 3.2x font size)
    if (sameLine && similarSize && gap > -ref.fontSize && gap < ref.fontSize * 3.2) {
      lastGroup.push(it);
    } else {
      groups.push([it]);
    }
  }

  const results: CanvasText[] = [];
  for (const group of groups) {
    const minX = Math.min(...group.map((g) => g.x));
    const minY = Math.min(...group.map((g) => g.y));
    const maxX = Math.max(...group.map((g) => g.x + g.w));
    const maxY = Math.max(...group.map((g) => g.y + g.h));
    const avgFont = group.reduce((s, g) => s + g.fontSize, 0) / group.length;
    const isBold = group.some((g) => g.bold);
    const isItalic = group.some((g) => g.italic);

    // Join text smartly respecting spaces
    const hasArabic = group.some((g) => detectTextDirection(g.str) === 'rtl');
    const ordered = hasArabic ? [...group].sort((a, b) => b.x - a.x) : group;
    const text = ordered
      .map((g) => g.str.trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;

    const w = Math.max(44, Math.min(page.width - minX, maxX - minX + 14));
    const h = Math.max(avgFont * 1.25, maxY - minY + 4);
    const colors = sampleRegionColors(imgCtx, minX, minY, maxX - minX, h, page.paperColor || '#FFFFFF');

    results.push({
      id: generateId('pdftx'),
      x: Math.max(0, Math.round(minX - 2)),
      y: Math.max(0, Math.round(minY - 1)),
      w: Math.round(w),
      text,
      color: colors.inkColor,
      fontSize: Math.max(9, Math.min(64, Math.round(avgFont))),
      bold: isBold,
      italic: isItalic,
      fontFamily: hasArabic
        ? '"IBM Plex Sans Arabic", system-ui, sans-serif'
        : 'Arial, Tahoma, sans-serif',
      align: hasArabic ? 'right' : 'left',
      bgColor: 'transparent',
      opacity: 1,
      fromPdf: true,
      origRect: {
        x: Math.max(0, Math.round(minX - 2)),
        y: Math.max(0, Math.round(minY - 1)),
        w: Math.round(Math.max(20, maxX - minX + 6)),
        h: Math.round(h + 2),
        bgFill: colors.bgFill,
        enabled: true,
      },
    });
  }

  return results;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function readImageDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = img.naturalWidth / img.naturalHeight || 0.707;
      const width = ratio > 1.15 ? 1050 : DEFAULT_PAGE_WIDTH;
      const height = Math.max(480, Math.min(1400, Math.round(width / ratio)));
      resolve({ width, height });
    };
    img.onerror = () => resolve({ width: DEFAULT_PAGE_WIDTH, height: DEFAULT_PAGE_HEIGHT });
    img.src = dataUrl;
  });
}
