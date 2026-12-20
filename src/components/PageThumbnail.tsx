import { memo, useEffect, useRef } from 'react';
import type { BookPage } from '../types/book';
import { getCachedImageSync, loadCachedImage } from '../lib/imageCache';
import { renderFullPageToContext } from '../lib/shapeRenderer';

interface PageThumbnailProps {
  page: BookPage;
  active: boolean;
}

/**
 * Memoized sidebar thumbnail using shared decoded image cache and debounced redraw
 * so rapid writing/drawing on the main canvas never stalls on sidebar redraws.
 */
export const PageThumbnail = memo(
  function PageThumbnail({ page }: PageThumbnailProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
      const timer = window.setTimeout(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const thumbW = 132;
        const ratio = page.height / page.width;
        const thumbH = Math.round(thumbW * ratio);
        if (canvas.width !== thumbW || canvas.height !== thumbH) {
          canvas.width = thumbW;
          canvas.height = thumbH;
        }

        const draw = (bgEl?: HTMLImageElement | null) => {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, thumbW, thumbH);
          ctx.scale(thumbW / page.width, thumbH / page.height);
          renderFullPageToContext(ctx, page, bgEl);
          ctx.restore();
        };

        if (page.backgroundImage && !page.hideBackground) {
          const cached = getCachedImageSync(page.backgroundImage);
          if (cached) {
            draw(cached);
          } else {
            loadCachedImage(page.backgroundImage)
              .then((img) => draw(img))
              .catch(() => draw(null));
          }
        } else {
          draw(null);
        }
      }, 120);

      return () => window.clearTimeout(timer);
    }, [page]);

    return (
      <canvas
        ref={canvasRef}
        className="block w-full rounded-[4px] border border-[#E2E5EA] bg-white dark:border-[#263042]"
      />
    );
  },
  (prev, next) =>
    prev.active === next.active &&
    prev.page.id === next.page.id &&
    prev.page.updatedAt === next.page.updatedAt &&
    prev.page.backgroundImage === next.page.backgroundImage &&
    prev.page.hideBackground === next.page.hideBackground
);
