import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Book, BookPage } from '../types/book';
import { DEFAULT_PAGE_HEIGHT, DEFAULT_PAGE_WIDTH } from './constants';
import { resolveBookCoverImage, formatPageCount } from './db';
import { renderFullPageToContext } from './shapeRenderer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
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
  if (page.backgroundImage) {
    try {
      bgImg = await loadImage(page.backgroundImage);
    } catch {
      bgImg = null;
    }
  }

  renderFullPageToContext(ctx, page, bgImg);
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

export async function importPdfAsPages(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<{ dataUrl: string; width: number; height: number; name: string }[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const results: { dataUrl: string; width: number; height: number; name: string }[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    onProgress?.(pageNum, pdf.numPages);
    const pdfPage = await pdf.getPage(pageNum);
    const viewport = pdfPage.getViewport({ scale: 1.7 });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await pdfPage.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    // Normalize page display dimensions around A4 width while preserving aspect ratio
    const ratio = viewport.width / viewport.height;
    const width = ratio > 1 ? 1050 : DEFAULT_PAGE_WIDTH;
    const height = Math.round(width / ratio);

    results.push({
      dataUrl,
      width,
      height,
      name: `${file.name} - صفحة ${pageNum}`,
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
