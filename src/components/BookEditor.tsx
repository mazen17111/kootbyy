import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bold,
  BookPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  FileDown,
  FilePlus2,
  FileText,
  FlipHorizontal2,
  Hand,
  Highlighter,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  PenTool,
  Redo2,
  Settings,
  Settings2,
  Shapes,
  Star,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AppSettings,
  Book,
  BookAttachment,
  BookPage,
  CanvasShape,
  CanvasStroke,
  CanvasText,
  LineStyle,
  PageTemplate,
  ShapeType,
  TextAlign,
  ToolType,
} from '../types/book';
import {
  DEFAULT_PAGE_HEIGHT,
  DEFAULT_PAGE_WIDTH,
  HIGHLIGHTER_COLORS,
  INK_COLORS,
  PAGE_TEMPLATES,
  PAPER_COLORS,
  SHAPE_CATEGORIES,
  SHAPES_CATALOG,
} from '../lib/constants';
import { generateId } from '../lib/db';
import {
  importPdfAsPages,
  readFileAsDataUrl,
  readImageDimensions,
} from '../lib/pdfService';
import {
  drawShape,
  getShapePreviewSVG,
  isPointNearStroke,
  measureTextBoxHeight,
  renderFullPageToContext,
} from '../lib/shapeRenderer';
import { AttachmentsDrawer } from './AttachmentsDrawer';
import { ConfirmModal } from './ConfirmModal';
import { PageThumbnail } from './PageThumbnail';
import { ShapePickerMenu } from './ShapePickerMenu';
import { StaticPageCanvas } from './StaticPageCanvas';

interface BookEditorProps {
  book: Book;
  settings: AppSettings;
  isStandaloneFile?: boolean;
  onConvertToBook?: () => void;
  onUpdateBook: (updated: Book) => void;
  onBack: () => void;
  onEditBookMeta: () => void;
  onExportPdf: () => void;
  onOpenSettings: () => void;
}

interface SelectionState {
  kind: 'shape' | 'text';
  id: string;
}

interface DragState {
  mode: 'draw-stroke' | 'erase' | 'draw-shape' | 'move' | 'resize';
  startX: number;
  startY: number;
  origX?: number;
  origY?: number;
  origW?: number;
  origH?: number;
  target?: SelectionState;
  currentStroke?: CanvasStroke;
  draftShape?: CanvasShape;
  erasedAny?: boolean;
  snapshotBefore?: BookPage;
}

export function BookEditor({
  book,
  settings,
  isStandaloneFile = false,
  onConvertToBook,
  onUpdateBook,
  onBack,
  onEditBookMeta,
  onExportPdf,
  onOpenSettings,
}: BookEditorProps) {
  const isContinuous = settings.pageViewMode === 'continuous';
  const [activePageId, setActivePageId] = useState<string>(book.pages[0]?.id || '');
  const [tool, setTool] = useState<ToolType>('pen');
  const [selectedShapeType, setSelectedShapeType] = useState<ShapeType>('triangle');
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [addPageMenuOpen, setAddPageMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(!isStandaloneFile || book.pages.length > 1);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [pageSettingsOpen, setPageSettingsOpen] = useState(false);

  // Tool Properties
  const [penColor, setPenColor] = useState('#171C26');
  const [penSize, setPenSize] = useState(3.5);
  const [highlighterColor, setHighlighterColor] = useState('#FDE047');
  const [highlighterSize, setHighlighterSize] = useState(24);
  const [shapeStrokeColor, setShapeStrokeColor] = useState('#1E40AF');
  const [shapeFillColor, setShapeFillColor] = useState('#DBEAFE');
  const [shapeStrokeWidth, setShapeStrokeWidth] = useState(2.5);
  const [shapeLineStyle, setShapeLineStyle] = useState<LineStyle>('solid');
  const [shapeOpacity, setShapeOpacity] = useState(0.95);
  const [textColor, setTextColor] = useState('#171C26');
  const [textSize, setTextSize] = useState(20);
  const [textBold, setTextBold] = useState(false);
  const [textAlign, setTextAlign] = useState<TextAlign>('right');
  const [textBgColor, setTextBgColor] = useState('transparent');

  // Selection & Inline text edit
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.88);
  const [importingStatus, setImportingStatus] = useState<string | null>(null);
  const [deletePageConfirm, setDeletePageConfirm] = useState<string | null>(null);
  const [clearDrawingsConfirm, setClearDrawingsConfirm] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Per-page undo / redo stacks
  const [historyMap, setHistoryMap] = useState<Record<string, BookPage[]>>({});
  const [futureMap, setFutureMap] = useState<Record<string, BookPage[]>>({});

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const pageElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const dragRef = useRef<DragState | null>(null);
  const imageUploadRef = useRef<HTMLInputElement>(null);
  const pdfUploadRef = useRef<HTMLInputElement>(null);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const addPageMenuRef = useRef<HTMLDivElement>(null);
  const pageSettingsRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Multi-touch pinch-to-zoom & drag-to-pan refs
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panMovedRef = useRef(false);
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    startMidX: number;
    startMidY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);
  const panStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);

  const activePage = book.pages.find((p) => p.id === activePageId) || book.pages[0];
  const activePageIndex = Math.max(0, book.pages.findIndex((p) => p.id === activePage?.id));

  const scrollToPage = useCallback(
    (pageId: string) => {
      if (isContinuous) {
        requestAnimationFrame(() => {
          pageElRefs.current.get(pageId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      } else {
        viewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [isContinuous]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  // Ensure valid activePageId when pages change
  useEffect(() => {
    if (!activePage && book.pages.length > 0) {
      setActivePageId(book.pages[0].id);
    }
  }, [activePage, book.pages]);

  // Fit zoom on initial mount for smaller screens
  useEffect(() => {
    if (!viewportRef.current) return;
    const availW = viewportRef.current.clientWidth - 48;
    if (availW > 0 && availW < DEFAULT_PAGE_WIDTH) {
      setZoom(Math.max(0.4, Number((availW / DEFAULT_PAGE_WIDTH).toFixed(2))));
    }
  }, []);

  // Desktop Ctrl/Cmd + Wheel smooth zoom on viewport
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        const oldZoom = zoomRef.current;
        const nextZoom = Math.max(0.35, Math.min(3, Number((oldZoom * factor).toFixed(2))));
        if (nextZoom === oldZoom) return;
        const rect = vp.getBoundingClientRect();
        const offsetX = e.clientX - rect.left + vp.scrollLeft;
        const offsetY = e.clientY - rect.top + vp.scrollTop;
        const ratio = nextZoom / oldZoom;
        setZoom(nextZoom);
        requestAnimationFrame(() => {
          vp.scrollLeft = offsetX * ratio - (e.clientX - rect.left);
          vp.scrollTop = offsetY * ratio - (e.clientY - rect.top);
        });
      }
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, []);

  // Close popovers on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (shapeMenuRef.current && !shapeMenuRef.current.contains(e.target as Node)) {
        setShapeMenuOpen(false);
      }
      if (addPageMenuRef.current && !addPageMenuRef.current.contains(e.target as Node)) {
        setAddPageMenuOpen(false);
      }
      if (pageSettingsRef.current && !pageSettingsRef.current.contains(e.target as Node)) {
        setPageSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Focus inline textarea when editing starts
  useEffect(() => {
    if (editingTextId && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [editingTextId]);

  const commitPageChange = useCallback(
    (nextPage: BookPage, recordHistory = true, previousSnapshot?: BookPage) => {
      if (recordHistory && previousSnapshot) {
        setHistoryMap((prev) => {
          const stack = prev[nextPage.id] || [];
          return { ...prev, [nextPage.id]: [...stack.slice(-29), previousSnapshot] };
        });
        setFutureMap((prev) => ({ ...prev, [nextPage.id]: [] }));
      }
      const nextBook: Book = {
        ...book,
        updatedAt: Date.now(),
        pages: book.pages.map((p) => (p.id === nextPage.id ? nextPage : p)),
      };
      onUpdateBook(nextBook);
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
    setSelection(null);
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
    setSelection(null);
    setEditingTextId(null);
    onUpdateBook({
      ...book,
      updatedAt: Date.now(),
      pages: book.pages.map((p) => (p.id === nextPage.id ? nextPage : p)),
    });
  }, [activePage, book, futureMap, onUpdateBook]);

  const deleteSelected = useCallback(() => {
    if (!activePage || !selection) return;
    const snapshot = activePage;
    if (selection.kind === 'shape') {
      commitPageChange(
        {
          ...activePage,
          shapes: activePage.shapes.filter((s) => s.id !== selection.id),
          updatedAt: Date.now(),
        },
        true,
        snapshot
      );
    } else {
      commitPageChange(
        {
          ...activePage,
          texts: activePage.texts.filter((t) => t.id !== selection.id),
          updatedAt: Date.now(),
        },
        true,
        snapshot
      );
    }
    setSelection(null);
    setEditingTextId(null);
  }, [activePage, selection, commitPageChange]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const inInput =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
      if (inInput) {
        if (e.key === 'Escape') setEditingTextId(null);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        setSelection(null);
        setShapeMenuOpen(false);
        setEditingTextId(null);
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if (e.key.toLowerCase() === 'v') setTool('select');
      if (e.key.toLowerCase() === 'm') setTool('hand');
      if (e.key.toLowerCase() === 'p') setTool('pen');
      if (e.key.toLowerCase() === 'h') setTool('highlighter');
      if (e.key.toLowerCase() === 'e') setTool('eraser');
      if (e.key.toLowerCase() === 't') setTool('text');
      if (e.key.toLowerCase() === 's') setTool('shape');
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
        panStateRef.current = null;
        setIsPanning(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleUndo, handleRedo, selection, deleteSelected]);

  // Render active canvas (including draft stroke/shape and selection box)
  const renderCanvas = useCallback(
    (draftStroke?: CanvasStroke, draftShape?: CanvasShape) => {
      const canvas = canvasRef.current;
      if (!canvas || !activePage) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(activePage.width * dpr);
      const targetH = Math.round(activePage.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, activePage.width, activePage.height);

      let bgImg: HTMLImageElement | null = null;
      if (activePage.backgroundImage) {
        const cached = imageCacheRef.current.get(activePage.backgroundImage);
        if (cached && cached.complete) {
          bgImg = cached;
        } else {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            imageCacheRef.current.set(activePage.backgroundImage!, img);
            renderCanvas();
          };
          img.src = activePage.backgroundImage;
        }
      }

      const pageToDraw: BookPage = draftStroke
        ? { ...activePage, strokes: [...activePage.strokes, draftStroke] }
        : activePage;

      renderFullPageToContext(ctx, pageToDraw, bgImg);

      if (draftShape) {
        drawShape(ctx, draftShape);
      }

      // Draw selection outline & resize handle
      if (selection && !editingTextId) {
        if (selection.kind === 'shape') {
          const sh = activePage.shapes.find((s) => s.id === selection.id);
          if (sh) {
            drawSelectionFrame(ctx, sh.x, sh.y, sh.w, sh.h);
          }
        } else {
          const tx = activePage.texts.find((t) => t.id === selection.id);
          if (tx) {
            const h = measureTextBoxHeight(ctx, tx);
            drawSelectionFrame(ctx, tx.x, tx.y, tx.w, h);
          }
        }
      }

      ctx.restore();
    },
    [activePage, selection, editingTextId]
  );

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas, settings.pageViewMode]);

  const drawSelectionFrame = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number
  ) => {
    ctx.save();
    ctx.strokeStyle = '#1E40AF';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
    ctx.setLineDash([]);

    // Resize handle on bottom-left (natural corner in RTL)
    const hx = x - 4;
    const hy = y + h + 4;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#1E40AF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(hx - 6, hy - 6, 12, 12);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const getLogicalCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !activePage) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * activePage.width,
      y: ((e.clientY - rect.top) / rect.height) * activePage.height,
    };
  };

  const hitTestSelection = (x: number, y: number): { target: SelectionState; isResize: boolean } | null => {
    if (!activePage || !canvasRef.current) return null;
    const ctx = canvasRef.current.getContext('2d')!;

    // First check resize handle of currently selected item
    if (selection) {
      if (selection.kind === 'shape') {
        const sh = activePage.shapes.find((s) => s.id === selection.id);
        if (sh) {
          const hx = sh.x - 4;
          const hy = sh.y + sh.h + 4;
          if (Math.abs(x - hx) <= 14 && Math.abs(y - hy) <= 14) {
            return { target: selection, isResize: true };
          }
        }
      } else {
        const tx = activePage.texts.find((t) => t.id === selection.id);
        if (tx) {
          const h = measureTextBoxHeight(ctx, tx);
          const hx = tx.x - 4;
          const hy = tx.y + h + 4;
          if (Math.abs(x - hx) <= 14 && Math.abs(y - hy) <= 14) {
            return { target: selection, isResize: true };
          }
        }
      }
    }

    // Check texts (top layer)
    for (let i = activePage.texts.length - 1; i >= 0; i--) {
      const tx = activePage.texts[i];
      const h = measureTextBoxHeight(ctx, tx);
      if (x >= tx.x - 6 && x <= tx.x + tx.w + 6 && y >= tx.y - 6 && y <= tx.y + h + 6) {
        return { target: { kind: 'text', id: tx.id }, isResize: false };
      }
    }

    // Check shapes
    for (let i = activePage.shapes.length - 1; i >= 0; i--) {
      const sh = activePage.shapes[i];
      if (x >= sh.x - 10 && x <= sh.x + sh.w + 10 && y >= sh.y - 10 && y <= sh.y + sh.h + 10) {
        return { target: { kind: 'shape', id: sh.id }, isResize: false };
      }
    }

    return null;
  };

  const startViewportPan = (pointerId: number, clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    panMovedRef.current = false;
    panStateRef.current = {
      pointerId,
      startX: clientX,
      startY: clientY,
      startScrollLeft: vp.scrollLeft,
      startScrollTop: vp.scrollTop,
    };
    setIsPanning(true);
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const vp = viewportRef.current;
    if (!vp) return;

    // Track touch pointers for two-finger pinch-to-zoom & pan
    if (e.pointerType === 'touch') {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointsRef.current.size === 2) {
        // Cancel any accidental single-finger stroke/shape drag immediately!
        dragRef.current = null;
        panStateRef.current = null;
        setIsPanning(false);
        renderCanvas();

        const pts = Array.from(touchPointsRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        pinchStateRef.current = {
          startDist: Math.max(10, dist),
          startZoom: zoomRef.current,
          startMidX: midX,
          startMidY: midY,
          startScrollLeft: vp.scrollLeft,
          startScrollTop: vp.scrollTop,
        };
        return;
      }
    }

    // Allow panning by dragging on empty backdrop outside the canvas, OR middle mouse button
    const isBackdrop = e.target === e.currentTarget || (e.target as HTMLElement).dataset?.panBackdrop === 'true';
    if (isBackdrop || e.button === 1 || tool === 'hand' || spacePressed) {
      startViewportPan(e.pointerId, e.clientX, e.clientY);
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const vp = viewportRef.current;
    if (!vp) return;

    if (e.pointerType === 'touch' && touchPointsRef.current.has(e.pointerId)) {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Handle active two-finger pinch-to-zoom + two-finger pan
    if (pinchStateRef.current && touchPointsRef.current.size >= 2) {
      const pts = Array.from(touchPointsRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const pinch = pinchStateRef.current;

      const scaleFactor = dist / pinch.startDist;
      const nextZoom = Math.max(0.35, Math.min(3, Number((pinch.startZoom * scaleFactor).toFixed(3))));
      const ratio = nextZoom / pinch.startZoom;

      const rect = vp.getBoundingClientRect();
      const originX = pinch.startMidX - rect.left + pinch.startScrollLeft;
      const originY = pinch.startMidY - rect.top + pinch.startScrollTop;

      setZoom(nextZoom);
      vp.scrollLeft = originX * ratio - (midX - rect.left);
      vp.scrollTop = originY * ratio - (midY - rect.top);
      return;
    }

    // Handle single-finger/mouse drag-to-pan (grab & pull)
    if (panStateRef.current && panStateRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - panStateRef.current.startX;
      const dy = e.clientY - panStateRef.current.startY;
      if (Math.hypot(dx, dy) > 6) {
        panMovedRef.current = true;
      }
      vp.scrollLeft = panStateRef.current.startScrollLeft - dx;
      vp.scrollTop = panStateRef.current.startScrollTop - dy;
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') {
      touchPointsRef.current.delete(e.pointerId);
      if (touchPointsRef.current.size < 2) {
        pinchStateRef.current = null;
      }
    }
    if (panStateRef.current && panStateRef.current.pointerId === e.pointerId) {
      panStateRef.current = null;
      setIsPanning(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePage || e.button === 2) return;
    setShapeMenuOpen(false);
    setAddPageMenuOpen(false);
    setPageSettingsOpen(false);

    // If two fingers are touching or pinching, don't start drawing
    if (e.pointerType === 'touch' && touchPointsRef.current.size >= 1) {
      // Also record this pointer at viewport level immediately
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointsRef.current.size >= 2) {
        dragRef.current = null;
        return;
      }
    }

    // Pan mode (hand tool, space bar, or middle mouse)
    if (tool === 'hand' || spacePressed || e.button === 1) {
      e.stopPropagation();
      startViewportPan(e.pointerId, e.clientX, e.clientY);
      return;
    }

    if (editingTextId) {
      setEditingTextId(null);
      return;
    }

    const { x, y } = getLogicalCoords(e);
    e.currentTarget.setPointerCapture(e.pointerId);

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
        snapshotBefore: activePage,
      };
      renderCanvas(stroke);
      return;
    }

    if (tool === 'eraser') {
      const remaining = activePage.strokes.filter((s) => !isPointNearStroke(x, y, s, 16));
      const erased = remaining.length !== activePage.strokes.length;
      dragRef.current = {
        mode: 'erase',
        startX: x,
        startY: y,
        erasedAny: erased,
        snapshotBefore: activePage,
      };
      if (erased) {
        commitPageChange({ ...activePage, strokes: remaining, updatedAt: Date.now() }, false);
      }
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
        snapshotBefore: activePage,
      };
      return;
    }

    if (tool === 'text') {
      // Check if clicking an existing text box first
      const hit = hitTestSelection(x, y);
      if (hit && hit.target.kind === 'text') {
        setSelection(hit.target);
        setEditingTextId(hit.target.id);
        return;
      }

      const defaultW = 280;
      const clampedX = Math.max(24, Math.min(activePage.width - defaultW - 24, x - defaultW + 20));
      const clampedY = Math.max(24, Math.min(activePage.height - 80, y - 16));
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
      commitPageChange(
        {
          ...activePage,
          texts: [...activePage.texts, newText],
          updatedAt: Date.now(),
        },
        true,
        activePage
      );
      setSelection({ kind: 'text', id: newText.id });
      setEditingTextId(newText.id);
      return;
    }

    if (tool === 'select') {
      const hit = hitTestSelection(x, y);
      if (!hit) {
        setSelection(null);
        return;
      }
      setSelection(hit.target);
      if (hit.target.kind === 'shape') {
        const sh = activePage.shapes.find((s) => s.id === hit.target.id);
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
          snapshotBefore: activePage,
        };
      } else {
        const tx = activePage.texts.find((t) => t.id === hit.target.id);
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
          snapshotBefore: activePage,
        };
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || !activePage) return;
    const { x, y } = getLogicalCoords(e);

    if (drag.mode === 'draw-stroke' && drag.currentStroke) {
      drag.currentStroke = {
        ...drag.currentStroke,
        points: [...drag.currentStroke.points, { x, y }],
      };
      renderCanvas(drag.currentStroke);
      return;
    }

    if (drag.mode === 'erase') {
      const remaining = activePage.strokes.filter((s) => !isPointNearStroke(x, y, s, 18));
      if (remaining.length !== activePage.strokes.length) {
        drag.erasedAny = true;
        commitPageChange({ ...activePage, strokes: remaining, updatedAt: Date.now() }, false);
      }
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
      renderCanvas(undefined, nextShape);
      return;
    }

    if (drag.mode === 'move' && drag.target) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (drag.target.kind === 'shape') {
        commitPageChange(
          {
            ...activePage,
            shapes: activePage.shapes.map((s) =>
              s.id === drag.target!.id
                ? { ...s, x: (drag.origX || 0) + dx, y: (drag.origY || 0) + dy }
                : s
            ),
            updatedAt: Date.now(),
          },
          false
        );
      } else {
        commitPageChange(
          {
            ...activePage,
            texts: activePage.texts.map((t) =>
              t.id === drag.target!.id
                ? { ...t, x: (drag.origX || 0) + dx, y: (drag.origY || 0) + dy }
                : t
            ),
            updatedAt: Date.now(),
          },
          false
        );
      }
      return;
    }

    if (drag.mode === 'resize' && drag.target) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (drag.target.kind === 'shape') {
        const origRight = (drag.origX || 0) + (drag.origW || 40);
        let newW = Math.max(24, (drag.origW || 40) - dx);
        let newH = Math.max(24, (drag.origH || 40) + dy);
        if (e.shiftKey) {
          const s = Math.max(newW, newH);
          newW = s;
          newH = s;
        }
        commitPageChange(
          {
            ...activePage,
            shapes: activePage.shapes.map((s) =>
              s.id === drag.target!.id ? { ...s, x: origRight - newW, w: newW, h: newH } : s
            ),
            updatedAt: Date.now(),
          },
          false
        );
      } else {
        const origRight = (drag.origX || 0) + (drag.origW || 180);
        const newW = Math.max(90, (drag.origW || 180) - dx);
        commitPageChange(
          {
            ...activePage,
            texts: activePage.texts.map((t) =>
              t.id === drag.target!.id ? { ...t, x: origRight - newW, w: newW } : t
            ),
            updatedAt: Date.now(),
          },
          false
        );
      }
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || !activePage) return;

    if (drag.mode === 'draw-stroke' && drag.currentStroke) {
      commitPageChange(
        {
          ...activePage,
          strokes: [...activePage.strokes, drag.currentStroke],
          updatedAt: Date.now(),
        },
        true,
        drag.snapshotBefore
      );
      return;
    }

    if (drag.mode === 'erase' && drag.erasedAny && drag.snapshotBefore) {
      setHistoryMap((prev) => {
        const stack = prev[activePage.id] || [];
        return { ...prev, [activePage.id]: [...stack.slice(-29), drag.snapshotBefore!] };
      });
      return;
    }

    if (drag.mode === 'draw-shape' && drag.draftShape) {
      const sh = drag.draftShape;
      // If user just clicked without dragging, insert a nice default-size shape!
      const finalShape: CanvasShape =
        sh.w < 16 && sh.h < 16
          ? {
              ...sh,
              x: Math.max(20, sh.x - 70),
              y: Math.max(20, sh.y - 60),
              w: 140,
              h: sh.type === 'line' || sh.type === 'arrow' || sh.type === 'double_arrow' || sh.type === 'number_line' || sh.type === 'dashed_line' || sh.type === 'double_line' ? 40 : 120,
            }
          : sh;
      commitPageChange(
        {
          ...activePage,
          shapes: [...activePage.shapes, finalShape],
          updatedAt: Date.now(),
        },
        true,
        drag.snapshotBefore
      );
      setSelection({ kind: 'shape', id: finalShape.id });
      setTool('select');
      return;
    }

    if ((drag.mode === 'move' || drag.mode === 'resize') && drag.snapshotBefore) {
      setHistoryMap((prev) => {
        const stack = prev[activePage.id] || [];
        return { ...prev, [activePage.id]: [...stack.slice(-29), drag.snapshotBefore!] };
      });
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activePage) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * activePage.width;
    const y = ((e.clientY - rect.top) / rect.height) * activePage.height;
    const hit = hitTestSelection(x, y);
    if (hit && hit.target.kind === 'text') {
      setSelection(hit.target);
      setEditingTextId(hit.target.id);
    }
  };

  // Selected item helpers
  const selectedShape =
    selection?.kind === 'shape'
      ? activePage?.shapes.find((s) => s.id === selection.id)
      : undefined;
  const selectedText =
    selection?.kind === 'text'
      ? activePage?.texts.find((t) => t.id === selection.id)
      : undefined;
  const editingTextItem = editingTextId
    ? activePage?.texts.find((t) => t.id === editingTextId)
    : undefined;

  const updateSelectedShape = (patch: Partial<CanvasShape>) => {
    if (!activePage || !selectedShape) return;
    commitPageChange(
      {
        ...activePage,
        shapes: activePage.shapes.map((s) => (s.id === selectedShape.id ? { ...s, ...patch } : s)),
        updatedAt: Date.now(),
      },
      true,
      activePage
    );
  };

  const updateSelectedText = (patch: Partial<CanvasText>, recordHistory = true) => {
    if (!activePage || !selectedText) return;
    commitPageChange(
      {
        ...activePage,
        texts: activePage.texts.map((t) => (t.id === selectedText.id ? { ...t, ...patch } : t)),
        updatedAt: Date.now(),
      },
      recordHistory,
      recordHistory ? activePage : undefined
    );
  };

  const duplicateSelected = () => {
    if (!activePage || !selection) return;
    if (selection.kind === 'shape' && selectedShape) {
      const copy: CanvasShape = {
        ...selectedShape,
        id: generateId('sh'),
        x: Math.min(activePage.width - 40, selectedShape.x + 24),
        y: Math.min(activePage.height - 40, selectedShape.y + 24),
      };
      commitPageChange(
        { ...activePage, shapes: [...activePage.shapes, copy], updatedAt: Date.now() },
        true,
        activePage
      );
      setSelection({ kind: 'shape', id: copy.id });
    } else if (selection.kind === 'text' && selectedText) {
      const copy: CanvasText = {
        ...selectedText,
        id: generateId('tx'),
        x: Math.min(activePage.width - 80, selectedText.x + 20),
        y: Math.min(activePage.height - 60, selectedText.y + 24),
      };
      commitPageChange(
        { ...activePage, texts: [...activePage.texts, copy], updatedAt: Date.now() },
        true,
        activePage
      );
      setSelection({ kind: 'text', id: copy.id });
    }
  };

  // Page management handlers
  const handleAddTemplatePage = (template: PageTemplate) => {
    const newPage: BookPage = {
      id: generateId('pg'),
      title: `صفحة ${book.pages.length + 1}`,
      template,
      paperColor: '#FFFFFF',
      width: DEFAULT_PAGE_WIDTH,
      height: DEFAULT_PAGE_HEIGHT,
      sourceType: 'blank',
      strokes: [],
      shapes: [],
      texts: [],
      updatedAt: Date.now(),
    };
    onUpdateBook({
      ...book,
      updatedAt: Date.now(),
      pages: [...book.pages, newPage],
    });
    setActivePageId(newPage.id);
    setAddPageMenuOpen(false);
    scrollToPage(newPage.id);
    showToast('تمت إضافة صفحة جديدة');
  };

  const handleUploadImagePages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setImportingStatus('جارٍ إضافة الصور...');
    try {
      const newPages: BookPage[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const dataUrl = await readFileAsDataUrl(file);
        const dims = await readImageDimensions(dataUrl);
        newPages.push({
          id: generateId('pg'),
          title: file.name.replace(/\.[^/.]+$/, ''),
          template: 'blank',
          paperColor: '#FFFFFF',
          width: dims.width,
          height: dims.height,
          backgroundImage: dataUrl,
          backgroundImageName: file.name,
          sourceType: 'image',
          strokes: [],
          shapes: [],
          texts: [],
          updatedAt: Date.now(),
        });
      }

      const nextBook: Book = {
        ...book,
        updatedAt: Date.now(),
        pages: [...book.pages, ...newPages],
      };
      onUpdateBook(nextBook);
      if (newPages[0]) setActivePageId(newPages[0].id);
      showToast(
        book.useFirstImageAsCover && !book.pages.some((p) => p.backgroundImage)
          ? 'تمت إضافة الصور وتعيين أول صورة كغلاف للكتاب'
          : `تمت إضافة ${newPages.length} صورة إلى الكتاب`
      );
    } catch {
      showToast('تعذّر قراءة إحدى الصور.');
    } finally {
      setImportingStatus(null);
      if (imageUploadRef.current) imageUploadRef.current.value = '';
    }
  };

  const handleUploadPdfPages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingStatus('جارٍ استيراد ملف PDF...');
    try {
      const rendered = await importPdfAsPages(file, (curr, total) => {
        setImportingStatus(`جارٍ تحويل صفحة ${curr} من ${total}...`);
      });
      const newPages: BookPage[] = rendered.map((r) => ({
        id: generateId('pg'),
        title: r.name,
        template: 'blank',
        paperColor: '#FFFFFF',
        width: r.width,
        height: r.height,
        backgroundImage: r.dataUrl,
        backgroundImageName: r.name,
        sourceType: 'pdf',
        strokes: [],
        shapes: [],
        texts: [],
        updatedAt: Date.now(),
      }));
      onUpdateBook({
        ...book,
        updatedAt: Date.now(),
        pages: [...book.pages, ...newPages],
      });
      if (newPages[0]) setActivePageId(newPages[0].id);
      showToast(`تم استيراد ${newPages.length} صفحة من ملف PDF`);
    } catch {
      showToast('تعذّر قراءة ملف PDF. تأكد من أن الملف غير محمي بكلمة مرور.');
    } finally {
      setImportingStatus(null);
      if (pdfUploadRef.current) pdfUploadRef.current.value = '';
    }
  };

  const handleMovePage = (pageId: string, direction: -1 | 1) => {
    const idx = book.pages.findIndex((p) => p.id === pageId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= book.pages.length) return;
    const next = [...book.pages];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    onUpdateBook({ ...book, pages: next, updatedAt: Date.now() });
  };

  const handleDuplicatePage = (page: BookPage) => {
    const copy: BookPage = {
      ...page,
      id: generateId('pg'),
      title: `${page.title || 'صفحة'} (نسخة)`,
      strokes: page.strokes.map((s) => ({ ...s, id: generateId('st') })),
      shapes: page.shapes.map((s) => ({ ...s, id: generateId('sh') })),
      texts: page.texts.map((t) => ({ ...t, id: generateId('tx') })),
      updatedAt: Date.now(),
    };
    const idx = book.pages.findIndex((p) => p.id === page.id);
    const next = [...book.pages];
    next.splice(idx + 1, 0, copy);
    onUpdateBook({ ...book, pages: next, updatedAt: Date.now() });
    setActivePageId(copy.id);
    showToast('تم نسخ الصفحة');
  };

  const handleDeletePage = (pageId: string) => {
    if (book.pages.length <= 1) {
      showToast('يجب أن يحتوي الكتاب على صفحة واحدة على الأقل.');
      setDeletePageConfirm(null);
      return;
    }
    const idx = book.pages.findIndex((p) => p.id === pageId);
    const nextPages = book.pages.filter((p) => p.id !== pageId);
    onUpdateBook({ ...book, pages: nextPages, updatedAt: Date.now() });
    if (activePageId === pageId) {
      setActivePageId(nextPages[Math.max(0, idx - 1)].id);
    }
    setDeletePageConfirm(null);
    showToast('تم حذف الصفحة');
  };

  const handleSetPageAsCover = (page: BookPage) => {
    if (!page.backgroundImage) return;
    onUpdateBook({
      ...book,
      coverImage: page.backgroundImage,
      useFirstImageAsCover: false,
      updatedAt: Date.now(),
    });
    showToast('تم تعيين هذه الصورة كغلاف للكتاب');
  };

  // Attachments drawer handlers
  const handleAddAttachmentFiles = async (files: FileList) => {
    const newAtts: BookAttachment[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const dataUrl = await readFileAsDataUrl(file);
      newAtts.push({
        id: generateId('att'),
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl,
        addedAt: Date.now(),
      });
    }
    onUpdateBook({
      ...book,
      attachments: [...newAtts, ...book.attachments],
      updatedAt: Date.now(),
    });
    showToast(`تم إرفاق ${newAtts.length} ملف داخل الكتاب`);
  };

  const handleDeleteAttachment = (id: string) => {
    onUpdateBook({
      ...book,
      attachments: book.attachments.filter((a) => a.id !== id),
      updatedAt: Date.now(),
    });
  };

  const handleUseAttachmentImageAsPage = async (att: BookAttachment) => {
    const dims = await readImageDimensions(att.dataUrl);
    const newPage: BookPage = {
      id: generateId('pg'),
      title: att.name.replace(/\.[^/.]+$/, ''),
      template: 'blank',
      paperColor: '#FFFFFF',
      width: dims.width,
      height: dims.height,
      backgroundImage: att.dataUrl,
      backgroundImageName: att.name,
      sourceType: 'image',
      strokes: [],
      shapes: [],
      texts: [],
      updatedAt: Date.now(),
    };
    onUpdateBook({
      ...book,
      pages: [...book.pages, newPage],
      updatedAt: Date.now(),
    });
    setActivePageId(newPage.id);
    setAttachmentsOpen(false);
    showToast('تمت إضافة الصورة كصفحة جديدة في الكتاب');
  };

  const canUndo = activePage ? (historyMap[activePage.id]?.length || 0) > 0 : false;
  const canRedo = activePage ? (futureMap[activePage.id]?.length || 0) > 0 : false;
  const activeShapeDef = SHAPES_CATALOG.find((s) => s.type === selectedShapeType);

  const cursorClass =
    tool === 'hand' || spacePressed
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : tool === 'select'
        ? 'cursor-default'
        : tool === 'text'
          ? 'cursor-text'
          : tool === 'eraser'
            ? 'cursor-cell'
            : 'cursor-crosshair';

  const currentFirstImagePageId = book.pages.find((p) => Boolean(p.backgroundImage))?.id;
  const quickShapes: ShapeType[] = [
    'triangle',
    'right_triangle',
    'square',
    'rectangle',
    'circle',
    'diamond',
    'hexagon',
    'arrow',
    'cube3d',
    'cylinder3d',
    'axes',
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F5F6F8] text-[#171C26] dark:bg-[#0F131A] dark:text-[#E8ECF3]">
      {/* Hidden File Inputs */}
      <input
        ref={imageUploadRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleUploadImagePages}
        className="hidden"
      />
      <input
        ref={pdfUploadRef}
        type="file"
        accept="application/pdf"
        onChange={handleUploadPdfPages}
        className="hidden"
      />

      {/* Studio Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E2E5EA] bg-white px-4 dark:border-[#263042] dark:bg-[#161C27]">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-[#E8ECF3] whitespace-nowrap shrink-0"
          >
            <ArrowRight className="h-4 w-4" />
            <span className="font-display text-lg font-bold text-[#171C26] dark:text-[#E8ECF3]">كتبي</span>
          </button>

          <span className="h-5 w-px bg-[#E2E5EA] dark:bg-[#263042]" aria-hidden="true" />

          {isStandaloneFile ? (
            <div className="flex min-w-0 items-center gap-2 px-1">
              <FileText className="h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
              <span className="truncate font-semibold text-sm text-[#171C26] dark:text-[#E8ECF3]">{book.title}</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onEditBookMeta}
              className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-right transition-colors hover:bg-[#F5F6F8] dark:hover:bg-[#1F2736]"
              title="تعديل عنوان الكتاب أو الغلاف أو اللون"
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/20"
                style={{ backgroundColor: book.color }}
              />
              <span className="truncate font-semibold text-sm text-[#171C26] dark:text-[#E8ECF3]">{book.title}</span>
            </button>
          )}

          <span className="hidden text-xs text-[#5B6472] dark:text-[#98A4B8] tabular-nums md:inline whitespace-nowrap shrink-0">
            · صفحة {activePageIndex + 1} من {book.pages.length}
          </span>
        </div>

        {/* Center Undo/Redo & Zoom */}
        <div className="hidden items-center gap-1 lg:flex">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            className="rounded-lg p-2 text-[#171C26] transition-colors hover:bg-[#F5F6F8] disabled:opacity-35 dark:text-[#E8ECF3] dark:hover:bg-[#1F2736]"
            title="تراجع (Ctrl+Z)"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            className="rounded-lg p-2 text-[#171C26] transition-colors hover:bg-[#F5F6F8] disabled:opacity-35 dark:text-[#E8ECF3] dark:hover:bg-[#1F2736]"
            title="إعادة (Ctrl+Y)"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <span className="mx-1.5 h-5 w-px bg-[#E2E5EA] dark:bg-[#263042]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
            className="rounded-lg p-2 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-[#E8ECF3]"
            title="تصغير"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(0.88)}
            className="min-w-[52px] rounded-lg px-2 py-1 text-center text-xs font-medium text-[#171C26] tabular-nums hover:bg-[#F5F6F8] dark:text-[#E8ECF3] dark:hover:bg-[#1F2736]"
            title="إعادة ضبط التكبير"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
            className="rounded-lg p-2 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-[#E8ECF3]"
            title="تكبير"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>

        {/* Left Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {isStandaloneFile && onConvertToBook ? (
            <button
              type="button"
              onClick={onConvertToBook}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-white px-3 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042] whitespace-nowrap shrink-0"
            >
              <BookPlus className="h-3.5 w-3.5 text-[#1E40AF] dark:text-[#60A5FA]" />
              <span className="hidden sm:inline">تحويل إلى كتاب</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAttachmentsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-white px-3 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042] whitespace-nowrap shrink-0"
            >
              <Paperclip className="h-3.5 w-3.5 text-[#5B6472] dark:text-[#98A4B8]" />
              <span>الملفات</span>
              {book.attachments.length > 0 && (
                <span className="text-[#5B6472] dark:text-[#98A4B8] tabular-nums">({book.attachments.length})</span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center justify-center rounded-lg border border-[#E2E5EA] bg-white p-1.5 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#98A4B8] dark:hover:bg-[#253042] dark:hover:text-[#E8ECF3] shrink-0"
            title="الإعدادات (المظهر وعرض الصفحات)"
            aria-label="الإعدادات"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onExportPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>تصدير PDF</span>
          </button>
        </div>
      </header>

      {/* Primary Organized Drawing Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E2E5EA] bg-white px-4 py-2 dark:border-[#263042] dark:bg-[#161C27]">
        {/* Main Tools */}
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="rounded-lg p-2 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-[#E8ECF3]"
            title={sidebarOpen ? 'إخفاء قائمة الصفحات' : 'إظهار قائمة الصفحات'}
          >
            {sidebarOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
          </button>

          <span className="mx-1 h-5 w-px bg-[#E2E5EA] dark:bg-[#263042]" aria-hidden="true" />

          {[
            { id: 'hand' as ToolType, label: 'تصفّح', icon: Hand, title: 'اسحب بإصبعك أو بالماوس لتحريك الكتاب' },
            { id: 'select' as ToolType, label: 'تحديد', icon: MousePointer2, title: 'تحديد وتحريك النصوص والأشكال' },
            { id: 'text' as ToolType, label: 'نص', icon: Type, title: 'كتابة نص' },
            { id: 'pen' as ToolType, label: 'قلم', icon: PenTool, title: 'الرسم بالقلم' },
            { id: 'highlighter' as ToolType, label: 'تظليل', icon: Highlighter, title: 'تظليل النصوص' },
            { id: 'eraser' as ToolType, label: 'ممحاة', icon: Eraser, title: 'مسح الخطوط' },
          ].map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                onClick={() => {
                  setTool(item.id);
                  if (item.id !== 'select') setSelection(null);
                  setShapeMenuOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1E40AF] text-white shadow-sm dark:bg-[#3B82F6]'
                    : 'text-[#171C26] hover:bg-[#F5F6F8] dark:text-[#C5CFDF] dark:hover:bg-[#1F2736]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {/* Shapes Picker Button */}
          <div ref={shapeMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setTool('shape');
                setSelection(null);
                setShapeMenuOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tool === 'shape'
                  ? 'bg-[#1E40AF] text-white shadow-sm dark:bg-[#3B82F6]'
                  : 'text-[#171C26] hover:bg-[#F5F6F8] dark:text-[#C5CFDF] dark:hover:bg-[#1F2736]'
              }`}
            >
              <Shapes className="h-4 w-4" />
              <span>أشكال هندسية</span>
              {tool === 'shape' && activeShapeDef && (
                <span className="hidden text-[11px] opacity-85 sm:inline">
                  ({activeShapeDef.label})
                </span>
              )}
              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </button>

            {shapeMenuOpen && (
              <div className="fixed right-3 left-3 top-[116px] z-40 flex justify-start sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:block">
                <ShapePickerMenu
                  selectedShape={selectedShapeType}
                  onSelectShape={(shapeType) => {
                    setSelectedShapeType(shapeType);
                    setTool('shape');
                  }}
                  onClose={() => setShapeMenuOpen(false)}
                />
              </div>
            )}
          </div>
        </div>

        {/* Page Style & Quick Upload Actions */}
        <div className="flex items-center gap-1.5">
          {/* Quick Page Settings */}
          <div ref={pageSettingsRef} className="relative">
            <button
              type="button"
              onClick={() => setPageSettingsOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042] whitespace-nowrap shrink-0"
              title="نوع الورقة ولونها"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#5B6472] dark:text-[#98A4B8]" />
              <span className="hidden sm:inline">تخطيط الورقة</span>
            </button>

            {pageSettingsOpen && activePage && (
              <div className="absolute left-0 top-10 z-40 w-64 rounded-xl border border-[#E2E5EA] bg-white p-3.5 shadow-xl space-y-3 dark:border-[#263042] dark:bg-[#161C27]">
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-[#5B6472] dark:text-[#98A4B8]">نمط الصفحة</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PAGE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          commitPageChange(
                            { ...activePage, template: tpl.id, updatedAt: Date.now() },
                            true,
                            activePage
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          activePage.template === tpl.id
                            ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#1E40AF]/25 dark:text-[#93C5FD]'
                            : 'border-[#E2E5EA] text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#263042] dark:text-[#C5CFDF] dark:hover:bg-[#1F2736]'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-[#5B6472] dark:text-[#98A4B8]">لون الورقة</div>
                  <div className="flex flex-wrap gap-2">
                    {PAPER_COLORS.map((pc) => (
                      <button
                        key={pc.hex}
                        type="button"
                        onClick={() =>
                          commitPageChange(
                            { ...activePage, paperColor: pc.hex, updatedAt: Date.now() },
                            true,
                            activePage
                          )
                        }
                        title={pc.name}
                        className={`h-7 w-7 rounded-full border transition-transform hover:scale-110 ${
                          activePage.paperColor === pc.hex
                            ? 'ring-2 ring-[#1E40AF] ring-offset-1 border-[#1E40AF] dark:ring-[#60A5FA] dark:ring-offset-[#161C27]'
                            : 'border-[#CBD5E1] dark:border-[#3B4A66]'
                        }`}
                        style={{ backgroundColor: pc.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => imageUploadRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042] whitespace-nowrap shrink-0"
            title="إضافة صور كصفحات"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
            <span className="hidden md:inline">إضافة صورة</span>
          </button>
          <button
            type="button"
            onClick={() => pdfUploadRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042] whitespace-nowrap shrink-0"
            title="استيراد ملف PDF كصفحات للكتابة فوقها"
          >
            <FileText className="h-3.5 w-3.5 text-[#DC2626] dark:text-[#F87171]" />
            <span className="hidden md:inline">استيراد PDF</span>
          </button>
        </div>
      </div>

      {/* Contextual Properties Strip */}
      <div className="flex min-h-[44px] shrink-0 items-center gap-4 overflow-x-auto border-b border-[#E2E5EA] bg-[#FAFBFD] px-4 py-1.5 text-xs dark:border-[#263042] dark:bg-[#111620]">
        {tool === 'pen' && (
          <>
            <div className="flex items-center gap-1.5">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8] whitespace-nowrap">لون القلم:</span>
              {INK_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setPenColor(c)}
                  className={`h-5 w-5 shrink-0 rounded-full border transition-transform hover:scale-110 ${
                    penColor === c
                      ? 'ring-2 ring-[#1E40AF] ring-offset-1 border-transparent dark:ring-[#60A5FA] dark:ring-offset-[#111620]'
                      : 'border-black/15 dark:border-white/20'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                type="color"
                value={penColor}
                onChange={(e) => setPenColor(e.target.value)}
                className="h-6 w-6 cursor-pointer rounded border border-[#E2E5EA] bg-white p-0.5 dark:border-[#2D3A4F] dark:bg-[#1D2533]"
                title="لون مخصص"
              />
            </div>
            <span className="h-4 w-px bg-[#E2E5EA] dark:bg-[#263042]" />
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">السُمك:</span>
              <input
                type="range"
                min={1}
                max={20}
                step={0.5}
                value={penSize}
                onChange={(e) => setPenSize(Number(e.target.value))}
                className="w-24 accent-[#1E40AF] dark:accent-[#60A5FA]"
              />
              <span className="w-7 tabular-nums text-[#171C26] dark:text-[#E8ECF3]">{penSize}</span>
            </div>
          </>
        )}

        {tool === 'highlighter' && (
          <>
            <div className="flex items-center gap-1.5">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8] whitespace-nowrap">لون التظليل:</span>
              {HIGHLIGHTER_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setHighlighterColor(c)}
                  className={`h-5 w-5 shrink-0 rounded-full border transition-transform hover:scale-110 ${
                    highlighterColor === c
                      ? 'ring-2 ring-[#1E40AF] ring-offset-1 border-transparent dark:ring-[#60A5FA] dark:ring-offset-[#111620]'
                      : 'border-black/15 dark:border-white/20'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                type="color"
                value={highlighterColor}
                onChange={(e) => setHighlighterColor(e.target.value)}
                className="h-6 w-6 cursor-pointer rounded border border-[#E2E5EA] bg-white p-0.5 dark:border-[#2D3A4F] dark:bg-[#1D2533]"
                title="لون مخصص"
              />
            </div>
            <span className="h-4 w-px bg-[#E2E5EA] dark:bg-[#263042]" />
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">العرض:</span>
              {[16, 24, 34, 46].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setHighlighterSize(sz)}
                  className={`rounded-md px-2 py-0.5 font-medium tabular-nums transition-colors ${
                    highlighterSize === sz
                      ? 'bg-[#1E40AF] text-white dark:bg-[#3B82F6]'
                      : 'bg-white border border-[#E2E5EA] text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042]'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </>
        )}

        {tool === 'eraser' && (
          <div className="flex items-center gap-3 whitespace-nowrap">
            <span className="text-[#5B6472] dark:text-[#98A4B8]">
              اسحب الممحاة فوق خطوط القلم أو التظليل لمسحها.
            </span>
            <button
              type="button"
              onClick={() => setClearDrawingsConfirm(true)}
              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-[#DC2626] transition-colors hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-950/70"
            >
              مسح جميع الرسوم الحرة في هذه الصفحة
            </button>
          </div>
        )}

        {tool === 'text' && (
          <>
            <div className="flex items-center gap-1.5">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8] whitespace-nowrap">اللون:</span>
              {INK_COLORS.slice(0, 9).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setTextColor(c);
                    if (selectedText) updateSelectedText({ color: c });
                  }}
                  className={`h-5 w-5 shrink-0 rounded-full border ${
                    (selectedText?.color || textColor) === c
                      ? 'ring-2 ring-[#1E40AF] ring-offset-1 border-transparent dark:ring-[#60A5FA] dark:ring-offset-[#111620]'
                      : 'border-black/15 dark:border-white/20'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                type="color"
                value={selectedText?.color || textColor}
                onChange={(e) => {
                  setTextColor(e.target.value);
                  if (selectedText) updateSelectedText({ color: e.target.value });
                }}
                className="h-6 w-6 cursor-pointer rounded border border-[#E2E5EA] bg-white p-0.5 dark:border-[#2D3A4F] dark:bg-[#1D2533]"
              />
            </div>
            <span className="h-4 w-px bg-[#E2E5EA] dark:bg-[#263042]" />
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">الحجم:</span>
              <input
                type="number"
                min={12}
                max={64}
                value={selectedText?.fontSize || textSize}
                onChange={(e) => {
                  const val = Math.max(12, Math.min(64, Number(e.target.value) || 18));
                  setTextSize(val);
                  if (selectedText) updateSelectedText({ fontSize: val });
                }}
                className="w-14 rounded-md border border-[#E2E5EA] bg-white px-2 py-0.5 text-center tabular-nums text-[#171C26] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !(selectedText?.bold ?? textBold);
                setTextBold(next);
                if (selectedText) updateSelectedText({ bold: next });
              }}
              className={`rounded-md p-1.5 transition-colors ${
                (selectedText?.bold ?? textBold)
                  ? 'bg-[#1E40AF] text-white dark:bg-[#3B82F6]'
                  : 'border border-[#E2E5EA] bg-white text-[#171C26] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3]'
              }`}
              title="خط عريض"
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <div className="flex items-center gap-0.5 rounded-md border border-[#E2E5EA] bg-white p-0.5 dark:border-[#2D3A4F] dark:bg-[#1D2533]">
              {[
                { id: 'right' as TextAlign, icon: AlignRight },
                { id: 'center' as TextAlign, icon: AlignCenter },
                { id: 'left' as TextAlign, icon: AlignLeft },
              ].map((al) => {
                const Icon = al.icon;
                const active = (selectedText?.align || textAlign) === al.id;
                return (
                  <button
                    key={al.id}
                    type="button"
                    onClick={() => {
                      setTextAlign(al.id);
                      if (selectedText) updateSelectedText({ align: al.id });
                    }}
                    className={`rounded p-1 ${
                      active
                        ? 'bg-[#1E40AF] text-white dark:bg-[#3B82F6]'
                        : 'text-[#5B6472] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:text-[#E8ECF3]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">خلفية النص:</span>
              {['transparent', '#FFFFFF', '#FEF9C3', '#DBEAFE'].map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => {
                    setTextBgColor(bg);
                    if (selectedText) updateSelectedText({ bgColor: bg });
                  }}
                  className={`h-5 w-5 rounded border ${
                    (selectedText?.bgColor || textBgColor) === bg
                      ? 'ring-2 ring-[#1E40AF] ring-offset-1 border-transparent dark:ring-[#60A5FA] dark:ring-offset-[#111620]'
                      : 'border-[#CBD5E1] dark:border-[#3B4A66]'
                  }`}
                  style={{
                    backgroundColor: bg === 'transparent' ? '#fff' : bg,
                    backgroundImage:
                      bg === 'transparent'
                        ? 'linear-gradient(45deg, transparent 45%, #dc2626 48%, #dc2626 52%, transparent 55%)'
                        : undefined,
                  }}
                  title={bg === 'transparent' ? 'شفافة' : 'لون خلفية'}
                />
              ))}
            </div>
          </>
        )}

        {tool === 'hand' && (
          <div className="flex w-full items-center justify-between gap-3 whitespace-nowrap">
            <span className="text-[#5B6472] dark:text-[#98A4B8]">
              اسحب بإصبعك أو بالماوس لتحريك الصفحة، أو استخدم إصبعين للتكبير والتصغير.
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
                className="rounded-md border border-[#E2E5EA] bg-white px-2 py-1 text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042]"
                title="تصغير"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center font-medium tabular-nums text-[#171C26] dark:text-[#E8ECF3]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
                className="rounded-md border border-[#E2E5EA] bg-white px-2 py-1 text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042]"
                title="تكبير"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {(tool === 'shape' || selectedShape) && (
          <>
            {tool === 'shape' && (
              <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
                <label className="sr-only" htmlFor="shape-dropdown-select">
                  اختر شكلًا هندسيًا من القائمة
                </label>
                <select
                  id="shape-dropdown-select"
                  value={selectedShapeType}
                  onChange={(e) => {
                    setSelectedShapeType(e.target.value as ShapeType);
                    setTool('shape');
                  }}
                  className="rounded-lg border border-[#1E40AF]/40 bg-white px-2.5 py-1 text-xs font-semibold text-[#171C26] focus:border-[#1E40AF] focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/15 dark:border-[#60A5FA]/50 dark:bg-[#1D2533] dark:text-[#E8ECF3]"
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

                <button
                  type="button"
                  onClick={() => setShapeMenuOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] bg-white px-2 py-1 text-[11px] font-medium text-[#1E40AF] hover:bg-[#F5F6F8] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#93C5FD] dark:hover:bg-[#253042]"
                  title="تصفح كل الأشكال بالصور"
                >
                  <Shapes className="h-3.5 w-3.5" />
                  كل الأشكال
                </button>

                <div className="hidden items-center gap-1 border-r border-[#E2E5EA] pr-2 dark:border-[#263042] xl:flex">
                  {quickShapes.map((qs) => {
                    const def = SHAPES_CATALOG.find((s) => s.type === qs);
                    const active = selectedShapeType === qs;
                    return (
                      <button
                        key={qs}
                        type="button"
                        onClick={() => setSelectedShapeType(qs)}
                        title={def?.label}
                        className={`flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                          active
                            ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#1E40AF]/25 dark:text-[#93C5FD]'
                            : 'border-transparent bg-white text-[#5B6472] hover:border-[#CBD5E1] hover:text-[#171C26] dark:bg-[#1D2533] dark:text-[#98A4B8] dark:hover:border-[#3B4A66] dark:hover:text-[#E8ECF3]'
                        }`}
                      >
                        <svg
                          viewBox="0 0 32 32"
                          className="h-4 w-4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          dangerouslySetInnerHTML={{ __html: getShapePreviewSVG(qs) }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">الإطار:</span>
              <input
                type="color"
                value={selectedShape?.strokeColor || shapeStrokeColor}
                onChange={(e) => {
                  setShapeStrokeColor(e.target.value);
                  if (selectedShape) updateSelectedShape({ strokeColor: e.target.value });
                }}
                className="h-6 w-6 cursor-pointer rounded border border-[#E2E5EA] bg-white p-0.5 dark:border-[#2D3A4F] dark:bg-[#1D2533]"
              />
            </div>

            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">التعبئة:</span>
              <button
                type="button"
                onClick={() => {
                  setShapeFillColor('transparent');
                  if (selectedShape) updateSelectedShape({ fillColor: 'transparent' });
                }}
                className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                  (selectedShape?.fillColor || shapeFillColor) === 'transparent'
                    ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#1E40AF]/25 dark:text-[#93C5FD]'
                    : 'border-[#E2E5EA] bg-white text-[#5B6472] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#98A4B8]'
                }`}
              >
                شفاف
              </button>
              <input
                type="color"
                value={
                  (selectedShape?.fillColor || shapeFillColor) === 'transparent'
                    ? '#DBEAFE'
                    : selectedShape?.fillColor || shapeFillColor
                }
                onChange={(e) => {
                  setShapeFillColor(e.target.value);
                  if (selectedShape) updateSelectedShape({ fillColor: e.target.value });
                }}
                className="h-6 w-6 cursor-pointer rounded border border-[#E2E5EA] bg-white p-0.5 dark:border-[#2D3A4F] dark:bg-[#1D2533]"
              />
            </div>

            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">السُمك:</span>
              <input
                type="range"
                min={1}
                max={12}
                step={0.5}
                value={selectedShape?.strokeWidth || shapeStrokeWidth}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setShapeStrokeWidth(v);
                  if (selectedShape) updateSelectedShape({ strokeWidth: v });
                }}
                className="w-20 accent-[#1E40AF] dark:accent-[#60A5FA]"
              />
            </div>

            <select
              value={selectedShape?.lineStyle || shapeLineStyle}
              onChange={(e) => {
                const v = e.target.value as LineStyle;
                setShapeLineStyle(v);
                if (selectedShape) updateSelectedShape({ lineStyle: v });
              }}
              className="rounded-md border border-[#E2E5EA] bg-white px-2 py-1 text-xs text-[#171C26] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3]"
            >
              <option value="solid">خط متصل</option>
              <option value="dashed">خط متقطع</option>
              <option value="dotted">خط منقّط</option>
            </select>

            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-medium text-[#5B6472] dark:text-[#98A4B8]">الشفافية:</span>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={selectedShape?.opacity ?? shapeOpacity}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setShapeOpacity(v);
                  if (selectedShape) updateSelectedShape({ opacity: v });
                }}
                className="w-16 accent-[#1E40AF] dark:accent-[#60A5FA]"
              />
            </div>
          </>
        )}

        {tool === 'select' && selection && (
          <div className="flex items-center gap-1.5 mr-auto whitespace-nowrap">
            {selectedShape && (
              <button
                type="button"
                onClick={() => updateSelectedShape({ flipX: !selectedShape.flipX })}
                className="inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] bg-white px-2 py-1 font-medium text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042]"
                title="قلب أفقي"
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                قلب
              </button>
            )}
            {selectedText && (
              <button
                type="button"
                onClick={() => setEditingTextId(selectedText.id)}
                className="inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] bg-white px-2 py-1 font-medium text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042]"
              >
                تحرير النص
              </button>
            )}
            <button
              type="button"
              onClick={duplicateSelected}
              className="inline-flex items-center gap-1 rounded-md border border-[#E2E5EA] bg-white px-2 py-1 font-medium text-[#171C26] hover:bg-[#F5F6F8] dark:border-[#2D3A4F] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#253042]"
            >
              <Copy className="h-3.5 w-3.5" />
              تكرار
            </button>
            <button
              type="button"
              onClick={deleteSelected}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 font-medium text-[#DC2626] hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-950/70"
            >
              <Trash2 className="h-3.5 w-3.5" />
              حذف
            </button>
          </div>
        )}

        {tool === 'select' && !selection && (
          <span className="text-[#5B6472] dark:text-[#98A4B8] whitespace-nowrap">
            انقر على أي نص أو شكل هندسي لتحريكه أو تغيير حجمه أو تعديل ألوانه. انقر مرتين على النص لتحريره.
          </span>
        )}
      </div>

      {/* Main Studio Body */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Right Pages Sidebar (in RTL) */}
        {sidebarOpen && (
          <aside className="flex w-60 shrink-0 flex-col border-l border-[#E2E5EA] bg-white dark:border-[#263042] dark:bg-[#161C27]">
            <div className="flex items-center justify-between border-b border-[#E2E5EA] px-3.5 py-2.5 dark:border-[#263042]">
              <span className="text-xs font-semibold text-[#171C26] dark:text-[#E8ECF3]">
                صفحات الكتاب ({book.pages.length})
              </span>
              <div ref={addPageMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAddPageMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#1E40AF]/10 px-2 py-1 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#1E40AF]/15 dark:bg-[#3B82F6]/20 dark:text-[#93C5FD] dark:hover:bg-[#3B82F6]/30 whitespace-nowrap"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  صفحة جديدة
                </button>

                {addPageMenuOpen && (
                  <div className="absolute left-0 top-9 z-40 w-44 rounded-xl border border-[#E2E5EA] bg-white p-1.5 shadow-xl dark:border-[#263042] dark:bg-[#161C27]">
                    {PAGE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleAddTemplatePage(tpl.id)}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-right text-xs font-medium text-[#171C26] hover:bg-[#F5F6F8] dark:text-[#E8ECF3] dark:hover:bg-[#1F2736]"
                      >
                        صفحة {tpl.label}
                      </button>
                    ))}
                    <div className="my-1 border-t border-[#E2E5EA] dark:border-[#263042]" />
                    <button
                      type="button"
                      onClick={() => {
                        setAddPageMenuOpen(false);
                        imageUploadRef.current?.click();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-right text-xs font-medium text-[#0F766E] hover:bg-[#F5F6F8] dark:text-[#2DD4BF] dark:hover:bg-[#1F2736]"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      إضافة صورة
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddPageMenuOpen(false);
                        pdfUploadRef.current?.click();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-right text-xs font-medium text-[#DC2626] hover:bg-[#F5F6F8] dark:text-[#F87171] dark:hover:bg-[#1F2736]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      استيراد PDF
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {book.pages.map((page, index) => {
                const isActive = page.id === activePage?.id;
                const isCover =
                  Boolean(page.backgroundImage) &&
                  ((book.useFirstImageAsCover && page.id === currentFirstImagePageId) ||
                    (!book.useFirstImageAsCover && book.coverImage === page.backgroundImage));

                return (
                  <div
                    key={page.id}
                    className={`group rounded-xl border p-2 transition-all ${
                      isActive
                        ? 'border-[#1E40AF] bg-[#1E40AF]/5 ring-1 ring-[#1E40AF]/20 dark:border-[#60A5FA] dark:bg-[#1E40AF]/20 dark:ring-[#60A5FA]/30'
                        : 'border-[#E2E5EA] bg-[#F5F6F8]/40 hover:border-[#CBD5E1] dark:border-[#263042] dark:bg-[#1D2533]/60 dark:hover:border-[#3B4A66]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActivePageId(page.id);
                        setSelection(null);
                        setEditingTextId(null);
                        scrollToPage(page.id);
                      }}
                      className="block w-full text-right"
                    >
                      <PageThumbnail page={page} active={isActive} />
                      <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                        <span className="truncate text-[11px] font-medium text-[#171C26] dark:text-[#E8ECF3]">
                          {page.title || `صفحة ${index + 1}`}
                        </span>
                        <span className="shrink-0 text-[10px] text-[#5B6472] dark:text-[#98A4B8] tabular-nums">
                          {index + 1}
                        </span>
                      </div>
                    </button>

                    {/* Set as cover action for image/PDF pages */}
                    {page.backgroundImage && (
                      <button
                        type="button"
                        onClick={() => handleSetPageAsCover(page)}
                        className={`mt-1.5 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[10px] font-medium transition-colors ${
                          isCover
                            ? 'bg-[#1E40AF] text-white dark:bg-[#3B82F6]'
                            : 'bg-white border border-[#E2E5EA] text-[#5B6472] hover:border-[#1E40AF] hover:text-[#1E40AF] dark:border-[#2D3A4F] dark:bg-[#161C27] dark:text-[#98A4B8] dark:hover:border-[#60A5FA] dark:hover:text-[#93C5FD]'
                        }`}
                      >
                        <Star className={`h-3 w-3 ${isCover ? 'fill-current' : ''}`} />
                        {isCover ? 'غلاف الكتاب الحالي' : 'تعيين كغلاف'}
                      </button>
                    )}

                    {/* Page order/actions row */}
                    <div className="mt-1.5 flex items-center justify-between border-t border-[#E2E5EA]/70 pt-1.5 opacity-80 group-hover:opacity-100 dark:border-[#263042]">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMovePage(page.id, -1)}
                          disabled={index === 0}
                          className="rounded p-1 text-[#5B6472] hover:bg-white hover:text-[#171C26] disabled:opacity-30 dark:text-[#98A4B8] dark:hover:bg-[#161C27] dark:hover:text-[#E8ECF3]"
                          title="تحريك لأعلى"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMovePage(page.id, 1)}
                          disabled={index === book.pages.length - 1}
                          className="rounded p-1 text-[#5B6472] hover:bg-white hover:text-[#171C26] disabled:opacity-30 dark:text-[#98A4B8] dark:hover:bg-[#161C27] dark:hover:text-[#E8ECF3]"
                          title="تحريك لأسفل"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleDuplicatePage(page)}
                          className="rounded p-1 text-[#5B6472] hover:bg-white hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#161C27] dark:hover:text-[#E8ECF3]"
                          title="تكرار الصفحة"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletePageConfirm(page.id)}
                          className="rounded p-1 text-[#5B6472] hover:bg-red-50 hover:text-[#DC2626] dark:text-[#98A4B8] dark:hover:bg-red-950/50 dark:hover:text-red-400"
                          title="حذف الصفحة"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Central Interactive Canvas Viewport */}
        <main
          ref={viewportRef}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={handleViewportPointerUp}
          data-pan-backdrop="true"
          className={`relative flex-1 overflow-auto bg-[#E9EDF2] p-5 sm:p-10 touch-none dark:bg-[#0B0E14] ${
            tool === 'hand' || spacePressed ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
        >
          {activePage && (
            <div data-pan-backdrop="true" className="mx-auto flex flex-col items-center gap-7">
              {isContinuous ? (
                <>
                  {book.pages.map((page, idx) => {
                    const isActive = page.id === activePage.id;
                    return (
                      <div
                        key={page.id}
                        ref={(el) => {
                          if (el) pageElRefs.current.set(page.id, el);
                          else pageElRefs.current.delete(page.id);
                        }}
                        data-pan-backdrop="true"
                        className="flex flex-col items-center gap-2 scroll-mt-6"
                      >
                        <div
                          data-pan-backdrop="true"
                          className="flex w-full items-center justify-between px-1 text-[11px] font-medium"
                          style={{ maxWidth: Math.round(page.width * zoom) }}
                        >
                          <span
                            className={`tabular-nums ${
                              isActive
                                ? 'text-[#1E40AF] dark:text-[#60A5FA]'
                                : 'text-[#5B6472] dark:text-[#98A4B8]'
                            }`}
                          >
                            صفحة {idx + 1} من {book.pages.length}
                            {page.title ? ` · ${page.title}` : ''}
                          </span>
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => {
                                setActivePageId(page.id);
                                setSelection(null);
                                setEditingTextId(null);
                              }}
                              className="text-[11px] text-[#5B6472] hover:text-[#1E40AF] dark:text-[#98A4B8] dark:hover:text-[#60A5FA]"
                            >
                              اضغط للتحرير
                            </button>
                          )}
                        </div>

                        <div
                          data-pan-backdrop={!isActive ? 'true' : undefined}
                          onClick={
                            !isActive
                              ? () => {
                                  if (panMovedRef.current) return;
                                  setActivePageId(page.id);
                                  setSelection(null);
                                  setEditingTextId(null);
                                }
                              : undefined
                          }
                          className={`relative shrink-0 paper-shadow bg-white transition-shadow ${
                            isActive
                              ? 'ring-2 ring-[#1E40AF]/60 dark:ring-[#60A5FA]/70'
                              : 'cursor-pointer ring-1 ring-black/5 hover:ring-[#1E40AF]/35 dark:ring-white/10 dark:hover:ring-[#60A5FA]/40'
                          }`}
                          style={{
                            width: Math.round(page.width * zoom),
                            height: Math.round(page.height * zoom),
                          }}
                        >
                          {isActive ? (
                            <>
                              <canvas
                                ref={canvasRef}
                                onPointerDown={handlePointerDown}
                                onPointerMove={handlePointerMove}
                                onPointerUp={handlePointerUp}
                                onPointerCancel={handlePointerUp}
                                onDoubleClick={handleCanvasDoubleClick}
                                className={`block h-full w-full touch-none ${cursorClass}`}
                              />

                              {editingTextItem && (
                                <textarea
                                  ref={textareaRef}
                                  value={editingTextItem.text}
                                  onChange={(e) => updateSelectedText({ text: e.target.value }, false)}
                                  onBlur={() => {
                                    if (!editingTextItem.text.trim()) {
                                      commitPageChange(
                                        {
                                          ...activePage,
                                          texts: activePage.texts.filter((t) => t.id !== editingTextItem.id),
                                          updatedAt: Date.now(),
                                        },
                                        false
                                      );
                                      setSelection(null);
                                    }
                                    setEditingTextId(null);
                                  }}
                                  placeholder="اكتب النص هنا..."
                                  dir="rtl"
                                  className="absolute z-20 resize-none rounded-md border-2 border-[#1E40AF] px-2.5 py-1.5 leading-[1.55] shadow-md focus:outline-none"
                                  style={{
                                    left: editingTextItem.x * zoom,
                                    top: editingTextItem.y * zoom,
                                    width: Math.max(120, editingTextItem.w * zoom),
                                    minHeight: Math.max(48, editingTextItem.fontSize * 2.2 * zoom),
                                    fontSize: Math.max(12, editingTextItem.fontSize * zoom),
                                    fontWeight: editingTextItem.bold ? 700 : 400,
                                    color: editingTextItem.color,
                                    textAlign: editingTextItem.align,
                                    backgroundColor:
                                      editingTextItem.bgColor && editingTextItem.bgColor !== 'transparent'
                                        ? editingTextItem.bgColor
                                        : 'rgba(255,255,255,0.92)',
                                    fontFamily: '"IBM Plex Sans Arabic", system-ui, sans-serif',
                                  }}
                                />
                              )}
                            </>
                          ) : (
                            <StaticPageCanvas page={page} imageCache={imageCacheRef.current} />
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Continuous mode footer action bar */}
                  <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#E2E5EA] bg-white px-3 py-2 shadow-sm dark:border-[#263042] dark:bg-[#161C27]">
                    <button
                      type="button"
                      onClick={() => handleAddTemplatePage(activePage.template || 'lined')}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#1E40AF]/10 dark:text-[#93C5FD] dark:hover:bg-[#3B82F6]/20 whitespace-nowrap"
                    >
                      <FilePlus2 className="h-4 w-4" />
                      إضافة صفحة جديدة
                    </button>
                    <span className="mx-1 h-4 w-px bg-[#E2E5EA] dark:bg-[#263042] lg:hidden" aria-hidden="true" />
                    <div className="flex items-center gap-1 lg:hidden">
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
                        className="rounded-lg p-1.5 text-[#5B6472] hover:bg-[#F5F6F8] dark:text-[#98A4B8] dark:hover:bg-[#1F2736]"
                        title="تصغير"
                      >
                        <ZoomOut className="h-4 w-4" />
                      </button>
                      <span className="min-w-[40px] text-center text-xs font-medium tabular-nums text-[#171C26] dark:text-[#E8ECF3]">
                        {Math.round(zoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
                        className="rounded-lg p-1.5 text-[#5B6472] hover:bg-[#F5F6F8] dark:text-[#98A4B8] dark:hover:bg-[#1F2736]"
                        title="تكبير"
                      >
                        <ZoomIn className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div
                    className="relative shrink-0 paper-shadow bg-white"
                    style={{
                      width: Math.round(activePage.width * zoom),
                      height: Math.round(activePage.height * zoom),
                    }}
                  >
                    <canvas
                      ref={canvasRef}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      onDoubleClick={handleCanvasDoubleClick}
                      className={`block h-full w-full touch-none ${cursorClass}`}
                    />

                    {/* Inline RTL Text Editor Overlay */}
                    {editingTextItem && (
                      <textarea
                        ref={textareaRef}
                        value={editingTextItem.text}
                        onChange={(e) => updateSelectedText({ text: e.target.value }, false)}
                        onBlur={() => {
                          if (!editingTextItem.text.trim()) {
                            commitPageChange(
                              {
                                ...activePage,
                                texts: activePage.texts.filter((t) => t.id !== editingTextItem.id),
                                updatedAt: Date.now(),
                              },
                              false
                            );
                            setSelection(null);
                          }
                          setEditingTextId(null);
                        }}
                        placeholder="اكتب النص هنا..."
                        dir="rtl"
                        className="absolute z-20 resize-none rounded-md border-2 border-[#1E40AF] px-2.5 py-1.5 leading-[1.55] shadow-md focus:outline-none"
                        style={{
                          left: editingTextItem.x * zoom,
                          top: editingTextItem.y * zoom,
                          width: Math.max(120, editingTextItem.w * zoom),
                          minHeight: Math.max(48, editingTextItem.fontSize * 2.2 * zoom),
                          fontSize: Math.max(12, editingTextItem.fontSize * zoom),
                          fontWeight: editingTextItem.bold ? 700 : 400,
                          color: editingTextItem.color,
                          textAlign: editingTextItem.align,
                          backgroundColor:
                            editingTextItem.bgColor && editingTextItem.bgColor !== 'transparent'
                              ? editingTextItem.bgColor
                              : 'rgba(255,255,255,0.92)',
                          fontFamily: '"IBM Plex Sans Arabic", system-ui, sans-serif',
                        }}
                      />
                    )}
                  </div>

                  {/* Clean Page Navigation & Mobile Zoom Strip Below Page */}
                  <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#E2E5EA] bg-white px-3 py-2 shadow-sm dark:border-[#263042] dark:bg-[#161C27]">
                    <button
                      type="button"
                      disabled={activePageIndex <= 0}
                      onClick={() => {
                        const prev = book.pages[activePageIndex - 1];
                        if (prev) {
                          setActivePageId(prev.id);
                          setSelection(null);
                          viewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] disabled:opacity-35 dark:text-[#E8ECF3] dark:hover:bg-[#1F2736] whitespace-nowrap"
                    >
                      <ChevronRight className="h-4 w-4" />
                      السابقة
                    </button>
                    <span className="px-2 text-xs font-medium text-[#5B6472] dark:text-[#98A4B8] tabular-nums whitespace-nowrap">
                      صفحة {activePageIndex + 1} من {book.pages.length}
                    </span>
                    <button
                      type="button"
                      disabled={activePageIndex >= book.pages.length - 1}
                      onClick={() => {
                        const next = book.pages[activePageIndex + 1];
                        if (next) {
                          setActivePageId(next.id);
                          setSelection(null);
                          viewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] disabled:opacity-35 dark:text-[#E8ECF3] dark:hover:bg-[#1F2736] whitespace-nowrap"
                    >
                      التالية
                      <ChevronLeft className="h-4 w-4" />
                    </button>

                    <span className="mx-1 h-4 w-px bg-[#E2E5EA] dark:bg-[#263042] lg:hidden" aria-hidden="true" />
                    <div className="flex items-center gap-1 lg:hidden">
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
                        className="rounded-lg p-1.5 text-[#5B6472] hover:bg-[#F5F6F8] dark:text-[#98A4B8] dark:hover:bg-[#1F2736]"
                        title="تصغير"
                      >
                        <ZoomOut className="h-4 w-4" />
                      </button>
                      <span className="min-w-[40px] text-center text-xs font-medium tabular-nums text-[#171C26] dark:text-[#E8ECF3]">
                        {Math.round(zoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
                        className="rounded-lg p-1.5 text-[#5B6472] hover:bg-[#F5F6F8] dark:text-[#98A4B8] dark:hover:bg-[#1F2736]"
                        title="تكبير"
                      >
                        <ZoomIn className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Importing Status Overlay */}
          {importingStatus && (
            <div className="fixed bottom-6 left-6 z-40 flex items-center gap-2.5 rounded-xl border border-[#E2E5EA] bg-white px-4 py-3 text-sm font-medium text-[#171C26] shadow-xl dark:border-[#263042] dark:bg-[#161C27] dark:text-[#E8ECF3]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1E40AF] dark:text-[#60A5FA]" />
              <span>{importingStatus}</span>
            </div>
          )}

          {/* Toast Feedback */}
          {toast && !importingStatus && (
            <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-xl bg-[#171C26] px-4 py-2.5 text-xs font-medium text-white shadow-xl dark:bg-[#E8ECF3] dark:text-[#0F131A]">
              {toast}
            </div>
          )}
        </main>
      </div>

      {/* Attachments Drawer */}
      <AttachmentsDrawer
        open={attachmentsOpen}
        attachments={book.attachments}
        onClose={() => setAttachmentsOpen(false)}
        onAddFiles={handleAddAttachmentFiles}
        onDeleteAttachment={handleDeleteAttachment}
        onUseImageAsPage={handleUseAttachmentImageAsPage}
      />

      {/* Delete Page Confirmation */}
      <ConfirmModal
        open={Boolean(deletePageConfirm)}
        title="حذف الصفحة"
        message="هل أنت متأكد من حذف هذه الصفحة وجميع الرسومات والنصوص الموجودة فيها؟"
        confirmLabel="حذف الصفحة"
        onConfirm={() => deletePageConfirm && handleDeletePage(deletePageConfirm)}
        onCancel={() => setDeletePageConfirm(null)}
      />

      {/* Clear Freehand Drawings Confirmation */}
      <ConfirmModal
        open={clearDrawingsConfirm}
        title="مسح الرسوم الحرة"
        message="سيتم مسح جميع خطوط القلم والتظليل في الصفحة الحالية مع الإبقاء على الصور والأشكال الهندسية والنصوص."
        confirmLabel="مسح الرسوم"
        onConfirm={() => {
          if (activePage) {
            commitPageChange(
              { ...activePage, strokes: [], updatedAt: Date.now() },
              true,
              activePage
            );
            showToast('تم مسح الرسوم الحرة');
          }
          setClearDrawingsConfirm(false);
        }}
        onCancel={() => setClearDrawingsConfirm(false)}
      />
    </div>
  );
}
