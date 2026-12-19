import { useEffect, useRef } from 'react';
import type { BookPage } from '../types/book';
import { renderFullPageToContext } from '../lib/shapeRenderer';

interface PageThumbnailProps {
  page: BookPage;
  active: boolean;
}

export function PageThumbnail({ page }: PageThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const thumbW = 140;
    const ratio = page.height / page.width;
    const thumbH = Math.round(thumbW * ratio);
    canvas.width = thumbW;
    canvas.height = thumbH;

    const draw = (bgEl?: HTMLImageElement | null) => {
      ctx.save();
      ctx.clearRect(0, 0, thumbW, thumbH);
      ctx.scale(thumbW / page.width, thumbH / page.height);
      renderFullPageToContext(ctx, page, bgEl);
      ctx.restore();
    };

    if (page.backgroundImage) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => draw(img);
      img.onerror = () => draw(null);
      img.src = page.backgroundImage;
    } else {
      draw(null);
    }
  }, [page]);

  return (
    <canvas
      ref={canvasRef}
      className="block w-full rounded-[4px] border border-[#E2E5EA] bg-white"
    />
  );
}
