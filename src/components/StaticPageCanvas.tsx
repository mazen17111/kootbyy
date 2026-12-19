import { useEffect, useRef } from 'react';
import type { BookPage } from '../types/book';
import { renderFullPageToContext } from '../lib/shapeRenderer';

interface StaticPageCanvasProps {
  page: BookPage;
  imageCache: Map<string, HTMLImageElement>;
}

/**
 * Lightweight high-DPI canvas renderer for inactive pages in continuous scroll mode.
 */
export function StaticPageCanvas({ page, imageCache }: StaticPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const targetW = Math.round(page.width * dpr);
    const targetH = Math.round(page.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const draw = (bgEl?: HTMLImageElement | null) => {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, page.width, page.height);
      renderFullPageToContext(ctx, page, bgEl);
      ctx.restore();
    };

    if (page.backgroundImage) {
      const cached = imageCache.get(page.backgroundImage);
      if (cached && cached.complete) {
        draw(cached);
      } else {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          imageCache.set(page.backgroundImage!, img);
          draw(img);
        };
        img.onerror = () => draw(null);
        img.src = page.backgroundImage;
      }
    } else {
      draw(null);
    }
  }, [page, imageCache]);

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full pointer-events-none"
    />
  );
}
