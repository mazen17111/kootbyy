import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bold,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  FileDown,
  ImagePlus,
  Italic,
  Layers,
  Loader2,
  Palette,
  Pipette,
  Redo2,
  Shapes,
  Sparkles,
  Square,
  Trash2,
  Type,
  Underline,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Book,
  BookPage,
  CanvasImage,
  CanvasMask,
  CanvasShape,
  CanvasText,
  LineStyle,
  PageTemplate,
  ShapeType,
  TextAlign,
} from '../types/book';
import {
  EDITOR_FONTS,
  INK_COLORS,
  PAGE_TEMPLATES,
  PAPER_COLORS,
  SHAPE_CATEGORIES,
  SHAPES_CATALOG,
} from '../lib/constants';
import { generateId } from '../lib/db';
import { getCachedImageSync, loadCachedImage } from '../lib/imageCache';
import { extractPdfPageElements, readFileAsDataUrl, readImageDimensions } from '../lib/pdfService';
import {
  detectTextDirection,
  measureTextBoxHeight,
  renderFullPageToContext,
} from '../lib/shapeRenderer';

type ElementKind = 'text' | 'image' | 'mask' | 'shape';

interface SelectedEl {
  kind: ElementKind;
  id: string;
}

interface PdfElementEditorModalProps {
  open: boolean;
  book: Book;
  initialPageId: string;
  onUpdateBook: (updated: Book) => void;
  onClose: () => void;
  onExportPdf: () => void;
}

type DragMode = 'move' | 'resize' | 'eyedropper';

interface DragInfo {
  mode: DragMode;
  target: SelectedEl;
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  snapshot: BookPage;
  livePage: BookPage;
}

export function PdfElementEditorModal({
  open,
  book,
  initialPageId,
  onUpdateBook,
  onClose,
  onExportPdf,
}: PdfElementEditorModalProps) {
  const [activePageId, setActivePageId] = useState(initialPageId || book.pages[0]?.id || '');
  const [selected, setSelected] = useState<SelectedEl | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.85);
  const [extracting, setExtracting] = useState(false);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [historyMap, setHistoryMap] = useState<Record<string, BookPage[]>>({});
  const [futureMap, setFutureMap] = useState<Record<string, BookPage[]>>({});
  const [rightTab, setRightTab] = useState<'inspector' | 'background'>('inspector');
  const [mobilePanel, setMobilePanel] = useState<'none' | 'layers' | 'props'>('none');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const insertImgRef = useRef<HTMLInputElement>(null);
  const replaceBgImgRef = useRef<HTMLInputElement>(null);
  const replaceItemImgRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragInfo | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setActivePageId(initialPageId || book.pages[0]?.id || '');
      setSelected(null);
      setEditingTextId(null);
      setEyedropperActive(false);
    }
  }, [open, initialPageId]);

  const activePage = book.pages.find((p) => p.id === activePageId) || book.pages[0];
  const activeIdx = Math.max(0, book.pages.findIndex((p) => p.id === activePage?.id));

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2500);
  }, []);

  const commitPage = useCallback(
    (nextPage: BookPage, recordHistory = true, snapshot?: BookPage) => {
      if (recordHistory && snapshot) {
        setHistoryMap((prev) => ({
          ...prev,
          [nextPage.id]: [...(prev[nextPage.id] || []).slice(-29), snapshot],
        }));
        setFutureMap((prev) => ({ ...prev, [nextPage.id]: [] }));
      }
      onUpdateBook({
        ...book,
        updatedAt: Date.now(),
        pages: book.pages.map((p) => (p.id === nextPage.id ? nextPage : p)),
      });
    },
    [book, onUpdateBook]
  );

  const handleUndo = useCallback(() => {
    if (!activePage) return;
    const stack = historyMap[activePage.id] || [];
    if (stack.length === 0) return;
    const prevPage = stack[stack.length - 1];
    setHistoryMap((prev) => ({ ...prev, [activePage.id]: stack.slice(0, -1) }));
    setFutureMap((prev) => ({
      ...prev,
      [activePage.id]: [...(prev[activePage.id] || []), activePage],
    }));
    setSelected(null);
    setEditingTextId(null);
    onUpdateBook({
      ...book,
      updatedAt: Date.now(),
      pages: book.pages.map((p) => (p.id === prevPage.id ? prevPage : p)),
    });
  }, [activePage, book, historyMap, onUpdateBook]);

  const handleRedo = useCallback(() => {
    if (!activePage) return;
    const future = futureMap[activePage.id] || [];
    if (future.length === 0) return;
    const nextPage = future[future.length - 1];
    setFutureMap((prev) => ({ ...prev, [activePage.id]: future.slice(0, -1) }));
    setHistoryMap((prev) => ({
      ...prev,
      [activePage.id]: [...(prev[activePage.id] || []), activePage],
    }));
    setSelected(null);
    setEditingTextId(null);
    onUpdateBook({
      ...book,
      updatedAt: Date.now(),
      pages: book.pages.map((p) => (p.id === nextPage.id ? nextPage : p)),
    });
  }, [activePage, book, futureMap, onUpdateBook]);

  // Auto-extract PDF text elements once when opening a raw PDF page in "تعديل pdf" mode
  const handleExtractElements = useCallback(
    async (force = false) => {
      if (!activePage || !activePage.rawPdfId || !activePage.pdfPageIndex) {
        showToast('هذه الصفحة ليست صفحة PDF أصلية، لكن يمكنك إضافة أو تعديل أو تغطية أي عنصر فيها بحرية.');
        return;
      }
      if (!force && activePage.elementsExtracted) return;

      setExtracting(true);
      try {
        const extracted = await extractPdfPageElements(activePage);
        if (extracted.length === 0) {
          showToast('لم يُعثر على نص رقمي قابل للاستخراج (قد تكون الصفحة ممسوحة ضوئيًا). استخدم أداة "طمس/تغطية منطقة" والنصوص لإضافة أو تعديل أي جزء.');
          commitPage({ ...activePage, elementsExtracted: true, updatedAt: Date.now() }, false);
          return;
        }
        const existingNonPdf = force
          ? activePage.texts.filter((t) => !t.fromPdf)
          : activePage.texts;
        commitPage(
          {
            ...activePage,
            texts: [...existingNonPdf, ...extracted],
            elementsExtracted: true,
            updatedAt: Date.now(),
          },
          true,
          activePage
        );
        showToast(`تم استخراج ${extracted.length} عنصر نصي قابل للتعديل الكامل!`);
      } catch {
        showToast('تعذّر استخراج عناصر هذه الصفحة.');
      } finally {
        setExtracting(false);
      }
    },
    [activePage, commitPage, showToast]
  );

  // Trigger automatic extraction smoothly when user switches to an un-extracted PDF page
  useEffect(() => {
    if (!open || !activePage) return;
    if (activePage.rawPdfId && activePage.pdfPageIndex && !activePage.elementsExtracted) {
      handleExtractElements(false);
    }
  }, [open, activePage?.id, activePage?.rawPdfId, activePage?.elementsExtracted]);

  // Focus inline textarea
  useEffect(() => {
    if (editingTextId && textareaRef.current) {
      textareaRef.current.focus();
      const l = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(l, l);
    }
  }, [editingTextId]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const inInput =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
      if (inInput) {
        if (e.key === 'Escape') setEditingTextId(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === 'Escape') {
        setEyedropperActive(false);
        setSelected(null);
        setEditingTextId(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        deleteElement(selected);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Render base canvas
  useEffect(() => {
    if (!open || !activePage) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tw = Math.round(activePage.width * dpr);
    const th = Math.round(activePage.height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    const paint = (bg?: HTMLImageElement | null) => {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, activePage.width, activePage.height);
      renderFullPageToContext(ctx, activePage, bg);
      ctx.restore();
    };

    const bgSrc = !activePage.hideBackground ? activePage.backgroundImage : undefined;
    const cachedBg = bgSrc ? getCachedImageSync(bgSrc) : null;
    paint(cachedBg);

    if (bgSrc && !cachedBg) {
      loadCachedImage(bgSrc).then((img) => paint(img)).catch(() => {});
    }
    if (activePage.images && activePage.images.length > 0) {
      const missing = activePage.images.filter((im) => !im.hidden && !getCachedImageSync(im.dataUrl));
      if (missing.length > 0) {
        Promise.all(missing.map((im) => loadCachedImage(im.dataUrl).catch(() => null))).then(() =>
          paint(bgSrc ? getCachedImageSync(bgSrc) : null)
        );
      }
    }
  }, [open, activePage, dpr]);

  const getElementBounds = useCallback(
    (el: SelectedEl, ctx: CanvasRenderingContext2D): { x: number; y: number; w: number; h: number } | null => {
      if (!activePage) return null;
      if (el.kind === 'text') {
        const tx = activePage.texts.find((t) => t.id === el.id);
        if (!tx) return null;
        return { x: tx.x, y: tx.y, w: tx.w, h: measureTextBoxHeight(ctx, tx) };
      }
      if (el.kind === 'image') {
        const im = (activePage.images || []).find((i) => i.id === el.id);
        return im ? { x: im.x, y: im.y, w: im.w, h: im.h } : null;
      }
      if (el.kind === 'mask') {
        const m = (activePage.masks || []).find((i) => i.id === el.id);
        return m ? { x: m.x, y: m.y, w: m.w, h: m.h } : null;
      }
      const sh = activePage.shapes.find((s) => s.id === el.id);
      return sh ? { x: sh.x, y: sh.y, w: sh.w, h: sh.h } : null;
    },
    [activePage]
  );

  // Render subtle bounding boxes for editable PDF elements + active selection handle
  useEffect(() => {
    if (!open || !activePage) return;
    const overlay = overlayRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    const tw = Math.round(activePage.width * dpr);
    const th = Math.round(activePage.height * dpr);
    if (overlay.width !== tw || overlay.height !== th) {
      overlay.width = tw;
      overlay.height = th;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, activePage.width, activePage.height);

    // Subtle hairline outlines around all editable PDF text blocks so user sees everything controllable
    ctx.strokeStyle = 'rgba(30, 64, 175, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const tx of activePage.texts) {
      if (tx.hidden || (selected?.kind === 'text' && selected.id === tx.id)) continue;
      const h = measureTextBoxHeight(ctx, tx);
      ctx.strokeRect(tx.x - 1, tx.y - 1, tx.w + 2, h + 2);
    }
    ctx.setLineDash([]);

    // Active selected element frame + resize handle
    if (selected && !editingTextId) {
      const b = getElementBounds(selected, ctx);
      if (b) {
        ctx.strokeStyle = '#1E40AF';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
        ctx.setLineDash([]);

        // Resize handle on bottom-left corner (RTL natural)
        const hx = b.x - 4;
        const hy = b.y + b.h + 4;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#1E40AF';
        ctx.lineWidth = 2;
        ctx.fillRect(hx - 6, hy - 6, 12, 12);
        ctx.strokeRect(hx - 6, hy - 6, 12, 12);
      }
    }
    ctx.restore();
  }, [open, activePage, selected, editingTextId, dpr, getElementBounds]);

  if (!open || !activePage) return null;

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const rect = overlayRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * activePage.width,
      y: ((e.clientY - rect.top) / rect.height) * activePage.height,
    };
  };

  const hitTest = (x: number, y: number): { target: SelectedEl; isResize: boolean } | null => {
    const ctx = overlayRef.current?.getContext('2d');
    if (!ctx) return null;

    if (selected) {
      const b = getElementBounds(selected, ctx);
      if (b) {
        const hx = b.x - 4;
        const hy = b.y + b.h + 4;
        if (Math.abs(x - hx) <= 14 && Math.abs(y - hy) <= 14) {
          return { target: selected, isResize: true };
        }
      }
    }

    // Texts (top layer)
    for (let i = activePage.texts.length - 1; i >= 0; i--) {
      const tx = activePage.texts[i];
      if (tx.hidden) continue;
      const h = measureTextBoxHeight(ctx, tx);
      if (x >= tx.x - 5 && x <= tx.x + tx.w + 5 && y >= tx.y - 5 && y <= tx.y + h + 5) {
        return { target: { kind: 'text', id: tx.id }, isResize: false };
      }
    }

    // Shapes
    for (let i = activePage.shapes.length - 1; i >= 0; i--) {
      const sh = activePage.shapes[i];
      if (sh.hidden) continue;
      if (x >= sh.x - 8 && x <= sh.x + sh.w + 8 && y >= sh.y - 8 && y <= sh.y + sh.h + 8) {
        return { target: { kind: 'shape', id: sh.id }, isResize: false };
      }
    }

    // Inserted images
    const imgs = activePage.images || [];
    for (let i = imgs.length - 1; i >= 0; i--) {
      const im = imgs[i];
      if (im.hidden) continue;
      if (x >= im.x - 5 && x <= im.x + im.w + 5 && y >= im.y - 5 && y <= im.y + im.h + 5) {
        return { target: { kind: 'image', id: im.id }, isResize: false };
      }
    }

    // Masks / cover patches
    const masks = activePage.masks || [];
    for (let i = masks.length - 1; i >= 0; i--) {
      const m = masks[i];
      if (m.hidden) continue;
      if (x >= m.x - 5 && x <= m.x + m.w + 5 && y >= m.y - 5 && y <= m.y + m.h + 5) {
        return { target: { kind: 'mask', id: m.id }, isResize: false };
      }
    }

    return null;
  };

  const sampleColorAt = (x: number, y: number): string => {
    const canvas = canvasRef.current;
    if (!canvas) return '#FFFFFF';
    const ctx = canvas.getContext('2d');
    if (!ctx) return '#FFFFFF';
    try {
      const px = Math.max(0, Math.min(canvas.width - 1, Math.round(x * dpr)));
      const py = Math.max(0, Math.min(canvas.height - 1, Math.round(y * dpr)));
      const d = ctx.getImageData(px, py, 1, 1).data;
      return '#' + [d[0], d[1], d[2]].map((c) => c.toString(16).padStart(2, '0')).join('');
    } catch {
      return '#FFFFFF';
    }
  };

  const updateText = (id: string, patch: Partial<CanvasText>, recordHistory = true) => {
    commitPage(
      {
        ...activePage,
        texts: activePage.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        updatedAt: Date.now(),
      },
      recordHistory,
      recordHistory ? activePage : undefined
    );
  };

  const updateShape = (id: string, patch: Partial<CanvasShape>, recordHistory = true) => {
    commitPage(
      {
        ...activePage,
        shapes: activePage.shapes.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        updatedAt: Date.now(),
      },
      recordHistory,
      recordHistory ? activePage : undefined
    );
  };

  const updateMask = (id: string, patch: Partial<CanvasMask>, recordHistory = true) => {
    commitPage(
      {
        ...activePage,
        masks: (activePage.masks || []).map((m) => (m.id === id ? { ...m, ...patch } : m)),
        updatedAt: Date.now(),
      },
      recordHistory,
      recordHistory ? activePage : undefined
    );
  };

  const updateImage = (id: string, patch: Partial<CanvasImage>, recordHistory = true) => {
    commitPage(
      {
        ...activePage,
        images: (activePage.images || []).map((im) => (im.id === id ? { ...im, ...patch } : im)),
        updatedAt: Date.now(),
      },
      recordHistory,
      recordHistory ? activePage : undefined
    );
  };

  const deleteElement = (el: SelectedEl) => {
    if (el.kind === 'text') {
      const target = activePage.texts.find((t) => t.id === el.id);
      // If it was an extracted PDF text, leave a clean cover mask behind so original text stays removed!
      const nextMasks = [...(activePage.masks || [])];
      if (target?.fromPdf && target.origRect && target.origRect.enabled !== false) {
        nextMasks.push({
          id: generateId('mask'),
          x: target.origRect.x - 2,
          y: target.origRect.y - 2,
          w: target.origRect.w + 4,
          h: target.origRect.h + 4,
          color: target.origRect.bgFill || activePage.paperColor || '#FFFFFF',
          opacity: 1,
        });
      }
      commitPage(
        {
          ...activePage,
          texts: activePage.texts.filter((t) => t.id !== el.id),
          masks: nextMasks,
          updatedAt: Date.now(),
        },
        true,
        activePage
      );
    } else if (el.kind === 'image') {
      commitPage(
        {
          ...activePage,
          images: (activePage.images || []).filter((i) => i.id !== el.id),
          updatedAt: Date.now(),
        },
        true,
        activePage
      );
    } else if (el.kind === 'mask') {
      commitPage(
        {
          ...activePage,
          masks: (activePage.masks || []).filter((m) => m.id !== el.id),
          updatedAt: Date.now(),
        },
        true,
        activePage
      );
    } else {
      commitPage(
        {
          ...activePage,
          shapes: activePage.shapes.filter((s) => s.id !== el.id),
          updatedAt: Date.now(),
        },
        true,
        activePage
      );
    }
    setSelected(null);
    setEditingTextId(null);
    showToast('تم حذف العنصر');
  };

  const duplicateElement = (el: SelectedEl) => {
    if (el.kind === 'text') {
      const orig = activePage.texts.find((t) => t.id === el.id);
      if (!orig) return;
      const copy: CanvasText = {
        ...orig,
        id: generateId('tx'),
        x: Math.min(activePage.width - 60, orig.x + 18),
        y: Math.min(activePage.height - 40, orig.y + 22),
        fromPdf: false,
        origRect: undefined,
      };
      commitPage({ ...activePage, texts: [...activePage.texts, copy], updatedAt: Date.now() }, true, activePage);
      setSelected({ kind: 'text', id: copy.id });
    } else if (el.kind === 'mask') {
      const orig = (activePage.masks || []).find((m) => m.id === el.id);
      if (!orig) return;
      const copy: CanvasMask = { ...orig, id: generateId('mask'), x: orig.x + 20, y: orig.y + 20 };
      commitPage({ ...activePage, masks: [...(activePage.masks || []), copy], updatedAt: Date.now() }, true, activePage);
      setSelected({ kind: 'mask', id: copy.id });
    } else if (el.kind === 'image') {
      const orig = (activePage.images || []).find((i) => i.id === el.id);
      if (!orig) return;
      const copy: CanvasImage = { ...orig, id: generateId('img'), x: orig.x + 22, y: orig.y + 22 };
      commitPage({ ...activePage, images: [...(activePage.images || []), copy], updatedAt: Date.now() }, true, activePage);
      setSelected({ kind: 'image', id: copy.id });
    } else {
      const orig = activePage.shapes.find((s) => s.id === el.id);
      if (!orig) return;
      const copy: CanvasShape = { ...orig, id: generateId('sh'), x: orig.x + 22, y: orig.y + 22 };
      commitPage({ ...activePage, shapes: [...activePage.shapes, copy], updatedAt: Date.now() }, true, activePage);
      setSelected({ kind: 'shape', id: copy.id });
    }
  };

  const toggleHideElement = (el: SelectedEl) => {
    if (el.kind === 'text') {
      const item = activePage.texts.find((t) => t.id === el.id);
      if (item) updateText(el.id, { hidden: !item.hidden });
    } else if (el.kind === 'mask') {
      const item = (activePage.masks || []).find((m) => m.id === el.id);
      if (item) updateMask(el.id, { hidden: !item.hidden });
    } else if (el.kind === 'image') {
      const item = (activePage.images || []).find((i) => i.id === el.id);
      if (item) updateImage(el.id, { hidden: !item.hidden });
    } else {
      const item = activePage.shapes.find((s) => s.id === el.id);
      if (item) updateShape(el.id, { hidden: !item.hidden });
    }
  };

  const moveLayerOrder = (el: SelectedEl, dir: 'front' | 'back') => {
    const reorder = <T extends { id: string }>(arr: T[]): T[] => {
      const idx = arr.findIndex((i) => i.id === el.id);
      if (idx < 0) return arr;
      const next = [...arr];
      const [item] = next.splice(idx, 1);
      if (dir === 'front') next.push(item);
      else next.unshift(item);
      return next;
    };
    if (el.kind === 'text') commitPage({ ...activePage, texts: reorder(activePage.texts), updatedAt: Date.now() }, true, activePage);
    if (el.kind === 'shape') commitPage({ ...activePage, shapes: reorder(activePage.shapes), updatedAt: Date.now() }, true, activePage);
    if (el.kind === 'mask') commitPage({ ...activePage, masks: reorder(activePage.masks || []), updatedAt: Date.now() }, true, activePage);
    if (el.kind === 'image') commitPage({ ...activePage, images: reorder(activePage.images || []), updatedAt: Date.now() }, true, activePage);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    const { x, y } = getCoords(e);

    if (eyedropperActive && selected) {
      const picked = sampleColorAt(x, y);
      if (selected.kind === 'mask') updateMask(selected.id, { color: picked });
      else if (selected.kind === 'text') updateText(selected.id, { color: picked });
      else if (selected.kind === 'shape') updateShape(selected.id, { fillColor: picked });
      setEyedropperActive(false);
      showToast(`تم التقاط اللون ${picked}`);
      return;
    }

    if (editingTextId) {
      setEditingTextId(null);
      return;
    }

    const hit = hitTest(x, y);
    if (!hit) {
      setSelected(null);
      return;
    }
    setSelected(hit.target);
    setRightTab('inspector');
    e.currentTarget.setPointerCapture(e.pointerId);

    const ctx = overlayRef.current!.getContext('2d')!;
    const b = getElementBounds(hit.target, ctx) || { x: 0, y: 0, w: 100, h: 40 };

    dragRef.current = {
      mode: hit.isResize ? 'resize' : 'move',
      target: hit.target,
      startX: x,
      startY: y,
      origX: b.x,
      origY: b.y,
      origW: b.w,
      origH: b.h,
      snapshot: activePage,
      livePage: activePage,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = getCoords(e);
    const dx = x - drag.startX;
    const dy = y - drag.startY;
    const t = drag.target;
    let nextPage = drag.livePage;

    if (drag.mode === 'move') {
      const nx = Math.round(drag.origX + dx);
      const ny = Math.round(drag.origY + dy);
      if (t.kind === 'text') {
        nextPage = { ...nextPage, texts: nextPage.texts.map((i) => (i.id === t.id ? { ...i, x: nx, y: ny } : i)), updatedAt: Date.now() };
      } else if (t.kind === 'image') {
        nextPage = { ...nextPage, images: (nextPage.images || []).map((i) => (i.id === t.id ? { ...i, x: nx, y: ny } : i)), updatedAt: Date.now() };
      } else if (t.kind === 'mask') {
        nextPage = { ...nextPage, masks: (nextPage.masks || []).map((i) => (i.id === t.id ? { ...i, x: nx, y: ny } : i)), updatedAt: Date.now() };
      } else {
        nextPage = { ...nextPage, shapes: nextPage.shapes.map((i) => (i.id === t.id ? { ...i, x: nx, y: ny } : i)), updatedAt: Date.now() };
      }
    } else {
      const origRight = drag.origX + drag.origW;
      const newW = Math.max(20, Math.round(drag.origW - dx));
      const newH = Math.max(16, Math.round(drag.origH + dy));
      const newX = origRight - newW;
      if (t.kind === 'text') {
        nextPage = { ...nextPage, texts: nextPage.texts.map((i) => (i.id === t.id ? { ...i, x: newX, w: Math.max(60, newW) } : i)), updatedAt: Date.now() };
      } else if (t.kind === 'image') {
        nextPage = { ...nextPage, images: (nextPage.images || []).map((i) => (i.id === t.id ? { ...i, x: newX, w: newW, h: newH } : i)), updatedAt: Date.now() };
      } else if (t.kind === 'mask') {
        nextPage = { ...nextPage, masks: (nextPage.masks || []).map((i) => (i.id === t.id ? { ...i, x: newX, w: newW, h: newH } : i)), updatedAt: Date.now() };
      } else {
        nextPage = { ...nextPage, shapes: nextPage.shapes.map((i) => (i.id === t.id ? { ...i, x: newX, w: newW, h: newH } : i)), updatedAt: Date.now() };
      }
    }

    drag.livePage = nextPage;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (dragRef.current) commitPage(dragRef.current.livePage, false);
      });
    }
  };

  const handlePointerUp = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    commitPage(drag.livePage, true, drag.snapshot);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCoords(e);
    const hit = hitTest(x, y);
    if (hit && hit.target.kind === 'text') {
      setSelected(hit.target);
      setEditingTextId(hit.target.id);
    }
  };

  // Quick Add Actions
  const addNewText = () => {
    const item: CanvasText = {
      id: generateId('tx'),
      x: Math.round(activePage.width / 2 - 140),
      y: Math.round(activePage.height / 3),
      w: 280,
      text: 'نص جديد قابل للتعديل',
      color: '#171C26',
      fontSize: 22,
      bold: false,
      fontFamily: '"IBM Plex Sans Arabic", system-ui, sans-serif',
      align: 'right',
      bgColor: 'transparent',
      opacity: 1,
    };
    commitPage({ ...activePage, texts: [...activePage.texts, item], updatedAt: Date.now() }, true, activePage);
    setSelected({ kind: 'text', id: item.id });
    setEditingTextId(item.id);
    setRightTab('inspector');
  };

  const addNewMask = () => {
    const mask: CanvasMask = {
      id: generateId('mask'),
      x: Math.round(activePage.width / 2 - 110),
      y: Math.round(activePage.height / 3),
      w: 220,
      h: 46,
      color: activePage.paperColor || '#FFFFFF',
      opacity: 1,
    };
    commitPage(
      { ...activePage, masks: [...(activePage.masks || []), mask], updatedAt: Date.now() },
      true,
      activePage
    );
    setSelected({ kind: 'mask', id: mask.id });
    setRightTab('inspector');
    showToast('اسحب مربع الطمس فوق أي جزء من الملف لإخفائه أو تغييره.');
  };

  const addNewShape = () => {
    const sh: CanvasShape = {
      id: generateId('sh'),
      type: 'rounded_rect',
      x: Math.round(activePage.width / 2 - 80),
      y: Math.round(activePage.height / 3),
      w: 160,
      h: 110,
      strokeColor: '#1E40AF',
      fillColor: '#DBEAFE',
      strokeWidth: 2.5,
      lineStyle: 'solid',
      opacity: 0.9,
    };
    commitPage({ ...activePage, shapes: [...activePage.shapes, sh], updatedAt: Date.now() }, true, activePage);
    setSelected({ kind: 'shape', id: sh.id });
    setRightTab('inspector');
  };

  const handleInsertImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const dims = await readImageDimensions(dataUrl);
      const maxW = Math.min(300, activePage.width * 0.5);
      const ratio = dims.width / dims.height;
      const item: CanvasImage = {
        id: generateId('img'),
        name: file.name,
        dataUrl,
        x: Math.round((activePage.width - maxW) / 2),
        y: Math.round(activePage.height / 4),
        w: Math.round(maxW),
        h: Math.round(maxW / ratio),
        opacity: 1,
        rotation: 0,
      };
      commitPage(
        { ...activePage, images: [...(activePage.images || []), item], updatedAt: Date.now() },
        true,
        activePage
      );
      setSelected({ kind: 'image', id: item.id });
      setRightTab('inspector');
      showToast('تمت إضافة الصورة داخل الصفحة');
    } finally {
      if (insertImgRef.current) insertImgRef.current.value = '';
    }
  };

  const handleReplaceBgImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      commitPage(
        {
          ...activePage,
          backgroundImage: dataUrl,
          backgroundImageName: file.name,
          hideBackground: false,
          updatedAt: Date.now(),
        },
        true,
        activePage
      );
      showToast('تم تغيير خلفية الصفحة');
    } finally {
      if (replaceBgImgRef.current) replaceBgImgRef.current.value = '';
    }
  };

  const handleReplaceSelectedImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selected || selected.kind !== 'image') return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      updateImage(selected.id, { dataUrl, name: file.name });
      showToast('تم استبدال الصورة');
    } finally {
      if (replaceItemImgRef.current) replaceItemImgRef.current.value = '';
    }
  };

  // Current selected items
  const selText = selected?.kind === 'text' ? activePage.texts.find((t) => t.id === selected.id) : undefined;
  const selMask = selected?.kind === 'mask' ? (activePage.masks || []).find((m) => m.id === selected.id) : undefined;
  const selImg = selected?.kind === 'image' ? (activePage.images || []).find((i) => i.id === selected.id) : undefined;
  const selShape = selected?.kind === 'shape' ? activePage.shapes.find((s) => s.id === selected.id) : undefined;
  const editingTextItem = editingTextId ? activePage.texts.find((t) => t.id === editingTextId) : undefined;

  const canUndo = (historyMap[activePage.id]?.length || 0) > 0;
  const canRedo = (futureMap[activePage.id]?.length || 0) > 0;

  const totalLayerCount =
    activePage.texts.length +
    (activePage.images?.length || 0) +
    (activePage.masks?.length || 0) +
    activePage.shapes.length;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#F5F6F8] text-[#171C26] dark:bg-[#0F131A] dark:text-[#E8ECF3]"
      dir="rtl"
    >
      {/* Hidden inputs */}
      <input ref={insertImgRef} type="file" accept="image/*" onChange={handleInsertImageFile} className="hidden" />
      <input ref={replaceBgImgRef} type="file" accept="image/*" onChange={handleReplaceBgImage} className="hidden" />
      <input ref={replaceItemImgRef} type="file" accept="image/*" onChange={handleReplaceSelectedImage} className="hidden" />

      {/* Top Studio Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E2E5EA] bg-white px-4 dark:border-[#263042] dark:bg-[#161C27]">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-white px-3 py-1.5 text-xs font-medium text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042] whitespace-nowrap"
          >
            <ArrowRight className="h-4 w-4" />
            العودة
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
              <span className="truncate text-sm font-bold">تعديل pdf — التحكم الكامل</span>
            </div>
          </div>
        </div>

        {/* Page-by-page navigation */}
        <div className="flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-[#F5F6F8] px-1.5 py-1 dark:border-[#263042] dark:bg-[#1D2533]">
          <button
            type="button"
            disabled={activeIdx <= 0}
            onClick={() => {
              const p = book.pages[activeIdx - 1];
              if (p) {
                setActivePageId(p.id);
                setSelected(null);
                setEditingTextId(null);
              }
            }}
            className="rounded p-1 hover:bg-white disabled:opacity-35 dark:hover:bg-[#161C27]"
            title="الصفحة السابقة"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="min-w-[92px] text-center text-xs font-medium tabular-nums">
            صفحة {activeIdx + 1} من {book.pages.length}
          </span>
          <button
            type="button"
            disabled={activeIdx >= book.pages.length - 1}
            onClick={() => {
              const p = book.pages[activeIdx + 1];
              if (p) {
                setActivePageId(p.id);
                setSelected(null);
                setEditingTextId(null);
              }
            }}
            className="rounded p-1 hover:bg-white disabled:opacity-35 dark:hover:bg-[#161C27]"
            title="الصفحة التالية"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activePage.rawPdfId && (
            <button
              type="button"
              disabled={extracting}
              onClick={() => handleExtractElements(true)}
              className="hidden items-center gap-1.5 rounded-lg border border-[#1E40AF]/30 bg-[#1E40AF]/8 px-2.5 py-1.5 text-xs font-medium text-[#1E40AF] hover:bg-[#1E40AF]/15 disabled:opacity-50 dark:border-[#60A5FA]/40 dark:bg-[#3B82F6]/20 dark:text-[#93C5FD] md:inline-flex whitespace-nowrap"
              title="إعادة استخراج النصوص الأصلية من ملف PDF"
            >
              {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              استخراج نصوص الصفحة
            </button>
          )}

          <div className="hidden items-center gap-0.5 lg:flex">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              className="rounded-lg p-1.5 hover:bg-[#F5F6F8] disabled:opacity-35 dark:hover:bg-[#1F2736]"
              title="تراجع"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              className="rounded-lg p-1.5 hover:bg-[#F5F6F8] disabled:opacity-35 dark:hover:bg-[#1F2736]"
              title="إعادة"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.1).toFixed(2))))}
              className="rounded-lg p-1.5 hover:bg-[#F5F6F8] dark:hover:bg-[#1F2736]"
              title="تصغير"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="min-w-[42px] text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.1).toFixed(2))))}
              className="rounded-lg p-1.5 hover:bg-[#F5F6F8] dark:hover:bg-[#1F2736]"
              title="تكبير"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onExportPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] whitespace-nowrap"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">تصدير PDF</span>
          </button>
        </div>
      </header>

      {/* Mobile panel switch bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E2E5EA] bg-white px-3 py-2 lg:hidden dark:border-[#263042] dark:bg-[#161C27]">
        <button
          type="button"
          onClick={() => setMobilePanel((p) => (p === 'layers' ? 'none' : 'layers'))}
          className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
            mobilePanel === 'layers'
              ? 'bg-[#1E40AF] text-white'
              : 'bg-[#F5F6F8] text-[#171C26] dark:bg-[#1D2533] dark:text-[#E8ECF3]'
          }`}
        >
          العناصر والإضافة ({totalLayerCount})
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel((p) => (p === 'props' ? 'none' : 'props'))}
          className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
            mobilePanel === 'props'
              ? 'bg-[#1E40AF] text-white'
              : 'bg-[#F5F6F8] text-[#171C26] dark:bg-[#1D2533] dark:text-[#E8ECF3]'
          }`}
        >
          الخصائص والخلفية
        </button>
      </div>

      {/* Main 3-Pane Editor */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Right Panel: Quick Add + Layers List */}
        <aside
          className={`${
            mobilePanel === 'layers' ? 'flex absolute inset-y-0 right-0 z-30 shadow-2xl' : 'hidden'
          } w-72 shrink-0 flex-col border-l border-[#E2E5EA] bg-white lg:static lg:flex lg:shadow-none dark:border-[#263042] dark:bg-[#161C27]`}
        >
          <div className="border-b border-[#E2E5EA] p-3 dark:border-[#263042]">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold">إضافة عنصر للصفحة</span>
              {mobilePanel === 'layers' && (
                <button type="button" onClick={() => setMobilePanel('none')} className="p-1">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={addNewText}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-[#FAFBFD] px-2 py-2 text-xs font-medium hover:border-[#1E40AF] hover:text-[#1E40AF] dark:border-[#263042] dark:bg-[#1D2533] dark:hover:border-[#60A5FA]"
              >
                <Type className="h-3.5 w-3.5" />
                نص جديد
              </button>
              <button
                type="button"
                onClick={() => insertImgRef.current?.click()}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-[#FAFBFD] px-2 py-2 text-xs font-medium hover:border-[#1E40AF] hover:text-[#1E40AF] dark:border-[#263042] dark:bg-[#1D2533] dark:hover:border-[#60A5FA]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                إضافة صورة
              </button>
              <button
                type="button"
                onClick={addNewMask}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-[#FAFBFD] px-2 py-2 text-xs font-medium hover:border-[#1E40AF] hover:text-[#1E40AF] dark:border-[#263042] dark:bg-[#1D2533] dark:hover:border-[#60A5FA]"
                title="مربع أبيض أو ملون لإخفاء أي كلمة أو صورة من الملف الأصلي"
              >
                <Eraser className="h-3.5 w-3.5" />
                طمس / إخفاء
              </button>
              <button
                type="button"
                onClick={addNewShape}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-[#FAFBFD] px-2 py-2 text-xs font-medium hover:border-[#1E40AF] hover:text-[#1E40AF] dark:border-[#263042] dark:bg-[#1D2533] dark:hover:border-[#60A5FA]"
              >
                <Shapes className="h-3.5 w-3.5" />
                شكل هندسي
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-b border-[#E2E5EA] px-3 py-2 text-xs font-semibold text-[#5B6472] dark:border-[#263042] dark:text-[#98A4B8]">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" />
              عناصر هذه الصفحة ({totalLayerCount})
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {totalLayerCount === 0 && (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] p-4 text-center text-xs text-[#5B6472] dark:border-[#334155] dark:text-[#98A4B8]">
                {extracting ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    جارٍ استخراج عناصر الصفحة...
                  </span>
                ) : (
                  'لا توجد عناصر مستخرجة بعد. أضف نصًا أو صورة أو طمسًا أو اضغط استخراج نصوص الصفحة.'
                )}
              </div>
            )}

            {/* Texts */}
            {activePage.texts.map((tx) => {
              const isSel = selected?.kind === 'text' && selected.id === tx.id;
              return (
                <div
                  key={tx.id}
                  onClick={() => {
                    setSelected({ kind: 'text', id: tx.id });
                    setRightTab('inspector');
                  }}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-xs transition-colors ${
                    isSel
                      ? 'border-[#1E40AF] bg-[#1E40AF]/8 dark:border-[#60A5FA] dark:bg-[#3B82F6]/20'
                      : 'border-[#E2E5EA] hover:bg-[#F5F6F8] dark:border-[#263042] dark:hover:bg-[#1D2533]'
                  }`}
                >
                  <Type className="h-3.5 w-3.5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
                  <span className={`min-w-0 flex-1 truncate ${tx.hidden ? 'line-through opacity-50' : ''}`}>
                    {tx.text || 'نص فارغ'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleHideElement({ kind: 'text', id: tx.id });
                    }}
                    className="p-0.5 text-[#5B6472] hover:text-[#171C26] dark:text-[#98A4B8]"
                    title={tx.hidden ? 'إظهار' : 'إخفاء'}
                  >
                    {tx.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteElement({ kind: 'text', id: tx.id });
                    }}
                    className="p-0.5 text-[#DC2626] hover:opacity-75"
                    title="حذف"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {/* Images */}
            {(activePage.images || []).map((im) => {
              const isSel = selected?.kind === 'image' && selected.id === im.id;
              return (
                <div
                  key={im.id}
                  onClick={() => {
                    setSelected({ kind: 'image', id: im.id });
                    setRightTab('inspector');
                  }}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                    isSel
                      ? 'border-[#1E40AF] bg-[#1E40AF]/8 dark:border-[#60A5FA] dark:bg-[#3B82F6]/20'
                      : 'border-[#E2E5EA] hover:bg-[#F5F6F8] dark:border-[#263042] dark:hover:bg-[#1D2533]'
                  }`}
                >
                  <ImagePlus className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" />
                  <span className="min-w-0 flex-1 truncate">{im.name || 'صورة'}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleHideElement({ kind: 'image', id: im.id });
                    }}
                    className="p-0.5 text-[#5B6472] dark:text-[#98A4B8]"
                  >
                    {im.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteElement({ kind: 'image', id: im.id });
                    }}
                    className="p-0.5 text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {/* Masks */}
            {(activePage.masks || []).map((m, idx) => {
              const isSel = selected?.kind === 'mask' && selected.id === m.id;
              return (
                <div
                  key={m.id}
                  onClick={() => {
                    setSelected({ kind: 'mask', id: m.id });
                    setRightTab('inspector');
                  }}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                    isSel
                      ? 'border-[#1E40AF] bg-[#1E40AF]/8 dark:border-[#60A5FA] dark:bg-[#3B82F6]/20'
                      : 'border-[#E2E5EA] hover:bg-[#F5F6F8] dark:border-[#263042] dark:hover:bg-[#1D2533]'
                  }`}
                >
                  <Square
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: '#64748B', fill: m.color }}
                  />
                  <span className="min-w-0 flex-1 truncate">منطقة طمس #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleHideElement({ kind: 'mask', id: m.id });
                    }}
                    className="p-0.5 text-[#5B6472] dark:text-[#98A4B8]"
                  >
                    {m.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteElement({ kind: 'mask', id: m.id });
                    }}
                    className="p-0.5 text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {/* Shapes */}
            {activePage.shapes.map((sh) => {
              const isSel = selected?.kind === 'shape' && selected.id === sh.id;
              const def = SHAPES_CATALOG.find((s) => s.type === sh.type);
              return (
                <div
                  key={sh.id}
                  onClick={() => {
                    setSelected({ kind: 'shape', id: sh.id });
                    setRightTab('inspector');
                  }}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                    isSel
                      ? 'border-[#1E40AF] bg-[#1E40AF]/8 dark:border-[#60A5FA] dark:bg-[#3B82F6]/20'
                      : 'border-[#E2E5EA] hover:bg-[#F5F6F8] dark:border-[#263042] dark:hover:bg-[#1D2533]'
                  }`}
                >
                  <Shapes className="h-3.5 w-3.5 shrink-0 text-[#B45309] dark:text-[#FBBF24]" />
                  <span className="min-w-0 flex-1 truncate">{def?.label || 'شكل هندسي'}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleHideElement({ kind: 'shape', id: sh.id });
                    }}
                    className="p-0.5 text-[#5B6472] dark:text-[#98A4B8]"
                  >
                    {sh.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteElement({ kind: 'shape', id: sh.id });
                    }}
                    className="p-0.5 text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {activePage.strokes.length > 0 && (
            <div className="border-t border-[#E2E5EA] p-2.5 dark:border-[#263042]">
              <button
                type="button"
                onClick={() => {
                  commitPage({ ...activePage, strokes: [], updatedAt: Date.now() }, true, activePage);
                  showToast('تم حذف خطوط القلم والتظليل في هذه الصفحة');
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                إزالة كل خطوط القلم ({activePage.strokes.length})
              </button>
            </div>
          )}
        </aside>

        {/* Center Interactive Page Canvas */}
        <main className="relative flex-1 overflow-auto bg-[#E9EDF2] p-6 sm:p-10 dark:bg-[#0B0E14]">
          {extracting && (
            <div className="fixed left-1/2 top-18 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[#E2E5EA] bg-white px-4 py-2 text-xs font-medium shadow-xl dark:border-[#263042] dark:bg-[#161C27]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1E40AF] dark:text-[#60A5FA]" />
              <span>جارٍ استخراج نصوص وعناصر الصفحة...</span>
            </div>
          )}

          {eyedropperActive && (
            <div className="fixed left-1/2 top-18 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-[#1E40AF] px-4 py-2 text-xs font-medium text-white shadow-xl">
              <Pipette className="h-4 w-4" />
              اضغط على أي مكان في الصفحة لالتقاط لونه
              <button type="button" onClick={() => setEyedropperActive(false)} className="mr-2 underline">
                إلغاء
              </button>
            </div>
          )}

          <div className="mx-auto flex flex-col items-center">
            <div
              className="relative shrink-0 paper-shadow bg-white"
              style={{
                width: Math.round(activePage.width * zoom),
                height: Math.round(activePage.height * zoom),
                backgroundColor: activePage.paperColor || '#FFFFFF',
              }}
            >
              <canvas ref={canvasRef} className="pointer-events-none block h-full w-full" />
              <canvas
                ref={overlayRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onDoubleClick={handleDoubleClick}
                className={`absolute inset-0 block h-full w-full touch-none ${
                  eyedropperActive ? 'cursor-crosshair' : 'cursor-pointer'
                }`}
              />

              {/* Inline Text Editor */}
              {editingTextItem && (
                <textarea
                  ref={textareaRef}
                  value={editingTextItem.text}
                  onChange={(e) => updateText(editingTextItem.id, { text: e.target.value }, false)}
                  onBlur={() => setEditingTextId(null)}
                  dir={detectTextDirection(editingTextItem.text || '')}
                  className="absolute z-20 resize-none rounded border-2 border-[#1E40AF] px-2 py-1 shadow-lg focus:outline-none"
                  style={{
                    left: editingTextItem.x * zoom,
                    top: editingTextItem.y * zoom,
                    width: Math.max(110, editingTextItem.w * zoom),
                    minHeight: Math.max(38, editingTextItem.fontSize * 1.9 * zoom),
                    fontSize: Math.max(11, editingTextItem.fontSize * zoom),
                    fontWeight: editingTextItem.bold ? 700 : 400,
                    fontStyle: editingTextItem.italic ? 'italic' : 'normal',
                    textDecoration: editingTextItem.underline ? 'underline' : 'none',
                    color: editingTextItem.color,
                    textAlign: editingTextItem.align,
                    fontFamily:
                      editingTextItem.fontFamily || '"IBM Plex Sans Arabic", system-ui, sans-serif',
                    backgroundColor:
                      editingTextItem.bgColor && editingTextItem.bgColor !== 'transparent'
                        ? editingTextItem.bgColor
                        : 'rgba(255,255,255,0.96)',
                  }}
                />
              )}
            </div>
          </div>
        </main>

        {/* Left Inspector Panel: Element Properties & Page Background */}
        <aside
          className={`${
            mobilePanel === 'props' ? 'flex absolute inset-y-0 left-0 z-30 shadow-2xl' : 'hidden'
          } w-80 shrink-0 flex-col border-r border-[#E2E5EA] bg-white lg:static lg:flex lg:shadow-none dark:border-[#263042] dark:bg-[#161C27]`}
        >
          <div className="flex border-b border-[#E2E5EA] dark:border-[#263042]">
            <button
              type="button"
              onClick={() => setRightTab('inspector')}
              className={`flex-1 py-2.5 text-xs font-semibold transition-colors ${
                rightTab === 'inspector'
                  ? 'border-b-2 border-[#1E40AF] text-[#1E40AF] dark:border-[#60A5FA] dark:text-[#60A5FA]'
                  : 'text-[#5B6472] dark:text-[#98A4B8]'
              }`}
            >
              خصائص العنصر
            </button>
            <button
              type="button"
              onClick={() => setRightTab('background')}
              className={`flex-1 py-2.5 text-xs font-semibold transition-colors ${
                rightTab === 'background'
                  ? 'border-b-2 border-[#1E40AF] text-[#1E40AF] dark:border-[#60A5FA] dark:text-[#60A5FA]'
                  : 'text-[#5B6472] dark:text-[#98A4B8]'
              }`}
            >
              خلفية الصفحة
            </button>
            {mobilePanel === 'props' && (
              <button type="button" onClick={() => setMobilePanel('none')} className="px-2">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {/* BACKGROUND TAB */}
            {(rightTab === 'background' || !selected) && (
              <div className="space-y-4">
                <div>
                  <label className="mb-2 flex items-center gap-1.5 font-semibold">
                    <Palette className="h-3.5 w-3.5 text-[#1E40AF] dark:text-[#60A5FA]" />
                    لون خلفية الصفحة
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {PAPER_COLORS.map((pc) => (
                      <button
                        key={pc.hex}
                        type="button"
                        onClick={() =>
                          commitPage({ ...activePage, paperColor: pc.hex, updatedAt: Date.now() }, true, activePage)
                        }
                        title={pc.name}
                        className={`h-7 w-7 rounded-full border transition-transform hover:scale-110 ${
                          activePage.paperColor === pc.hex
                            ? 'ring-2 ring-[#1E40AF] ring-offset-1 dark:ring-[#60A5FA] dark:ring-offset-[#161C27]'
                            : 'border-[#CBD5E1] dark:border-[#3B4A66]'
                        }`}
                        style={{ backgroundColor: pc.hex }}
                      />
                    ))}
                    <input
                      type="color"
                      value={activePage.paperColor || '#FFFFFF'}
                      onChange={(e) =>
                        commitPage({ ...activePage, paperColor: e.target.value, updatedAt: Date.now() }, false)
                      }
                      className="h-7 w-9 cursor-pointer rounded border border-[#E2E5EA] bg-white p-0.5 dark:border-[#263042] dark:bg-[#1D2533]"
                      title="اختر أي لون خلفية"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 font-semibold">نمط الورقة</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PAGE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          commitPage({ ...activePage, template: tpl.id, updatedAt: Date.now() }, true, activePage)
                        }
                        className={`rounded-lg border px-2 py-1.5 font-medium ${
                          activePage.template === tpl.id
                            ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
                            : 'border-[#E2E5EA] dark:border-[#263042]'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-[#E2E5EA] pt-3 dark:border-[#263042]">
                  <div className="font-semibold">صورة الخلفية الأصلية (PDF / صورة)</div>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E2E5EA] px-3 py-2 dark:border-[#263042]">
                    <span>إخفاء الخلفية الأصلية</span>
                    <input
                      type="checkbox"
                      checked={Boolean(activePage.hideBackground)}
                      onChange={(e) =>
                        commitPage(
                          { ...activePage, hideBackground: e.target.checked, updatedAt: Date.now() },
                          true,
                          activePage
                        )
                      }
                      className="h-4 w-4 accent-[#1E40AF]"
                    />
                  </label>

                  {activePage.backgroundImage && !activePage.hideBackground && (
                    <div>
                      <div className="mb-1 flex justify-between text-[#5B6472] dark:text-[#98A4B8]">
                        <span>شفافية الخلفية</span>
                        <span className="tabular-nums">{Math.round((activePage.backgroundOpacity ?? 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={activePage.backgroundOpacity ?? 1}
                        onChange={(e) =>
                          commitPage(
                            { ...activePage, backgroundOpacity: Number(e.target.value), updatedAt: Date.now() },
                            false
                          )
                        }
                        className="w-full accent-[#1E40AF]"
                      />
                    </div>
                  )}

                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => replaceBgImgRef.current?.click()}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E2E5EA] px-2.5 py-2 font-medium hover:border-[#1E40AF] dark:border-[#263042]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {activePage.backgroundImage ? 'تغيير صورة الخلفية' : 'رفع صورة خلفية'}
                    </button>
                    {activePage.backgroundImage && (
                      <button
                        type="button"
                        onClick={() =>
                          commitPage(
                            { ...activePage, backgroundImage: undefined, hideBackground: false, updatedAt: Date.now() },
                            true,
                            activePage
                          )
                        }
                        className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[#DC2626] hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400"
                        title="إزالة صورة الخلفية نهائيًا"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Common Selected Element Quick Actions */}
            {rightTab === 'inspector' && selected && (
              <div className="flex items-center gap-1 border-b border-[#E2E5EA] pb-3 dark:border-[#263042]">
                <button
                  type="button"
                  onClick={() => moveLayerOrder(selected, 'front')}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] px-2 py-1 hover:bg-[#F5F6F8] dark:border-[#263042] dark:hover:bg-[#1D2533]"
                  title="إحضار للأمام"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveLayerOrder(selected, 'back')}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] px-2 py-1 hover:bg-[#F5F6F8] dark:border-[#263042] dark:hover:bg-[#1D2533]"
                  title="إرسال للخلف"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => duplicateElement(selected)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] px-2 py-1 hover:bg-[#F5F6F8] dark:border-[#263042] dark:hover:bg-[#1D2533]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  تكرار
                </button>
                <button
                  type="button"
                  onClick={() => deleteElement(selected)}
                  className="mr-auto inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 font-medium text-[#DC2626] hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف
                </button>
              </div>
            )}

            {/* TEXT INSPECTOR */}
            {rightTab === 'inspector' && selText && (
              <div className="space-y-3.5">
                <div>
                  <label className="mb-1 block font-semibold">النص</label>
                  <textarea
                    rows={3}
                    dir={detectTextDirection(selText.text)}
                    value={selText.text}
                    onChange={(e) => updateText(selText.id, { text: e.target.value }, false)}
                    className="w-full rounded-lg border border-[#E2E5EA] bg-white p-2 text-xs leading-relaxed focus:border-[#1E40AF] focus:outline-none dark:border-[#263042] dark:bg-[#1D2533]"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold">نوع الخط</label>
                  <select
                    value={selText.fontFamily || EDITOR_FONTS[0].value}
                    onChange={(e) => updateText(selText.id, { fontFamily: e.target.value })}
                    className="w-full rounded-lg border border-[#E2E5EA] bg-white px-2 py-1.5 text-xs dark:border-[#263042] dark:bg-[#1D2533]"
                  >
                    {EDITOR_FONTS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold">حجم الخط</label>
                    <input
                      type="number"
                      min={8}
                      max={96}
                      value={selText.fontSize}
                      onChange={(e) =>
                        updateText(selText.id, { fontSize: Math.max(8, Math.min(96, Number(e.target.value) || 16)) }, false)
                      }
                      className="w-full rounded-lg border border-[#E2E5EA] bg-white px-2 py-1 tabular-nums dark:border-[#263042] dark:bg-[#1D2533]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">تباعد الأسطر</label>
                    <input
                      type="number"
                      min={1}
                      max={3}
                      step={0.1}
                      value={selText.lineHeight || 1.4}
                      onChange={(e) =>
                        updateText(selText.id, { lineHeight: Math.max(1, Math.min(3, Number(e.target.value) || 1.4)) }, false)
                      }
                      className="w-full rounded-lg border border-[#E2E5EA] bg-white px-2 py-1 tabular-nums dark:border-[#263042] dark:bg-[#1D2533]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateText(selText.id, { bold: !selText.bold })}
                    className={`rounded-md border p-1.5 ${
                      selText.bold
                        ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                        : 'border-[#E2E5EA] dark:border-[#263042]'
                    }`}
                    title="عريض"
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateText(selText.id, { italic: !selText.italic })}
                    className={`rounded-md border p-1.5 ${
                      selText.italic
                        ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                        : 'border-[#E2E5EA] dark:border-[#263042]'
                    }`}
                    title="مائل"
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateText(selText.id, { underline: !selText.underline })}
                    className={`rounded-md border p-1.5 ${
                      selText.underline
                        ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                        : 'border-[#E2E5EA] dark:border-[#263042]'
                    }`}
                    title="تسطير"
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>
                  <span className="mx-1 h-5 w-px bg-[#E2E5EA] dark:bg-[#263042]" />
                  {[
                    { id: 'right' as TextAlign, icon: AlignRight },
                    { id: 'center' as TextAlign, icon: AlignCenter },
                    { id: 'left' as TextAlign, icon: AlignLeft },
                  ].map((al) => {
                    const Icon = al.icon;
                    return (
                      <button
                        key={al.id}
                        type="button"
                        onClick={() => updateText(selText.id, { align: al.id })}
                        className={`rounded-md border p-1.5 ${
                          selText.align === al.id
                            ? 'border-[#1E40AF] bg-[#1E40AF] text-white'
                            : 'border-[#E2E5EA] dark:border-[#263042]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-semibold">لون الكلام</span>
                    <button
                      type="button"
                      onClick={() => setEyedropperActive(true)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                    >
                      <Pipette className="h-3 w-3" />
                      التقاط من الصفحة
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {INK_COLORS.slice(0, 10).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateText(selText.id, { color: c })}
                        className={`h-6 w-6 rounded-full border ${
                          selText.color === c ? 'ring-2 ring-[#1E40AF] ring-offset-1' : 'border-black/15'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={selText.color}
                      onChange={(e) => updateText(selText.id, { color: e.target.value }, false)}
                      className="h-6 w-8 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 font-semibold">خلفية النص</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateText(selText.id, { bgColor: 'transparent' })}
                      className={`rounded border px-2 py-0.5 text-[11px] ${
                        selText.bgColor === 'transparent'
                          ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF]'
                          : 'border-[#E2E5EA] dark:border-[#263042]'
                      }`}
                    >
                      شفافة
                    </button>
                    {['#FFFFFF', '#FEF08A', '#DBEAFE', '#DCFCE7', '#FCE7F3'].map((bg) => (
                      <button
                        key={bg}
                        type="button"
                        onClick={() => updateText(selText.id, { bgColor: bg })}
                        className="h-6 w-6 rounded border border-[#CBD5E1]"
                        style={{ backgroundColor: bg }}
                      />
                    ))}
                    <input
                      type="color"
                      value={selText.bgColor === 'transparent' ? '#FFFFFF' : selText.bgColor}
                      onChange={(e) => updateText(selText.id, { bgColor: e.target.value }, false)}
                      className="h-6 w-8 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </div>
                </div>

                {selText.fromPdf && selText.origRect && (
                  <div className="space-y-2 rounded-lg border border-[#E2E5EA] bg-[#FAFBFD] p-2.5 dark:border-[#263042] dark:bg-[#1D2533]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">تغطية النص الأصلي للـ PDF</span>
                      <input
                        type="checkbox"
                        checked={selText.origRect.enabled !== false}
                        onChange={(e) =>
                          updateText(selText.id, {
                            origRect: { ...selText.origRect!, enabled: e.target.checked },
                          })
                        }
                        className="h-4 w-4 accent-[#1E40AF]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#5B6472] dark:text-[#98A4B8]">لون التغطية:</span>
                      <input
                        type="color"
                        value={selText.origRect.bgFill || '#FFFFFF'}
                        onChange={(e) =>
                          updateText(
                            selText.id,
                            { origRect: { ...selText.origRect!, bgFill: e.target.value } },
                            false
                          )
                        }
                        className="h-6 w-10 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label className="mb-0.5 block text-[10px] text-[#5B6472] dark:text-[#98A4B8]">أفقي X</label>
                    <input
                      type="number"
                      value={Math.round(selText.x)}
                      onChange={(e) => updateText(selText.id, { x: Number(e.target.value) || 0 }, false)}
                      className="w-full rounded border border-[#E2E5EA] px-1.5 py-1 tabular-nums dark:border-[#263042] dark:bg-[#1D2533]"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-[#5B6472] dark:text-[#98A4B8]">رأسي Y</label>
                    <input
                      type="number"
                      value={Math.round(selText.y)}
                      onChange={(e) => updateText(selText.id, { y: Number(e.target.value) || 0 }, false)}
                      className="w-full rounded border border-[#E2E5EA] px-1.5 py-1 tabular-nums dark:border-[#263042] dark:bg-[#1D2533]"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-[#5B6472] dark:text-[#98A4B8]">العرض</label>
                    <input
                      type="number"
                      min={40}
                      value={Math.round(selText.w)}
                      onChange={(e) => updateText(selText.id, { w: Math.max(40, Number(e.target.value) || 80) }, false)}
                      className="w-full rounded border border-[#E2E5EA] px-1.5 py-1 tabular-nums dark:border-[#263042] dark:bg-[#1D2533]"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[#5B6472] dark:text-[#98A4B8]">
                    <span>الشفافية</span>
                    <span className="tabular-nums">{Math.round((selText.opacity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selText.opacity ?? 1}
                    onChange={(e) => updateText(selText.id, { opacity: Number(e.target.value) }, false)}
                    className="w-full accent-[#1E40AF]"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[#5B6472] dark:text-[#98A4B8]">
                    <span>الدوران</span>
                    <span className="tabular-nums">{selText.rotation ?? 0}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={selText.rotation ?? 0}
                    onChange={(e) => updateText(selText.id, { rotation: Number(e.target.value) }, false)}
                    className="w-full accent-[#1E40AF]"
                  />
                </div>
              </div>
            )}

            {/* MASK INSPECTOR */}
            {rightTab === 'inspector' && selMask && (
              <div className="space-y-3.5">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-semibold">لون مربع الطمس</span>
                    <button
                      type="button"
                      onClick={() => setEyedropperActive(true)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#1E40AF] hover:underline dark:text-[#60A5FA]"
                    >
                      <Pipette className="h-3 w-3" />
                      التقاط من الصفحة
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[activePage.paperColor || '#FFFFFF', '#FFFFFF', '#F3F4F6', '#FEF9C3', '#171C26'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateMask(selMask.id, { color: c })}
                        className="h-7 w-7 rounded border border-[#CBD5E1]"
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={selMask.color}
                      onChange={(e) => updateMask(selMask.id, { color: e.target.value }, false)}
                      className="h-7 w-10 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="font-semibold">الشفافية</span>
                    <span className="tabular-nums">{Math.round(selMask.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selMask.opacity}
                    onChange={(e) => updateMask(selMask.id, { opacity: Number(e.target.value) }, false)}
                    className="w-full accent-[#1E40AF]"
                  />
                </div>
              </div>
            )}

            {/* IMAGE INSPECTOR */}
            {rightTab === 'inspector' && selImg && (
              <div className="space-y-3.5">
                <button
                  type="button"
                  onClick={() => replaceItemImgRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#E2E5EA] py-2 font-medium hover:border-[#1E40AF] dark:border-[#263042]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  استبدال هذه الصورة
                </button>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="font-semibold">الشفافية</span>
                    <span className="tabular-nums">{Math.round(selImg.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selImg.opacity}
                    onChange={(e) => updateImage(selImg.id, { opacity: Number(e.target.value) }, false)}
                    className="w-full accent-[#1E40AF]"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="font-semibold">الدوران</span>
                    <span className="tabular-nums">{selImg.rotation ?? 0}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={selImg.rotation ?? 0}
                    onChange={(e) => updateImage(selImg.id, { rotation: Number(e.target.value) }, false)}
                    className="w-full accent-[#1E40AF]"
                  />
                </div>
              </div>
            )}

            {/* SHAPE INSPECTOR */}
            {rightTab === 'inspector' && selShape && (
              <div className="space-y-3.5">
                <div>
                  <label className="mb-1 block font-semibold">نوع الشكل</label>
                  <select
                    value={selShape.type}
                    onChange={(e) => updateShape(selShape.id, { type: e.target.value as ShapeType })}
                    className="w-full rounded-lg border border-[#E2E5EA] bg-white px-2 py-1.5 dark:border-[#263042] dark:bg-[#1D2533]"
                  >
                    {SHAPE_CATEGORIES.map((cat) => (
                      <optgroup key={cat.id} label={cat.label}>
                        {SHAPES_CATALOG.filter((s) => s.category === cat.id).map((s) => (
                          <option key={s.type} value={s.type}>
                            {s.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold">لون الإطار</label>
                    <input
                      type="color"
                      value={selShape.strokeColor}
                      onChange={(e) => updateShape(selShape.id, { strokeColor: e.target.value }, false)}
                      className="h-8 w-full cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">لون التعبئة</label>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateShape(selShape.id, { fillColor: 'transparent' })}
                        className="rounded border border-[#E2E5EA] px-2 text-[10px] dark:border-[#263042]"
                      >
                        شفاف
                      </button>
                      <input
                        type="color"
                        value={selShape.fillColor === 'transparent' ? '#DBEAFE' : selShape.fillColor}
                        onChange={(e) => updateShape(selShape.id, { fillColor: e.target.value }, false)}
                        className="h-8 flex-1 cursor-pointer rounded border border-[#E2E5EA] p-0.5"
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">نوع الخط</label>
                  <select
                    value={selShape.lineStyle}
                    onChange={(e) => updateShape(selShape.id, { lineStyle: e.target.value as LineStyle })}
                    className="w-full rounded-lg border border-[#E2E5EA] bg-white px-2 py-1.5 dark:border-[#263042] dark:bg-[#1D2533]"
                  >
                    <option value="solid">خط متصل</option>
                    <option value="dashed">خط متقطع</option>
                    <option value="dotted">خط منقّط</option>
                  </select>
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="font-semibold">السُمك</span>
                    <span className="tabular-nums">{selShape.strokeWidth}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={14}
                    step={0.5}
                    value={selShape.strokeWidth}
                    onChange={(e) => updateShape(selShape.id, { strokeWidth: Number(e.target.value) }, false)}
                    className="w-full accent-[#1E40AF]"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="font-semibold">الشفافية</span>
                    <span className="tabular-nums">{Math.round(selShape.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selShape.opacity}
                    onChange={(e) => updateShape(selShape.id, { opacity: Number(e.target.value) }, false)}
                    className="w-full accent-[#1E40AF]"
                  />
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#171C26] px-4 py-2.5 text-xs font-medium text-white shadow-xl dark:bg-[#E8ECF3] dark:text-[#0F131A]">
          {toast}
        </div>
      )}
    </div>
  );
}
