import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import type {
  BookPage,
  CanvasShape,
  CanvasStroke,
  CanvasText,
  LineStyle,
  ShapeType,
  TextAlign,
  ToolType,
} from '../types/book';
import { generateId } from '../lib/db';
import { getCachedImageSync, loadCachedImage } from '../lib/imageCache';
import {
  detectTextDirection,
  drawActiveStrokeOverlay,
  drawEraserCursor,
  drawPenSegmentFast,
  drawShape,
  eraseStrokesAlongSegment,
  measureTextBoxHeight,
  renderFullPageToContext,
} from '../lib/shapeRenderer';

export interface PageSelectionState {
  pageId: string;
  kind: 'shape' | 'text' | 'image';
  id: string;
}

export interface FastPageCanvasProps {
  page: BookPage;
  pageIndex: number;
  totalPages: number;
  isActive: boolean;
  isContinuous: boolean;
  zoom: number;
  tool: ToolType;
  spacePressed: boolean;
  cursorClass: string;
  // Tool props
  penColor: string;
  penSize: number;
  highlighterColor: string;
  highlighterSize: number;
  eraserSize: number;
  selectedShapeType: ShapeType;
  shapeStrokeColor: string;
  shapeFillColor: string;
  shapeStrokeWidth: number;
  shapeLineStyle: LineStyle;
  shapeOpacity: number;
  textColor: string;
  textSize: number;
  textBold: boolean;
  textAlign: TextAlign;
  textBgColor: string;
  // Selection / inline editing
  selection: PageSelectionState | null;
  editingTextId: string | null;
  // Callbacks
  onActivatePage: (pageId: string) => void;
  onSelect: (sel: PageSelectionState | null) => void;
  onStartEditText: (pageId: string, textId: string | null) => void;
  onCommitPage: (nextPage: BookPage, recordHistory?: boolean, snapshotBefore?: BookPage) => void;
  onRecordHistorySnapshot: (pageId: string, snapshot: BookPage) => void;
  onAfterShapeInserted: (pageId: string, shapeId: string) => void;
  onStartPan: (pointerId: number, clientX: number, clientY: number) => void;
  isMultiTouchActive: (e: React.PointerEvent<HTMLCanvasElement>) => boolean;
  registerPageRef?: (pageId: string, el: HTMLDivElement | null) => void;
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

interface ActiveDrag {
  mode: 'draw-stroke' | 'erase' | 'draw-shape' | 'move' | 'resize';
  startX: number;
  startY: number;
  lastX?: number;
  lastY?: number;
  origX?: number;
  origY?: number;
  origW?: number;
  origH?: number;
  corner?: ResizeCorner;
  target?: PageSelectionState;
  currentStroke?: CanvasStroke;
  draftShape?: CanvasShape;
  erasedAny?: boolean;
  snapshotBefore: BookPage;
  livePage: BookPage;
}

function drawSelectionFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fourCorners = false
) {
  ctx.save();
  ctx.strokeStyle = fourCorners ? '#B08A4F' : '#142544';
  ctx.lineWidth = fourCorners ? 2 : 1.6;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
  ctx.setLineDash([]);

  const drawHandle = (hx: number, hy: number) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = fourCorners ? '#142544' : '#B08A4F';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (fourCorners) {
      ctx.arc(hx, hy, 7, 0, Math.PI * 2);
    } else {
      ctx.rect(hx - 6, hy - 6, 12, 12);
    }
    ctx.fill();
    ctx.stroke();
  };

  if (fourCorners) {
    drawHandle(x - 4, y - 4);
    drawHandle(x + w + 4, y - 4);
    drawHandle(x - 4, y + h + 4);
    drawHandle(x + w + 4, y + h + 4);
  } else {
    drawHandle(x - 4, y + h + 4);
  }
  ctx.restore();
}

function hitCornerHandle(
  px: number,
  py: number,
  x: number,
  y: number,
  w: number,
  h: number
): ResizeCorner | null {
  const pad = 16;
  if (Math.hypot(px - (x - 4), py - (y - 4)) <= pad) return 'nw';
  if (Math.hypot(px - (x + w + 4), py - (y - 4)) <= pad) return 'ne';
  if (Math.hypot(px - (x - 4), py - (y + h + 4)) <= pad) return 'sw';
  if (Math.hypot(px - (x + w + 4), py - (y + h + 4)) <= pad) return 'se';
  return null;
}

/**
 * Ultra-fast two-layer page canvas:
 *  - Base layer renders committed page content ONCE when page state changes.
 *  - Overlay layer draws live pen ink incrementally in O(1) per pointermove (no background/stroke redraws!).
 *  - Every page is directly writable on pointerdown — zero extra "click to edit" step!
 *  - Lazy IntersectionObserver keeps 50+ page PDFs lightweight and fluid.
 */
export const FastPageCanvas = memo(function FastPageCanvas({
  page,
  pageIndex,
  totalPages,
  isActive,
  isContinuous,
  zoom,
  tool,
  spacePressed,
  cursorClass,
  penColor,
  penSize,
  highlighterColor,
  highlighterSize,
  eraserSize,
  selectedShapeType,
  shapeStrokeColor,
  shapeFillColor,
  shapeStrokeWidth,
  shapeLineStyle,
  shapeOpacity,
  textColor,
  textSize,
  textBold,
  textAlign,
  textBgColor,
  selection,
  editingTextId,
  onActivatePage,
  onSelect,
  onStartEditText,
  onCommitPage,
  onRecordHistorySnapshot,
  onAfterShapeInserted,
  onStartPan,
  isMultiTouchActive,
  registerPageRef,
}: FastPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const rafMoveRef = useRef<number | null>(null);

  // Lazy mount GPU canvas pixels when near viewport (first 4 pages render immediately)
  const [nearViewport, setNearViewport] = useState(!isContinuous || pageIndex < 4);

  const pageSelection = selection && selection.pageId === page.id ? selection : null;
  const pageEditingTextId = isActive ? editingTextId : null;
  const editingTextItem = pageEditingTextId
    ? page.texts.find((t) => t.id === pageEditingTextId)
    : undefined;

  useEffect(() => {
    if (!isContinuous) {
      setNearViewport(true);
      return;
    }
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setNearViewport(true);
        } else if (pageIndex >= 4) {
          if (!dragRef.current && !isActive) {
            setNearViewport(false);
          }
        }
      },
      { rootMargin: '1400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isContinuous, pageIndex, isActive]);

  // Focus inline textarea when editing starts
  useEffect(() => {
    if (pageEditingTextId && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [pageEditingTextId]);

  // Uniform DPR cap in continuous mode avoids canvas resize/flash when tapping another page!
  const dpr = Math.min(window.devicePixelRatio || 1, isContinuous ? 1.35 : 2);

  // Render committed base layer ONLY when page data / visibility changes
  const drawBase = useCallback(() => {
    if (!nearViewport) return;
    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const targetW = Math.round(page.width * dpr);
    const targetH = Math.round(page.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    let cancelled = false;
    const paint = (bgEl?: HTMLImageElement | null) => {
      if (cancelled) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = page.paperColor || '#FFFFFF';
      ctx.fillRect(0, 0, page.width, page.height);
      renderFullPageToContext(ctx, page, bgEl);
      ctx.restore();
    };

    const bgSrc = !page.hideBackground ? page.backgroundImage : undefined;
    const cachedBg = bgSrc ? getCachedImageSync(bgSrc) : null;
    paint(cachedBg);

    if (bgSrc && !cachedBg) {
      loadCachedImage(bgSrc)
        .then((img) => paint(img))
        .catch(() => {});
    }

    if (page.images && page.images.length > 0) {
      const missing = page.images.filter((im) => !im.hidden && !getCachedImageSync(im.dataUrl));
      if (missing.length > 0) {
        Promise.all(missing.map((im) => loadCachedImage(im.dataUrl).catch(() => null))).then(() => {
          paint(bgSrc ? getCachedImageSync(bgSrc) : null);
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [page, nearViewport, dpr]);

  useEffect(() => {
    if (!nearViewport) return;
    // Active page & first few pages paint immediately; far pages entering viewport paint during idle frame for 120fps scrolling
    if (isActive || pageIndex < 3) {
      return drawBase();
    }
    let cleanup: (() => void) | undefined;
    let idleId: number | null = null;
    let timerId: number | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const run = () => {
      cleanup = drawBase();
    };
    if (win.requestIdleCallback) {
      idleId = win.requestIdleCallback(run, { timeout: 140 });
    } else {
      timerId = window.setTimeout(run, 16);
    }
    return () => {
      if (idleId !== null && win.cancelIdleCallback) win.cancelIdleCallback(idleId);
      if (timerId !== null) window.clearTimeout(timerId);
      cleanup?.();
    };
  }, [drawBase, nearViewport, isActive, pageIndex]);

  // Render overlay layer (selection frame only — live ink draws directly in pointer handlers!)
  const drawOverlaySelection = useCallback(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const targetW = Math.round(page.width * dpr);
    const targetH = Math.round(page.height * dpr);
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
    }
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, page.width, page.height);

    if (pageSelection && !pageEditingTextId) {
      if (pageSelection.kind === 'shape') {
        const sh = page.shapes.find((s) => s.id === pageSelection.id && !s.hidden);
        if (sh) drawSelectionFrame(ctx, sh.x, sh.y, sh.w, sh.h);
      } else if (pageSelection.kind === 'image') {
        const im = (page.images || []).find((m) => m.id === pageSelection.id && !m.hidden);
        if (im) drawSelectionFrame(ctx, im.x, im.y, im.w, im.h, true);
      } else {
        const tx = page.texts.find((t) => t.id === pageSelection.id && !t.hidden);
        if (tx) {
          const h = measureTextBoxHeight(ctx, tx);
          drawSelectionFrame(ctx, tx.x, tx.y, tx.w, h);
        }
      }
    }
    ctx.restore();
  }, [page, pageSelection, pageEditingTextId, dpr, nearViewport]);

  useEffect(() => {
    drawOverlaySelection();
  }, [drawOverlaySelection]);

  useEffect(() => {
    return () => {
      if (rafMoveRef.current !== null) cancelAnimationFrame(rafMoveRef.current);
    };
  }, []);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * page.width,
      y: ((e.clientY - rect.top) / rect.height) * page.height,
    };
  };

  const hitTestSelection = (
    x: number,
    y: number
  ): { target: PageSelectionState; isResize: boolean; corner?: ResizeCorner } | null => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return null;
    const ctx = overlay.getContext('2d')!;

    if (pageSelection) {
      if (pageSelection.kind === 'image') {
        const im = (page.images || []).find((m) => m.id === pageSelection.id && !m.hidden);
        if (im) {
          const c = hitCornerHandle(x, y, im.x, im.y, im.w, im.h);
          if (c) return { target: pageSelection, isResize: true, corner: c };
        }
      } else if (pageSelection.kind === 'shape') {
        const sh = page.shapes.find((s) => s.id === pageSelection.id && !s.hidden);
        if (sh) {
          const hx = sh.x - 4;
          const hy = sh.y + sh.h + 4;
          if (Math.abs(x - hx) <= 14 && Math.abs(y - hy) <= 14) {
            return { target: pageSelection, isResize: true, corner: 'sw' };
          }
        }
      } else {
        const tx = page.texts.find((t) => t.id === pageSelection.id && !t.hidden);
        if (tx) {
          const h = measureTextBoxHeight(ctx, tx);
          const hx = tx.x - 4;
          const hy = tx.y + h + 4;
          if (Math.abs(x - hx) <= 14 && Math.abs(y - hy) <= 14) {
            return { target: pageSelection, isResize: true, corner: 'sw' };
          }
        }
      }
    }

    for (let i = page.texts.length - 1; i >= 0; i--) {
      const tx = page.texts[i];
      if (tx.hidden) continue;
      const h = measureTextBoxHeight(ctx, tx);
      if (x >= tx.x - 6 && x <= tx.x + tx.w + 6 && y >= tx.y - 6 && y <= tx.y + h + 6) {
        return { target: { pageId: page.id, kind: 'text', id: tx.id }, isResize: false };
      }
    }

    for (let i = page.shapes.length - 1; i >= 0; i--) {
      const sh = page.shapes[i];
      if (sh.hidden) continue;
      if (x >= sh.x - 10 && x <= sh.x + sh.w + 10 && y >= sh.y - 10 && y <= sh.y + sh.h + 10) {
        return { target: { pageId: page.id, kind: 'shape', id: sh.id }, isResize: false };
      }
    }

    const imgs = page.images || [];
    for (let i = imgs.length - 1; i >= 0; i--) {
      const im = imgs[i];
      if (im.hidden) continue;
      if (x >= im.x && x <= im.x + im.w && y >= im.y && y <= im.y + im.h) {
        return { target: { pageId: page.id, kind: 'image', id: im.id }, isResize: false };
      }
    }

    return null;
  };

  const paintEraserRing = (x: number, y: number) => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, page.width, page.height);
    drawEraserCursor(ctx, x, y, eraserSize);
    ctx.restore();
  };

  const clearOverlay = () => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, page.width, page.height);
    ctx.restore();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;

    // Two-finger pinch cancels drawing immediately
    if (isMultiTouchActive(e)) {
      dragRef.current = null;
      clearOverlay();
      return;
    }

    // Pan mode (hand tool, Space bar, or middle mouse)
    if (tool === 'hand' || spacePressed || e.button === 1) {
      e.stopPropagation();
      onStartPan(e.pointerId, e.clientX, e.clientY);
      return;
    }

    // Activate this page immediately if not already active — ZERO extra click required!
    if (!isActive) {
      onActivatePage(page.id);
    }

    if (pageEditingTextId) {
      onStartEditText(page.id, null);
      return;
    }

    const { x, y } = getCoords(e);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }

    if (tool === 'pen' || tool === 'highlighter') {
      const stroke: CanvasStroke = {
        id: generateId('st'),
        tool,
        color: tool === 'pen' ? penColor : highlighterColor,
        size: tool === 'pen' ? penSize : highlighterSize,
        opacity: tool === 'pen' ? 1 : 0.42,
        points: [{ x, y }],
      };
      dragRef.current = {
        mode: 'draw-stroke',
        startX: x,
        startY: y,
        currentStroke: stroke,
        snapshotBefore: page,
        livePage: page,
      };

      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const ctx = overlay.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          if (tool === 'pen') {
            drawPenSegmentFast(ctx, stroke.color, stroke.size, stroke.points);
          } else {
            drawActiveStrokeOverlay(ctx, page.width, page.height, stroke);
          }
          ctx.restore();
        }
      }
      return;
    }

    if (tool === 'eraser') {
      const res = eraseStrokesAlongSegment(page.strokes, x, y, x, y, eraserSize);
      const livePage = res.changed ? { ...page, strokes: res.strokes, updatedAt: Date.now() } : page;
      dragRef.current = {
        mode: 'erase',
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        erasedAny: res.changed,
        snapshotBefore: page,
        livePage,
      };
      if (res.changed) {
        onCommitPage(livePage, false);
      }
      paintEraserRing(x, y);
      return;
    }

    if (tool === 'shape') {
      const shape: CanvasShape = {
        id: generateId('sh'),
        type: selectedShapeType,
        x,
        y,
        w: 2,
        h: 2,
        strokeColor: shapeStrokeColor,
        fillColor: shapeFillColor,
        strokeWidth: shapeStrokeWidth,
        lineStyle: shapeLineStyle,
        opacity: shapeOpacity,
      };
      dragRef.current = {
        mode: 'draw-shape',
        startX: x,
        startY: y,
        draftShape: shape,
        snapshotBefore: page,
        livePage: page,
      };
      return;
    }

    if (tool === 'text') {
      const hit = hitTestSelection(x, y);
      if (hit && hit.target.kind === 'text') {
        onSelect(hit.target);
        onStartEditText(page.id, hit.target.id);
        return;
      }

      const defaultW = 280;
      const clampedX = Math.max(20, Math.min(page.width - defaultW - 20, x - defaultW + 24));
      const clampedY = Math.max(20, Math.min(page.height - 80, y - 16));
      const newText: CanvasText = {
        id: generateId('tx'),
        x: clampedX,
        y: clampedY,
        w: defaultW,
        text: '',
        color: textColor,
        fontSize: textSize,
        bold: textBold,
        align: textAlign,
        bgColor: textBgColor,
      };
      onCommitPage(
        {
          ...page,
          texts: [...page.texts, newText],
          updatedAt: Date.now(),
        },
        true,
        page
      );
      onSelect({ pageId: page.id, kind: 'text', id: newText.id });
      onStartEditText(page.id, newText.id);
      return;
    }

    if (tool === 'select') {
      const hit = hitTestSelection(x, y);
      if (!hit) {
        onSelect(null);
        return;
      }
      onSelect(hit.target);
      if (hit.target.kind === 'shape') {
        const sh = page.shapes.find((s) => s.id === hit.target.id);
        if (!sh) return;
        dragRef.current = {
          mode: hit.isResize ? 'resize' : 'move',
          startX: x,
          startY: y,
          origX: sh.x,
          origY: sh.y,
          origW: sh.w,
          origH: sh.h,
          target: hit.target,
          snapshotBefore: page,
          livePage: page,
        };
      } else if (hit.target.kind === 'image') {
        const im = (page.images || []).find((m) => m.id === hit.target.id);
        if (!im) return;
        dragRef.current = {
          mode: hit.isResize ? 'resize' : 'move',
          startX: x,
          startY: y,
          origX: im.x,
          origY: im.y,
          origW: im.w,
          origH: im.h,
          corner: hit.corner,
          target: hit.target,
          snapshotBefore: page,
          livePage: page,
        };
      } else {
        const tx = page.texts.find((t) => t.id === hit.target.id);
        if (!tx) return;
        dragRef.current = {
          mode: hit.isResize ? 'resize' : 'move',
          startX: x,
          startY: y,
          origX: tx.x,
          origY: tx.y,
          origW: tx.w,
          origH: 40,
          target: hit.target,
          snapshotBefore: page,
          livePage: page,
        };
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) {
      if (tool === 'eraser') {
        const { x, y } = getCoords(e);
        paintEraserRing(x, y);
      }
      return;
    }

    // Cancel active stroke immediately if second finger touches screen
    if (isMultiTouchActive(e)) {
      dragRef.current = null;
      clearOverlay();
      return;
    }

    const { x, y } = getCoords(e);

    if (drag.mode === 'draw-stroke' && drag.currentStroke) {
      const pts = drag.currentStroke.points;
      const last = pts[pts.length - 1];
      // Skip sub-pixel noise for super crisp, compact point arrays
      if (last && Math.hypot(x - last.x, y - last.y) < 1.2) return;
      pts.push({ x, y });

      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const ctx = overlay.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          if (drag.currentStroke.tool === 'pen') {
            drawPenSegmentFast(ctx, drag.currentStroke.color, drag.currentStroke.size, pts);
          } else {
            drawActiveStrokeOverlay(ctx, page.width, page.height, drag.currentStroke);
          }
          ctx.restore();
        }
      }
      return;
    }

    if (drag.mode === 'erase') {
      const prevX = drag.lastX ?? x;
      const prevY = drag.lastY ?? y;
      drag.lastX = x;
      drag.lastY = y;
      const res = eraseStrokesAlongSegment(
        drag.livePage.strokes,
        prevX,
        prevY,
        x,
        y,
        eraserSize
      );
      if (res.changed) {
        drag.erasedAny = true;
        drag.livePage = { ...drag.livePage, strokes: res.strokes, updatedAt: Date.now() };
        onCommitPage(drag.livePage, false);
      }
      paintEraserRing(x, y);
      return;
    }

    if (drag.mode === 'draw-shape' && drag.draftShape) {
      let w = x - drag.startX;
      let h = y - drag.startY;
      if (e.shiftKey || drag.draftShape.type === 'square' || drag.draftShape.type === 'circle') {
        const side = Math.max(Math.abs(w), Math.abs(h));
        w = (w < 0 ? -1 : 1) * side;
        h = (h < 0 ? -1 : 1) * side;
      }
      const nextShape: CanvasShape = {
        ...drag.draftShape,
        x: w < 0 ? drag.startX + w : drag.startX,
        y: h < 0 ? drag.startY + h : drag.startY,
        w: Math.max(8, Math.abs(w)),
        h: Math.max(8, Math.abs(h)),
      };
      drag.draftShape = nextShape;

      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const ctx = overlay.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, page.width, page.height);
          drawShape(ctx, nextShape);
          ctx.restore();
        }
      }
      return;
    }

    if ((drag.mode === 'move' || drag.mode === 'resize') && drag.target) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      let updated: BookPage = drag.livePage;

      if (drag.mode === 'move') {
        if (drag.target.kind === 'shape') {
          updated = {
            ...drag.livePage,
            shapes: drag.livePage.shapes.map((s) =>
              s.id === drag.target!.id
                ? { ...s, x: (drag.origX || 0) + dx, y: (drag.origY || 0) + dy }
                : s
            ),
            updatedAt: Date.now(),
          };
        } else if (drag.target.kind === 'image') {
          updated = {
            ...drag.livePage,
            images: (drag.livePage.images || []).map((im) =>
              im.id === drag.target!.id
                ? { ...im, x: (drag.origX || 0) + dx, y: (drag.origY || 0) + dy }
                : im
            ),
            updatedAt: Date.now(),
          };
        } else {
          updated = {
            ...drag.livePage,
            texts: drag.livePage.texts.map((t) =>
              t.id === drag.target!.id
                ? { ...t, x: (drag.origX || 0) + dx, y: (drag.origY || 0) + dy }
                : t
            ),
            updatedAt: Date.now(),
          };
        }
      } else {
        if (drag.target.kind === 'shape') {
          const origRight = (drag.origX || 0) + (drag.origW || 40);
          let newW = Math.max(24, (drag.origW || 40) - dx);
          let newH = Math.max(24, (drag.origH || 40) + dy);
          if (e.shiftKey) {
            const s = Math.max(newW, newH);
            newW = s;
            newH = s;
          }
          updated = {
            ...drag.livePage,
            shapes: drag.livePage.shapes.map((s) =>
              s.id === drag.target!.id ? { ...s, x: origRight - newW, w: newW, h: newH } : s
            ),
            updatedAt: Date.now(),
          };
        } else if (drag.target.kind === 'image') {
          const ox = drag.origX || 0;
          const oy = drag.origY || 0;
          const ow = drag.origW || 120;
          const oh = drag.origH || 120;
          const aspect = ow / Math.max(1, oh);
          const corner = drag.corner || 'se';
          let nx = ox;
          let ny = oy;
          let nw = ow;
          let nh = oh;

          if (corner === 'se') {
            nw = Math.max(36, ow + dx);
            nh = e.shiftKey ? Math.max(36, oh + dy) : Math.max(36, nw / aspect);
          } else if (corner === 'sw') {
            nw = Math.max(36, ow - dx);
            nh = e.shiftKey ? Math.max(36, oh + dy) : Math.max(36, nw / aspect);
            nx = ox + ow - nw;
          } else if (corner === 'ne') {
            nw = Math.max(36, ow + dx);
            nh = e.shiftKey ? Math.max(36, oh - dy) : Math.max(36, nw / aspect);
            ny = oy + oh - nh;
          } else {
            nw = Math.max(36, ow - dx);
            nh = e.shiftKey ? Math.max(36, oh - dy) : Math.max(36, nw / aspect);
            nx = ox + ow - nw;
            ny = oy + oh - nh;
          }

          updated = {
            ...drag.livePage,
            images: (drag.livePage.images || []).map((im) =>
              im.id === drag.target!.id ? { ...im, x: nx, y: ny, w: nw, h: nh } : im
            ),
            updatedAt: Date.now(),
          };
        } else {
          const origRight = (drag.origX || 0) + (drag.origW || 180);
          const newW = Math.max(90, (drag.origW || 180) - dx);
          updated = {
            ...drag.livePage,
            texts: drag.livePage.texts.map((t) =>
              t.id === drag.target!.id ? { ...t, x: origRight - newW, w: newW } : t
            ),
            updatedAt: Date.now(),
          };
        }
      }

      drag.livePage = updated;
      if (rafMoveRef.current === null) {
        rafMoveRef.current = requestAnimationFrame(() => {
          rafMoveRef.current = null;
          if (dragRef.current) {
            onCommitPage(dragRef.current.livePage, false);
          }
        });
      }
    }
  };

  const handlePointerUp = () => {
    if (rafMoveRef.current !== null) {
      cancelAnimationFrame(rafMoveRef.current);
      rafMoveRef.current = null;
    }

    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if (drag.mode === 'draw-stroke' && drag.currentStroke) {
      clearOverlay();
      onCommitPage(
        {
          ...page,
          strokes: [...page.strokes, drag.currentStroke],
          updatedAt: Date.now(),
        },
        true,
        drag.snapshotBefore
      );
      return;
    }

    if (drag.mode === 'erase' && drag.erasedAny) {
      onRecordHistorySnapshot(page.id, drag.snapshotBefore);
      return;
    }

    if (drag.mode === 'draw-shape' && drag.draftShape) {
      clearOverlay();
      const sh = drag.draftShape;
      const isLineType =
        sh.type === 'line' ||
        sh.type === 'arrow' ||
        sh.type === 'double_arrow' ||
        sh.type === 'number_line' ||
        sh.type === 'dashed_line' ||
        sh.type === 'double_line';
      const finalShape: CanvasShape =
        sh.w < 16 && sh.h < 16
          ? {
              ...sh,
              x: Math.max(20, sh.x - 70),
              y: Math.max(20, sh.y - 60),
              w: 140,
              h: isLineType ? 40 : 120,
            }
          : sh;
      onCommitPage(
        {
          ...page,
          shapes: [...page.shapes, finalShape],
          updatedAt: Date.now(),
        },
        true,
        drag.snapshotBefore
      );
      onAfterShapeInserted(page.id, finalShape.id);
      return;
    }

    if (drag.mode === 'move' || drag.mode === 'resize') {
      onCommitPage(drag.livePage, true, drag.snapshotBefore);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCoords(e);
    const hit = hitTestSelection(x, y);
    if (hit && hit.target.kind === 'text') {
      onActivatePage(page.id);
      onSelect(hit.target);
      onStartEditText(page.id, hit.target.id);
    }
  };

  const scaledW = Math.round(page.width * zoom);
  const scaledH = Math.round(page.height * zoom);

  return (
    <div
      ref={(el) => {
        wrapperRef.current = el;
        registerPageRef?.(page.id, el);
      }}
      data-pan-backdrop="true"
      className={`flex flex-col items-center gap-1.5 scroll-mt-6 ${isContinuous ? 'fast-page-slot' : ''}`}
      style={
        isContinuous
          ? { containIntrinsicSize: `${scaledW}px ${scaledH + 26}px` }
          : undefined
      }
    >
      {isContinuous && (
        <div
          data-pan-backdrop="true"
          className="flex w-full items-center justify-between px-1 text-[11px] font-medium"
          style={{ maxWidth: scaledW }}
        >
          <span
            className={`tabular-nums ${
              isActive
                ? 'text-[#142544] dark:text-[#D4B47C]'
                : 'text-[#626975] dark:text-[#949EAE]'
            }`}
          >
            صفحة {pageIndex + 1} من {totalPages}
            {page.title ? ` · ${page.title}` : ''}
          </span>
        </div>
      )}

      <div
        className={`relative shrink-0 paper-shadow bg-white ${
          isContinuous
            ? isActive
              ? 'ring-2 ring-[#B08A4F]/70 dark:ring-[#D4B47C]/70'
              : 'ring-1 ring-[#E4DDD0] dark:ring-[#252C3B]'
            : ''
        }`}
        style={{ width: scaledW, height: scaledH, backgroundColor: page.paperColor || '#FFFFFF' }}
      >
        {nearViewport ? (
          <>
            <canvas
              ref={baseCanvasRef}
              className="pointer-events-none block h-full w-full"
            />
            <canvas
              ref={overlayCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => {
                if (!dragRef.current && tool === 'eraser') clearOverlay();
              }}
              onDoubleClick={handleDoubleClick}
              className={`absolute inset-0 block h-full w-full touch-none ${
                tool === 'eraser' ? 'cursor-none' : cursorClass
              }`}
            />
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-[#949EAE]">
            صفحة {pageIndex + 1}
          </div>
        )}

        {/* Inline RTL/LTR Text Editor Overlay */}
        {editingTextItem && (
          <textarea
            ref={textareaRef}
            value={editingTextItem.text}
            onChange={(e) => {
              const val = e.target.value;
              onCommitPage(
                {
                  ...page,
                  texts: page.texts.map((t) =>
                    t.id === editingTextItem.id ? { ...t, text: val } : t
                  ),
                  updatedAt: Date.now(),
                },
                false
              );
            }}
            onBlur={() => {
              if (!editingTextItem.text.trim()) {
                onCommitPage(
                  {
                    ...page,
                    texts: page.texts.filter((t) => t.id !== editingTextItem.id),
                    updatedAt: Date.now(),
                  },
                  false
                );
                onSelect(null);
              }
              onStartEditText(page.id, null);
            }}
            placeholder="اكتب النص هنا..."
            dir={detectTextDirection(editingTextItem.text || '')}
            className="absolute z-20 resize-none rounded-md border-2 border-[#1E40AF] px-2.5 py-1.5 shadow-md focus:outline-none"
            style={{
              left: editingTextItem.x * zoom,
              top: editingTextItem.y * zoom,
              width: Math.max(120, editingTextItem.w * zoom),
              minHeight: Math.max(44, editingTextItem.fontSize * 2.1 * zoom),
              fontSize: Math.max(11, editingTextItem.fontSize * zoom),
              fontWeight: editingTextItem.bold ? 700 : 400,
              fontStyle: editingTextItem.italic ? 'italic' : 'normal',
              textDecoration: editingTextItem.underline ? 'underline' : 'none',
              color: editingTextItem.color,
              textAlign: editingTextItem.align,
              lineHeight: editingTextItem.lineHeight || 1.5,
              backgroundColor:
                editingTextItem.bgColor && editingTextItem.bgColor !== 'transparent'
                  ? editingTextItem.bgColor
                  : 'rgba(255,255,255,0.95)',
              fontFamily:
                editingTextItem.fontFamily || '"IBM Plex Sans Arabic", system-ui, sans-serif',
            }}
          />
        )}
      </div>
    </div>
  );
});
