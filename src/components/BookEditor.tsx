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
  ClipboardPaste,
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
  Maximize2,
  Minimize2,
  MonitorUp,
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
  CanvasImage,
  CanvasShape,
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
import { loadCachedImage, prewarmImageCache } from '../lib/imageCache';
import {
  computeInsertedImageBox,
  extractImageFilesFromClipboardEvent,
  prepareImageFile,
  readImageFromClipboardApi,
} from '../lib/imagePaste';
import {
  fastImportPdfProgressive,
  readFileAsDataUrl,
  readImageDimensions,
} from '../lib/pdfService';
import { getShapePreviewSVG } from '../lib/shapeRenderer';
import { AttachmentsDrawer } from './AttachmentsDrawer';
import { ConfirmModal } from './ConfirmModal';
import { FastPageCanvas, type PageSelectionState } from './FastPageCanvas';
import { PageThumbnail } from './PageThumbnail';
import { ShapePickerMenu } from './ShapePickerMenu';

interface BookEditorProps {
  book: Book;
  settings: AppSettings;
  isStandaloneFile?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenWriteOutside?: () => void;
  onConvertToBook?: () => void;
  onUpdateBook: (updated: Book) => void;
  onBack: () => void;
  onEditBookMeta: () => void;
  onExportPdf: () => void;
  onOpenSettings: () => void;
}

export function BookEditor({
  book,
  settings,
  isStandaloneFile = false,
  isFullscreen = false,
  onToggleFullscreen,
  onOpenWriteOutside,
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
  const [eraserSize, setEraserSize] = useState(18);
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
  const [selection, setSelection] = useState<PageSelectionState | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.88);
  const [importingStatus, setImportingStatus] = useState<string | null>(null);
  const [deletePageConfirm, setDeletePageConfirm] = useState<string | null>(null);
  const [clearDrawingsConfirm, setClearDrawingsConfirm] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Per-page undo / redo stacks
  const [historyMap, setHistoryMap] = useState<Record<string, BookPage[]>>({});
  const [futureMap, setFutureMap] = useState<Record<string, BookPage[]>>({});

  const viewportRef = useRef<HTMLDivElement>(null);
  const pageElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const imageUploadRef = useRef<HTMLInputElement>(null);
  const floatingImageUploadRef = useRef<HTMLInputElement>(null);
  const pdfUploadRef = useRef<HTMLInputElement>(null);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const addPageMenuRef = useRef<HTMLDivElement>(null);
  const pageSettingsRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const bookRef = useRef(book);
  bookRef.current = book;
  const onUpdateBookRef = useRef(onUpdateBook);
  onUpdateBookRef.current = onUpdateBook;

  // Multi-touch pinch-to-zoom & drag-to-pan refs
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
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

  // Stable ref-backed callbacks so memoized FastPageCanvas instances never re-render needlessly
  const commitPageChange = useCallback(
    (nextPage: BookPage, recordHistory = true, previousSnapshot?: BookPage) => {
      if (recordHistory && previousSnapshot) {
        setHistoryMap((prev) => {
          const stack = prev[nextPage.id] || [];
          return { ...prev, [nextPage.id]: [...stack.slice(-29), previousSnapshot] };
        });
        setFutureMap((prev) => ({ ...prev, [nextPage.id]: [] }));
      }
      const currentBook = bookRef.current;
      const nextBook: Book = {
        ...currentBook,
        updatedAt: Date.now(),
        pages: currentBook.pages.map((p) => (p.id === nextPage.id ? nextPage : p)),
      };
      bookRef.current = nextBook;
      onUpdateBookRef.current(nextBook);
    },
    []
  );

  const handleRecordHistorySnapshot = useCallback((pageId: string, snapshot: BookPage) => {
    setHistoryMap((prev) => {
      const stack = prev[pageId] || [];
      return { ...prev, [pageId]: [...stack.slice(-29), snapshot] };
    });
    setFutureMap((prev) => ({ ...prev, [pageId]: [] }));
  }, []);

  const handleActivatePage = useCallback((pageId: string) => {
    setActivePageId(pageId);
    setShapeMenuOpen(false);
    setAddPageMenuOpen(false);
    setPageSettingsOpen(false);
  }, []);

  const handleSelectItem = useCallback((sel: PageSelectionState | null) => {
    setSelection(sel);
  }, []);

  const handleStartEditText = useCallback((pageId: string, textId: string | null) => {
    if (textId) setActivePageId(pageId);
    setEditingTextId(textId);
  }, []);

  const handleAfterShapeInserted = useCallback((pageId: string, shapeId: string) => {
    setActivePageId(pageId);
    setSelection({ pageId, kind: 'shape', id: shapeId });
    setTool('select');
  }, []);

  const registerPageRef = useCallback((pageId: string, el: HTMLDivElement | null) => {
    if (el) pageElRefs.current.set(pageId, el);
    else pageElRefs.current.delete(pageId);
  }, []);

  const isMultiTouchActive = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType !== 'touch') return false;
    touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    return touchPointsRef.current.size >= 2;
  }, []);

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
    if (!selection) return;
    const targetPage = bookRef.current.pages.find((p) => p.id === selection.pageId);
    if (!targetPage) return;
    const snapshot = targetPage;
    if (selection.kind === 'shape') {
      commitPageChange(
        {
          ...targetPage,
          shapes: targetPage.shapes.filter((s) => s.id !== selection.id),
          updatedAt: Date.now(),
        },
        true,
        snapshot
      );
    } else if (selection.kind === 'image') {
      commitPageChange(
        {
          ...targetPage,
          images: (targetPage.images || []).filter((im) => im.id !== selection.id),
          updatedAt: Date.now(),
        },
        true,
        snapshot
      );
    } else {
      commitPageChange(
        {
          ...targetPage,
          texts: targetPage.texts.filter((t) => t.id !== selection.id),
          updatedAt: Date.now(),
        },
        true,
        snapshot
      );
    }
    setSelection(null);
    setEditingTextId(null);
  }, [selection, commitPageChange]);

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

  // Insert floating resizable image directly onto the active page (for Ctrl+V paste or button)
  const insertFloatingImageBlob = useCallback(
    async (blob: Blob, name = 'صورة ملصقة') => {
      const targetPage =
        bookRef.current.pages.find((p) => p.id === activePageId) || bookRef.current.pages[0];
      if (!targetPage) return;

      try {
        const prepared = await prepareImageFile(blob, name, 1400);
        await loadCachedImage(prepared.dataUrl).catch(() => null);
        const box = computeInsertedImageBox(
          prepared.width,
          prepared.height,
          targetPage.width,
          targetPage.height,
          0.62,
          0.56
        );
        const newImg: CanvasImage = {
          id: generateId('img'),
          name: prepared.name,
          dataUrl: prepared.dataUrl,
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          opacity: 1,
        };
        commitPageChange(
          {
            ...targetPage,
            images: [...(targetPage.images || []), newImg],
            updatedAt: Date.now(),
          },
          true,
          targetPage
        );
        setTool('select');
        setSelection({ pageId: targetPage.id, kind: 'image', id: newImg.id });
        showToast('تم لصق الصورة — اسحب الزوايا للتكبير/التصغير أو اختر القلم للرسم عليها');
      } catch {
        showToast('تعذّر قراءة الصورة الملصقة');
      }
    },
    [activePageId, commitPageChange, showToast]
  );

  // Global Ctrl+V paste listener for inserting resizable images anywhere in the editor
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const files = extractImageFilesFromClipboardEvent(e);
      if (files.length > 0) {
        e.preventDefault();
        void insertFloatingImageBlob(files[0], files[0].name || 'صورة ملصقة');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [insertFloatingImageBlob]);

  const handlePasteFloatingImageClick = async () => {
    const blob = await readImageFromClipboardApi();
    if (blob) {
      await insertFloatingImageBlob(blob, 'صورة ملصقة');
    } else {
      // Fallback: prompt file picker so mobile/restricted browsers work effortlessly too
      floatingImageUploadRef.current?.click();
      showToast('يمكنك اختيار صورة الآن، أو استخدام Ctrl+V للصق المباشر');
    }
  };

  const startViewportPan = useCallback((pointerId: number, clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    panStateRef.current = {
      pointerId,
      startX: clientX,
      startY: clientY,
      startScrollLeft: vp.scrollLeft,
      startScrollTop: vp.scrollTop,
    };
    setIsPanning(true);
  }, []);

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const vp = viewportRef.current;
    if (!vp) return;

    // Track touch pointers for two-finger pinch-to-zoom & pan
    if (e.pointerType === 'touch') {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointsRef.current.size === 2) {
        panStateRef.current = null;
        setIsPanning(false);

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

    // Allow panning by dragging on empty backdrop outside any canvas, middle mouse button, hand tool, or Space
    const isBackdrop =
      e.target === e.currentTarget || (e.target as HTMLElement).dataset?.panBackdrop === 'true';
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

  // Selected item helpers (resolved from the page that actually owns the selection!)
  const selectionPage = selection
    ? book.pages.find((p) => p.id === selection.pageId)
    : activePage;
  const selectedShape =
    selection?.kind === 'shape'
      ? selectionPage?.shapes.find((s) => s.id === selection.id)
      : undefined;
  const selectedText =
    selection?.kind === 'text'
      ? selectionPage?.texts.find((t) => t.id === selection.id)
      : undefined;
  const selectedImage =
    selection?.kind === 'image'
      ? (selectionPage?.images || []).find((im) => im.id === selection.id)
      : undefined;

  const updateSelectedShape = (patch: Partial<CanvasShape>) => {
    if (!selectionPage || !selectedShape) return;
    commitPageChange(
      {
        ...selectionPage,
        shapes: selectionPage.shapes.map((s) => (s.id === selectedShape.id ? { ...s, ...patch } : s)),
        updatedAt: Date.now(),
      },
      true,
      selectionPage
    );
  };

  const updateSelectedImage = (patch: Partial<CanvasImage>, recordHistory = true) => {
    if (!selectionPage || !selectedImage) return;
    commitPageChange(
      {
        ...selectionPage,
        images: (selectionPage.images || []).map((im) =>
          im.id === selectedImage.id ? { ...im, ...patch } : im
        ),
        updatedAt: Date.now(),
      },
      recordHistory,
      recordHistory ? selectionPage : undefined
    );
  };

  const updateSelectedText = (patch: Partial<CanvasText>, recordHistory = true) => {
    if (!selectionPage || !selectedText) return;
    commitPageChange(
      {
        ...selectionPage,
        texts: selectionPage.texts.map((t) => (t.id === selectedText.id ? { ...t, ...patch } : t)),
        updatedAt: Date.now(),
      },
      recordHistory,
      recordHistory ? selectionPage : undefined
    );
  };

  const duplicateSelected = () => {
    if (!selectionPage || !selection) return;
    if (selection.kind === 'shape' && selectedShape) {
      const copy: CanvasShape = {
        ...selectedShape,
        id: generateId('sh'),
        x: Math.min(selectionPage.width - 40, selectedShape.x + 24),
        y: Math.min(selectionPage.height - 40, selectedShape.y + 24),
      };
      commitPageChange(
        { ...selectionPage, shapes: [...selectionPage.shapes, copy], updatedAt: Date.now() },
        true,
        selectionPage
      );
      setSelection({ pageId: selectionPage.id, kind: 'shape', id: copy.id });
    } else if (selection.kind === 'image' && selectedImage) {
      const copy: CanvasImage = {
        ...selectedImage,
        id: generateId('img'),
        x: Math.min(selectionPage.width - 60, selectedImage.x + 24),
        y: Math.min(selectionPage.height - 60, selectedImage.y + 24),
      };
      commitPageChange(
        {
          ...selectionPage,
          images: [...(selectionPage.images || []), copy],
          updatedAt: Date.now(),
        },
        true,
        selectionPage
      );
      setSelection({ pageId: selectionPage.id, kind: 'image', id: copy.id });
    } else if (selection.kind === 'text' && selectedText) {
      const copy: CanvasText = {
        ...selectedText,
        id: generateId('tx'),
        x: Math.min(selectionPage.width - 80, selectedText.x + 20),
        y: Math.min(selectionPage.height - 60, selectedText.y + 24),
        fromPdf: false,
        origRect: undefined,
      };
      commitPageChange(
        { ...selectionPage, texts: [...selectionPage.texts, copy], updatedAt: Date.now() },
        true,
        selectionPage
      );
      setSelection({ pageId: selectionPage.id, kind: 'text', id: copy.id });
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
    setImportingStatus('جارٍ فتح الصفحة الأولى بسرعة...');
    try {
      let totalImported = 0;
      await fastImportPdfProgressive(file, {
        onFirstPage: (first, totalPages) => {
          prewarmImageCache(first.dataUrl);
          totalImported = 1;
          const firstPage: BookPage = {
            id: generateId('pg'),
            title: first.name,
            template: 'blank',
            paperColor: '#FFFFFF',
            width: first.width,
            height: first.height,
            backgroundImage: first.dataUrl,
            backgroundImageName: first.name,
            sourceType: 'pdf',
            rawPdfId: first.rawPdfId,
            pdfPageIndex: first.pdfPageIndex,
            strokes: [],
            shapes: [],
            texts: [],
            updatedAt: Date.now(),
          };
          const currentBook = bookRef.current;
          const nextBook: Book = {
            ...currentBook,
            updatedAt: Date.now(),
            pages: [...currentBook.pages, firstPage],
          };
          bookRef.current = nextBook;
          onUpdateBookRef.current(nextBook);
          setActivePageId(firstPage.id);
          scrollToPage(firstPage.id);
          if (totalPages > 1) {
            setImportingStatus(`جارٍ تجهيز الصفحات (1 من ${totalPages})...`);
          }
        },
        onBatch: (batch, done, totalPages) => {
          const newPages: BookPage[] = batch.map((r) => {
            prewarmImageCache(r.dataUrl);
            return {
              id: generateId('pg'),
              title: r.name,
              template: 'blank',
              paperColor: '#FFFFFF',
              width: r.width,
              height: r.height,
              backgroundImage: r.dataUrl,
              backgroundImageName: r.name,
              sourceType: 'pdf',
              rawPdfId: r.rawPdfId,
              pdfPageIndex: r.pdfPageIndex,
              strokes: [],
              shapes: [],
              texts: [],
              updatedAt: Date.now(),
            };
          });
          totalImported = done;
          const currentBook = bookRef.current;
          const nextBook: Book = {
            ...currentBook,
            updatedAt: Date.now(),
            pages: [...currentBook.pages, ...newPages],
          };
          bookRef.current = nextBook;
          onUpdateBookRef.current(nextBook);
          setImportingStatus(`جارٍ تجهيز الصفحات (${done} من ${totalPages})...`);
        },
      });
      showToast(`تم استيراد ${totalImported} صفحة من ملف PDF بنجاح`);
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
      masks: page.masks?.map((m) => ({ ...m, id: generateId('mask') })),
      images: page.images?.map((im) => ({ ...im, id: generateId('img') })),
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
    <div className="flex h-screen flex-col overflow-hidden bg-[#F6F3EC] text-[#141A24] dark:bg-[#0B0E14] dark:text-[#F2EFE8]">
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
        ref={floatingImageUploadRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void insertFloatingImageBlob(file, file.name);
          e.target.value = '';
        }}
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
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#E4DDD0] bg-[#FFFEFC] px-4 dark:border-[#232A38] dark:bg-[#121620]">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-medium text-[#5D6574] transition-colors hover:bg-[#F3EFE6] hover:text-[#142544] dark:text-[#9FA8BA] dark:hover:bg-[#1B2230] dark:hover:text-[#F2EFE8] whitespace-nowrap shrink-0"
          >
            <ArrowRight className="h-4 w-4" />
            <img
              src="/src/assets/images/kutubi_book_logo_1797771083136.jpg"
              alt="شعار كتبي"
              className="h-7 w-7 rounded-md object-cover ring-1 ring-[#B08A4F]/45 dark:ring-[#D4B47C]/50"
            />
            <span className="font-display text-lg font-bold text-[#142544] dark:text-[#D4B47C]">كتبي</span>
          </button>

          <span className="h-5 w-px bg-[#E4DDD0] dark:bg-[#232A38]" aria-hidden="true" />

          {isStandaloneFile ? (
            <div className="flex min-w-0 items-center gap-2 px-1">
              <FileText className="h-4 w-4 shrink-0 text-[#B08A4F] dark:text-[#D4B47C]" />
              <span className="truncate font-semibold text-sm text-[#141A24] dark:text-[#F2EFE8]">{book.title}</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onEditBookMeta}
              className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-right transition-colors hover:bg-[#F3EFE6] dark:hover:bg-[#1B2230]"
              title="تعديل عنوان الكتاب أو الغلاف أو اللون"
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full ring-1 ring-[#B08A4F]/50 dark:ring-[#D4B47C]/50"
                style={{ backgroundColor: book.color }}
              />
              <span className="truncate font-semibold text-sm text-[#141A24] dark:text-[#F2EFE8]">{book.title}</span>
            </button>
          )}

          <span className="hidden text-xs text-[#6B7280] dark:text-[#9FA8BA] tabular-nums md:inline whitespace-nowrap shrink-0">
            · صفحة {activePageIndex + 1} من {book.pages.length}
          </span>
        </div>

        {/* Center Undo/Redo & Zoom */}
        <div className="hidden items-center gap-1 lg:flex">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            className="rounded-lg p-2 text-[#141A24] transition-colors hover:bg-[#F3EFE6] disabled:opacity-35 dark:text-[#F2EFE8] dark:hover:bg-[#1B2230]"
            title="تراجع (Ctrl+Z)"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            className="rounded-lg p-2 text-[#141A24] transition-colors hover:bg-[#F3EFE6] disabled:opacity-35 dark:text-[#F2EFE8] dark:hover:bg-[#1B2230]"
            title="إعادة (Ctrl+Y)"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <span className="mx-1.5 h-5 w-px bg-[#E4DDD0] dark:bg-[#232A38]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
            className="rounded-lg p-2 text-[#5D6574] transition-colors hover:bg-[#F3EFE6] hover:text-[#141A24] dark:text-[#9FA8BA] dark:hover:bg-[#1B2230] dark:hover:text-[#F2EFE8]"
            title="تصغير"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(0.88)}
            className="min-w-[52px] rounded-lg px-2 py-1 text-center text-xs font-medium text-[#141A24] tabular-nums hover:bg-[#F3EFE6] dark:text-[#F2EFE8] dark:hover:bg-[#1B2230]"
            title="إعادة ضبط التكبير"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
            className="rounded-lg p-2 text-[#5D6574] transition-colors hover:bg-[#F3EFE6] hover:text-[#141A24] dark:text-[#9FA8BA] dark:hover:bg-[#1B2230] dark:hover:text-[#F2EFE8]"
            title="تكبير"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>

        {/* Left Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isStandaloneFile && onConvertToBook ? (
            <button
              type="button"
              onClick={onConvertToBook}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] px-3 py-1.5 text-xs font-medium text-[#141A24] transition-colors hover:border-[#B08A4F] hover:bg-[#F8F5EE] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#F2EFE8] dark:hover:border-[#D4B47C]/60 whitespace-nowrap shrink-0"
            >
              <BookPlus className="h-3.5 w-3.5 text-[#B08A4F] dark:text-[#D4B47C]" />
              <span className="hidden sm:inline">تحويل إلى كتاب</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAttachmentsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] px-3 py-1.5 text-xs font-medium text-[#141A24] transition-colors hover:border-[#B08A4F] hover:bg-[#F8F5EE] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#F2EFE8] dark:hover:border-[#D4B47C]/60 whitespace-nowrap shrink-0"
            >
              <Paperclip className="h-3.5 w-3.5 text-[#B08A4F] dark:text-[#D4B47C]" />
              <span className="hidden md:inline">الملفات</span>
              {book.attachments.length > 0 && (
                <span className="text-[#5D6574] dark:text-[#9FA8BA] tabular-nums">({book.attachments.length})</span>
              )}
            </button>
          )}

          {onOpenWriteOutside && (
            <button
              type="button"
              onClick={onOpenWriteOutside}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#B08A4F]/55 bg-[#FBF7EE] px-3 py-1.5 text-xs font-semibold text-[#7A5B2A] transition-colors hover:bg-[#F4ECDA] dark:border-[#D4B47C]/45 dark:bg-[#D4B47C]/12 dark:text-[#E5C994] dark:hover:bg-[#D4B47C]/22 whitespace-nowrap shrink-0"
              title="الكتابة والرسم فوق أي تطبيق أو شاشة خارجية"
            >
              <MonitorUp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">اكتب فالخارج</span>
            </button>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="inline-flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] p-1.5 text-[#5D6574] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#9FA8BA] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] shrink-0"
              title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] p-1.5 text-[#5D6574] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#9FA8BA] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] shrink-0"
            title="الإعدادات (المظهر وعرض الصفحات)"
            aria-label="الإعدادات"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onExportPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#142544] px-3.5 py-1.5 text-xs font-medium text-[#FAF7F0] transition-colors hover:bg-[#1D3561] dark:bg-[#D4B47C] dark:text-[#0F131C] dark:hover:bg-[#E1C592] whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">تصدير PDF</span>
          </button>
        </div>
      </header>

      {/* Primary Organized Drawing Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E4DDD0] bg-[#FFFEFC] px-4 py-2 dark:border-[#232A38] dark:bg-[#121620]">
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
                    ? 'bg-[#142544] text-[#FAF7F0] shadow-sm dark:bg-[#D4B47C] dark:text-[#0F131C]'
                    : 'text-[#141A24] hover:bg-[#F3EFE6] dark:text-[#CFCAC0] dark:hover:bg-[#1B2230]'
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
                  ? 'bg-[#142544] text-[#FAF7F0] shadow-sm dark:bg-[#D4B47C] dark:text-[#0F131C]'
                  : 'text-[#141A24] hover:bg-[#F3EFE6] dark:text-[#CFCAC0] dark:hover:bg-[#1B2230]'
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
            onClick={handlePasteFloatingImageClick}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B08A4F]/45 bg-[#FBF7EE] px-2.5 py-1.5 text-xs font-medium text-[#7A5B2A] transition-colors hover:bg-[#F3EAD5] dark:border-[#D4B47C]/40 dark:bg-[#D4B47C]/12 dark:text-[#E5C994] dark:hover:bg-[#D4B47C]/22 whitespace-nowrap shrink-0"
            title="لصق صورة فوق الصفحة للتحريك والتكبير والتصغير والرسم عليها (Ctrl+V)"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">لصق صورة</span>
          </button>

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
      <div className="flex min-h-[44px] shrink-0 items-center gap-4 overflow-x-auto border-b border-[#E4DDD0] bg-[#FAF8F3] px-4 py-1.5 text-xs dark:border-[#232A38] dark:bg-[#0E121A]">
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
            <div className="flex items-center gap-2">
              <span className="font-medium text-[#5D6574] dark:text-[#9FA8BA]">حجم الممحاة:</span>
              <input
                type="range"
                min={6}
                max={60}
                value={eraserSize}
                onChange={(e) => setEraserSize(Number(e.target.value))}
                className="w-24 accent-[#142544] dark:accent-[#D4B47C]"
              />
              <span className="w-6 tabular-nums font-medium text-[#141A24] dark:text-[#F2EFE8]">
                {eraserSize}
              </span>
            </div>
            <span className="h-4 w-px bg-[#E4DDD0] dark:bg-[#232A38]" />
            <span className="text-[#5D6574] dark:text-[#9FA8BA]">
              تمسح الجزء الذي تمرّ عليه فقط دون حذف باقي الخط.
            </span>
            <button
              type="button"
              onClick={() => setClearDrawingsConfirm(true)}
              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-[#DC2626] transition-colors hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-950/70"
            >
              مسح كل الرسوم الحرة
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
            {selectedImage && (
              <>
                <button
                  type="button"
                  onClick={() => setTool('pen')}
                  className="inline-flex items-center gap-1 rounded-md bg-[#142544] px-2.5 py-1 font-medium text-[#FAF7F0] hover:bg-[#1D3561] dark:bg-[#D4B47C] dark:text-[#0F131C]"
                >
                  <PenTool className="h-3.5 w-3.5" />
                  رسم فوق الصورة
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedImage({
                      w: Math.round(selectedImage.w * 1.15),
                      h: Math.round(selectedImage.h * 1.15),
                    })
                  }
                  className="rounded-md border border-[#E4DDD0] bg-[#FFFEFC] px-2 py-1 font-medium text-[#141A24] hover:bg-[#F3EFE6] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#F2EFE8]"
                >
                  تكبير +
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedImage({
                      w: Math.max(36, Math.round(selectedImage.w * 0.85)),
                      h: Math.max(36, Math.round(selectedImage.h * 0.85)),
                    })
                  }
                  className="rounded-md border border-[#E4DDD0] bg-[#FFFEFC] px-2 py-1 font-medium text-[#141A24] hover:bg-[#F3EFE6] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#F2EFE8]"
                >
                  تصغير −
                </button>
                <div className="flex items-center gap-1 px-1">
                  <span className="text-[#5D6574] dark:text-[#9FA8BA]">الشفافية:</span>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={selectedImage.opacity ?? 1}
                    onChange={(e) => updateSelectedImage({ opacity: Number(e.target.value) }, false)}
                    className="w-16 accent-[#142544] dark:accent-[#D4B47C]"
                  />
                </div>
              </>
            )}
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
          <aside className="flex w-60 shrink-0 flex-col border-l border-[#E4DDD0] bg-[#FFFEFC] dark:border-[#232A38] dark:bg-[#121620]">
            <div className="flex items-center justify-between border-b border-[#E4DDD0] px-3.5 py-2.5 dark:border-[#232A38]">
              <span className="text-xs font-semibold text-[#141A24] dark:text-[#F2EFE8]">
                صفحات الكتاب ({book.pages.length})
              </span>
              <div ref={addPageMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAddPageMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#B08A4F]/15 px-2 py-1 text-xs font-medium text-[#7A5B2A] transition-colors hover:bg-[#B08A4F]/25 dark:bg-[#D4B47C]/15 dark:text-[#E5C994] dark:hover:bg-[#D4B47C]/25 whitespace-nowrap"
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
                    className={`group rounded-xl border p-2 transition-colors ${
                      isActive
                        ? 'border-[#B08A4F] bg-[#FBF7EE] ring-1 ring-[#B08A4F]/25 dark:border-[#D4B47C] dark:bg-[#D4B47C]/10 dark:ring-[#D4B47C]/25'
                        : 'border-[#E4DDD0] bg-[#FAF8F3] hover:border-[#C9B99B] dark:border-[#232A38] dark:bg-[#171C26] dark:hover:border-[#3A4356]'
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
                            ? 'bg-[#142544] text-[#FAF7F0] dark:bg-[#D4B47C] dark:text-[#0F131C]'
                            : 'bg-[#FFFEFC] border border-[#E4DDD0] text-[#5D6574] hover:border-[#B08A4F] hover:text-[#7A5B2A] dark:border-[#2A3242] dark:bg-[#121620] dark:text-[#9FA8BA] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C]'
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
          className={`fast-scroll-viewport relative flex-1 overflow-auto bg-[#ECE8DF] p-5 sm:p-10 dark:bg-[#080A0F] ${
            tool === 'hand' || spacePressed ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
        >
          {activePage && (
            <div data-pan-backdrop="true" className="mx-auto flex flex-col items-center gap-7">
              {isContinuous ? (
                <>
                  {book.pages.map((page, idx) => (
                    <FastPageCanvas
                      key={page.id}
                      page={page}
                      pageIndex={idx}
                      totalPages={book.pages.length}
                      isActive={page.id === activePage.id}
                      isContinuous={true}
                      zoom={zoom}
                      tool={tool}
                      spacePressed={spacePressed}
                      cursorClass={cursorClass}
                      penColor={penColor}
                      penSize={penSize}
                      highlighterColor={highlighterColor}
                      highlighterSize={highlighterSize}
                      eraserSize={eraserSize}
                      selectedShapeType={selectedShapeType}
                      shapeStrokeColor={shapeStrokeColor}
                      shapeFillColor={shapeFillColor}
                      shapeStrokeWidth={shapeStrokeWidth}
                      shapeLineStyle={shapeLineStyle}
                      shapeOpacity={shapeOpacity}
                      textColor={textColor}
                      textSize={textSize}
                      textBold={textBold}
                      textAlign={textAlign}
                      textBgColor={textBgColor}
                      selection={selection && selection.pageId === page.id ? selection : null}
                      editingTextId={page.id === activePage.id ? editingTextId : null}
                      onActivatePage={handleActivatePage}
                      onSelect={handleSelectItem}
                      onStartEditText={handleStartEditText}
                      onCommitPage={commitPageChange}
                      onRecordHistorySnapshot={handleRecordHistorySnapshot}
                      onAfterShapeInserted={handleAfterShapeInserted}
                      onStartPan={startViewportPan}
                      isMultiTouchActive={isMultiTouchActive}
                      registerPageRef={registerPageRef}
                    />
                  ))}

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
                  <FastPageCanvas
                    page={activePage}
                    pageIndex={activePageIndex}
                    totalPages={book.pages.length}
                    isActive={true}
                    isContinuous={false}
                    zoom={zoom}
                    tool={tool}
                    spacePressed={spacePressed}
                    cursorClass={cursorClass}
                    penColor={penColor}
                    penSize={penSize}
                    highlighterColor={highlighterColor}
                    highlighterSize={highlighterSize}
                    eraserSize={eraserSize}
                    selectedShapeType={selectedShapeType}
                    shapeStrokeColor={shapeStrokeColor}
                    shapeFillColor={shapeFillColor}
                    shapeStrokeWidth={shapeStrokeWidth}
                    shapeLineStyle={shapeLineStyle}
                    shapeOpacity={shapeOpacity}
                    textColor={textColor}
                    textSize={textSize}
                    textBold={textBold}
                    textAlign={textAlign}
                    textBgColor={textBgColor}
                    selection={selection && selection.pageId === activePage.id ? selection : null}
                    editingTextId={editingTextId}
                    onActivatePage={handleActivatePage}
                    onSelect={handleSelectItem}
                    onStartEditText={handleStartEditText}
                    onCommitPage={commitPageChange}
                    onRecordHistorySnapshot={handleRecordHistorySnapshot}
                    onAfterShapeInserted={handleAfterShapeInserted}
                    onStartPan={startViewportPan}
                    isMultiTouchActive={isMultiTouchActive}
                  />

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
