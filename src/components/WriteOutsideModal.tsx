import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Circle,
  ClipboardPaste,
  Download,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  Highlighter,
  ImagePlus,
  Maximize2,
  Minimize2,
  Minus,
  MonitorUp,
  MousePointer2,
  MoveRight,
  Pause,
  PenTool,
  Play,
  Presentation,
  Redo2,
  RefreshCw,
  Square,
  Trash2,
  Triangle,
  Undo2,
  X,
} from 'lucide-react';
import type { CanvasImage, CanvasShape, CanvasStroke, ShapeType } from '../types/book';
import { generateId } from '../lib/db';
import { downloadDesktopOverlayScript } from '../lib/desktopOverlayScript';
import { getCachedImageSync, loadCachedImage } from '../lib/imageCache';
import {
  computeInsertedImageBox,
  extractImageFilesFromClipboardEvent,
  prepareImageFile,
  readImageFromClipboardApi,
} from '../lib/imagePaste';
import {
  drawActiveStrokeOverlay,
  drawEraserCursor,
  drawInsertedImage,
  drawPenSegmentFast,
  drawShape,
  drawStroke,
  eraseStrokesAlongSegment,
} from '../lib/shapeRenderer';

interface WriteOutsideModalProps {
  open: boolean;
  isFullscreen: boolean;
  onEnterFullscreen: () => Promise<boolean>;
  onToggleFullscreen: () => Promise<boolean>;
  onClose: () => void;
}

type BoardTool =
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'circle'
  | 'triangle';
type BoardMode = 'launcher' | 'live-screen' | 'whiteboard';
type BoardBg = 'white' | 'dark' | 'cream' | 'grid';
type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

interface SceneSnapshot {
  images: CanvasImage[];
  strokes: CanvasStroke[];
  shapes: CanvasShape[];
}

const BOARD_COLORS = [
  '#EF4444',
  '#142544',
  '#2563EB',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#FFFFFF',
  '#111827',
];

const HIGHLIGHT_COLORS = ['#FDE047', '#4ADE80', '#60A5FA', '#F472B6', '#FB923C'];

function mapBoardToolToShape(t: BoardTool): ShapeType {
  if (t === 'arrow') return 'arrow';
  if (t === 'rect') return 'rectangle';
  if (t === 'circle') return 'circle';
  if (t === 'triangle') return 'triangle';
  return 'line';
}

function drawImageSelectionBox(
  ctx: CanvasRenderingContext2D,
  img: CanvasImage
) {
  ctx.save();
  ctx.strokeStyle = '#B08A4F';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(img.x - 2, img.y - 2, img.w + 4, img.h + 4);
  ctx.setLineDash([]);

  const corners: [number, number][] = [
    [img.x - 2, img.y - 2],
    [img.x + img.w + 2, img.y - 2],
    [img.x - 2, img.y + img.h + 2],
    [img.x + img.w + 2, img.y + img.h + 2],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#142544';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function hitImageCorner(x: number, y: number, img: CanvasImage): ResizeCorner | null {
  const pad = 16;
  if (Math.hypot(x - (img.x - 2), y - (img.y - 2)) <= pad) return 'nw';
  if (Math.hypot(x - (img.x + img.w + 2), y - (img.y - 2)) <= pad) return 'ne';
  if (Math.hypot(x - (img.x - 2), y - (img.y + img.h + 2)) <= pad) return 'sw';
  if (Math.hypot(x - (img.x + img.w + 2), y - (img.y + img.h + 2)) <= pad) return 'se';
  return null;
}

export function WriteOutsideModal({
  open,
  isFullscreen,
  onEnterFullscreen,
  onToggleFullscreen,
  onClose,
}: WriteOutsideModalProps) {
  const [mode, setMode] = useState<BoardMode>('launcher');
  const [tool, setTool] = useState<BoardTool>('pen');
  const [color, setColor] = useState('#EF4444');
  const [highlightColor, setHighlightColor] = useState('#FDE047');
  const [strokeSize, setStrokeSize] = useState(4);
  const [eraserSize, setEraserSize] = useState(20);
  const [boardBg, setBoardBg] = useState<BoardBg>('white');
  const [frozen, setFrozen] = useState(false);
  const [toolbarHidden, setToolbarHidden] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [screenBlockedReason, setScreenBlockedReason] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [images, setImages] = useState<CanvasImage[]>([]);
  const [strokes, setStrokes] = useState<CanvasStroke[]>([]);
  const [shapes, setShapes] = useState<CanvasShape[]>([]);
  const [history, setHistory] = useState<SceneSnapshot[]>([]);
  const [future, setFuture] = useState<SceneSnapshot[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const freezeCanvasRef = useRef<HTMLCanvasElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const imagesRef = useRef<CanvasImage[]>(images);
  imagesRef.current = images;
  const strokesRef = useRef<CanvasStroke[]>(strokes);
  strokesRef.current = strokes;
  const shapesRef = useRef<CanvasShape[]>(shapes);
  shapesRef.current = shapes;
  const selectedImageIdRef = useRef<string | null>(selectedImageId);
  selectedImageIdRef.current = selectedImageId;

  const dragRef = useRef<{
    kind: 'stroke' | 'shape' | 'erase' | 'move-image' | 'resize-image';
    startX: number;
    startY: number;
    lastX?: number;
    lastY?: number;
    targetId?: string;
    corner?: ResizeCorner;
    origBox?: { x: number; y: number; w: number; h: number };
    currentStroke?: CanvasStroke;
    draftShape?: CanvasShape;
    erasedAny?: boolean;
    liveStrokes?: CanvasStroke[];
    liveImages?: CanvasImage[];
    snapshot: SceneSnapshot;
  } | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setFrozen(false);
  }, []);

  const showNotice = useCallback((msg: string, ms = 3600) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((prev) => (prev === msg ? null : prev));
    }, ms);
  }, []);

  // Clean up media stream on unmount or close
  useEffect(() => {
    if (!open) {
      stopStream();
      setMode('launcher');
      setStatusMsg(null);
      setScreenBlockedReason(null);
      setToolbarHidden(false);
      setSelectedImageId(null);
    }
  }, [open, stopStream]);

  useEffect(() => {
    return () => stopStream();
  }, [stopStream]);

  // Attach active MediaStream reliably once <video> mounts
  useEffect(() => {
    if (mode !== 'live-screen') return;
    const vid = videoRef.current;
    const stream = streamRef.current;
    if (!vid || !stream) return;

    vid.srcObject = stream;
    vid.muted = true;
    const tryPlay = () => {
      vid.play().catch(() => {});
    };
    vid.onloadedmetadata = tryPlay;
    tryPlay();
  }, [mode]);

  const syncCanvasSizes = useCallback(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    [baseCanvasRef.current, overlayCanvasRef.current].forEach((canvas) => {
      if (!canvas) return;
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
    });
  }, []);

  const drawCommittedScene = useCallback(
    (
      overrideImages?: CanvasImage[],
      overrideStrokes?: CanvasStroke[],
      overrideShapes?: CanvasShape[]
    ) => {
      const canvas = baseCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        syncCanvasSizes();
      }

      const curImages = overrideImages ?? imagesRef.current;
      const curStrokes = overrideStrokes ?? strokesRef.current;
      const curShapes = overrideShapes ?? shapesRef.current;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Pasted / uploaded images sit underneath ink so you can draw freely on top!
      for (const im of curImages) {
        drawInsertedImage(ctx, im, getCachedImageSync(im.dataUrl));
      }

      // Highlighters first
      for (const st of curStrokes) {
        if (st.tool === 'highlighter') drawStroke(ctx, st);
      }

      // Shapes
      for (const sh of curShapes) {
        drawShape(ctx, sh);
      }

      // Pen strokes crisp on top
      for (const st of curStrokes) {
        if (st.tool !== 'highlighter') drawStroke(ctx, st);
      }

      ctx.restore();
    },
    [syncCanvasSizes]
  );

  const drawOverlaySelection = useCallback(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    if (tool === 'select' && selectedImageIdRef.current) {
      const target = imagesRef.current.find((im) => im.id === selectedImageIdRef.current);
      if (target) drawImageSelectionBox(ctx, target);
    }
    ctx.restore();
  }, [tool]);

  // Ensure any image dataUrls added are decoded into cache and repainted
  useEffect(() => {
    if (!open || mode === 'launcher') return;
    syncCanvasSizes();
    drawCommittedScene(images, strokes, shapes);
    drawOverlaySelection();

    const missing = images.filter((im) => !getCachedImageSync(im.dataUrl));
    if (missing.length > 0) {
      Promise.all(missing.map((im) => loadCachedImage(im.dataUrl).catch(() => null))).then(() => {
        drawCommittedScene();
      });
    }
  }, [open, mode, images, strokes, shapes, selectedImageId, syncCanvasSizes, drawCommittedScene, drawOverlaySelection]);

  useEffect(() => {
    if (!open || mode === 'launcher') return;
    const onResize = () => {
      syncCanvasSizes();
      drawCommittedScene();
      drawOverlaySelection();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, mode, syncCanvasSizes, drawCommittedScene, drawOverlaySelection]);

  const insertImageBlob = useCallback(
    async (blob: Blob, name = 'صورة ملصقة') => {
      try {
        const prepared = await prepareImageFile(blob, name, 1600);
        await loadCachedImage(prepared.dataUrl).catch(() => null);

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const box = computeInsertedImageBox(prepared.width, prepared.height, vw, vh, 0.72, 0.72);
        const newImg: CanvasImage = {
          id: generateId('bimg'),
          name: prepared.name,
          dataUrl: prepared.dataUrl,
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          opacity: 1,
        };

        setHistory((h) => [
          ...h.slice(-24),
          { images: imagesRef.current, strokes: strokesRef.current, shapes: shapesRef.current },
        ]);
        setFuture([]);
        setImages((prev) => [...prev, newImg]);
        setSelectedImageId(newImg.id);
        setTool('select');

        if (mode === 'launcher') {
          setMode('whiteboard');
        }
        showNotice('تمت إضافة الصورة! اسحب الزوايا للتكبير والتصغير أو اختر القلم للرسم فوقها.');
      } catch {
        showNotice('تعذّر قراءة الصورة. جرّب صورة أخرى.');
      }
    },
    [mode, showNotice]
  );

  // Global Ctrl+V paste listener whenever WriteOutsideModal is open
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = extractImageFilesFromClipboardEvent(e);
      if (files.length > 0) {
        e.preventDefault();
        void insertImageBlob(files[0], files[0].name || 'صورة ملصقة');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mode === 'launcher') {
        onClose();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedImageIdRef.current && mode !== 'launcher') {
        e.preventDefault();
        const id = selectedImageIdRef.current;
        setHistory((h) => [
          ...h.slice(-24),
          { images: imagesRef.current, strokes: strokesRef.current, shapes: shapesRef.current },
        ]);
        setFuture([]);
        setImages((prev) => prev.filter((im) => im.id !== id));
        setSelectedImageId(null);
      }
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, mode, onClose, insertImageBlob]);

  const handlePasteButton = async () => {
    const blob = await readImageFromClipboardApi();
    if (blob) {
      await insertImageBlob(blob, 'لقطة ملصقة');
    } else {
      showNotice('اضغط Ctrl+V للصق صورة من الحافظة، أو اختر صورة من جهازك.');
    }
  };

  const handleActivateLiveScreen = async () => {
    if (activating) return;
    setActivating(true);
    setStatusMsg(null);
    setScreenBlockedReason(null);

    try {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
        setScreenBlockedReason(
          'متصفحك الحالي أو نافذة المعاينة لا تسمح بمشاركة الشاشة المباشرة. يمكنك لصق لقطة شاشة فورًا أو فتح الموقع في تبويب مستقل أو استخدام السبورة الفورية.'
        );
        return;
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 60 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopStream();
          setMode('whiteboard');
          showNotice('انتهت مشاركة الشاشة — يمكنك متابعة الكتابة على السبورة الفورية.');
        };
      }

      setFrozen(false);
      setMode('live-screen');
      // Try entering fullscreen quietly after stream is granted
      onEnterFullscreen().catch(() => {});
      showNotice('تم التفعيل! اكتب وارسم مباشرة فوق الشاشة أو التطبيق.');
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const name = err instanceof Error ? err.name : '';

      if (
        msg.includes('permissions policy') ||
        msg.includes('disallowed') ||
        name === 'SecurityError'
      ) {
        setScreenBlockedReason(
          'نافذة المعاينة المدمجة تحجب مشاركة الشاشة لأسباب أمان المتصفح. افتح التطبيق في تبويب مستقل لتفعيل «مشاركة الشاشة بالكامل»، أو الصق لقطة شاشة (Win+Shift+S ثم Ctrl+V) للكتابة عليها فورًا هنا.'
        );
      } else if (name === 'NotAllowedError') {
        setScreenBlockedReason(
          'تم إلغاء اختيار الشاشة أو حظر الإذن. يمكنك الضغط على «تفعيل» مرة أخرى واختيار الشاشة، أو لصق لقطة شاشة فورًا والكتابة عليها.'
        );
      } else {
        setScreenBlockedReason(
          'تعذّر تشغيل مشاركة الشاشة في هذا المتصفح. يمكنك لصق لقطة شاشة أو فتح السبورة الفورية والكتابة براحتك.'
        );
      }
    } finally {
      setActivating(false);
    }
  };

  const handleSwitchSharedScreen = async () => {
    if (activating) return;
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      showNotice('تعذّر تبديل التطبيق في هذا المتصفح.');
      return;
    }
    setActivating(true);
    try {
      const nextStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 60 },
        },
        audio: false,
      });

      const oldStream = streamRef.current;
      streamRef.current = nextStream;

      const track = nextStream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopStream();
          setMode('whiteboard');
          showNotice('انتهت مشاركة الشاشة — يمكنك متابعة الكتابة على السبورة الفورية.');
        };
      }

      if (videoRef.current) {
        videoRef.current.srcObject = nextStream;
        await videoRef.current.play().catch(() => {});
      }

      if (oldStream) {
        oldStream.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      }

      setFrozen(false);
      showNotice('تم تبديل الشاشة/التطبيق بنجاح.');
    } catch {
      // User cancelled picker — keep existing active stream unchanged
    } finally {
      setActivating(false);
    }
  };

  const handleOpenWhiteboard = async () => {
    stopStream();
    setMode('whiteboard');
    setColor(boardBg === 'dark' ? '#F3EFE7' : '#142544');
    await onEnterFullscreen().catch(() => {});
  };

  const handleToggleFreeze = () => {
    if (mode !== 'live-screen') return;
    if (!frozen && videoRef.current && freezeCanvasRef.current) {
      const vid = videoRef.current;
      const fc = freezeCanvasRef.current;
      fc.width = vid.videoWidth || window.innerWidth;
      fc.height = vid.videoHeight || window.innerHeight;
      const fctx = fc.getContext('2d');
      if (fctx) {
        fctx.drawImage(vid, 0, 0, fc.width, fc.height);
      }
      setFrozen(true);
    } else {
      setFrozen(false);
    }
  };

  const handleSaveSnapshot = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d')!;

    if (mode === 'live-screen') {
      if (frozen && freezeCanvasRef.current) {
        ctx.drawImage(freezeCanvasRef.current, 0, 0, w, h);
      } else if (videoRef.current && videoRef.current.readyState >= 2) {
        const vw = videoRef.current.videoWidth;
        const vh = videoRef.current.videoHeight;
        const vr = vw / Math.max(1, vh);
        const cr = w / Math.max(1, h);
        let dw = w;
        let dh = h;
        let dx = 0;
        let dy = 0;
        if (vr > cr) {
          dh = w / vr;
          dy = (h - dh) / 2;
        } else {
          dw = h * vr;
          dx = (w - dw) / 2;
        }
        ctx.fillStyle = '#0B0E14';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(videoRef.current, dx, dy, dw, dh);
      }
    } else {
      ctx.fillStyle =
        boardBg === 'dark' ? '#0F141D' : boardBg === 'cream' ? '#FAF6EE' : '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      if (boardBg === 'grid') {
        ctx.strokeStyle = 'rgba(20,37,68,0.08)';
        ctx.lineWidth = 1;
        for (let gx = 0; gx < w; gx += 32) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
          ctx.stroke();
        }
        for (let gy = 0; gy < h; gy += 32) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
          ctx.stroke();
        }
      }
    }

    if (baseCanvasRef.current) {
      ctx.drawImage(baseCanvasRef.current, 0, 0, w, h);
    }

    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `كتبي-لقطة-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showNotice('تم حفظ لقطة الشاشة مع الصور ورسوماتك بنجاح.');
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [...f, { images, strokes, shapes }]);
    setImages(prev.images);
    setStrokes(prev.strokes);
    setShapes(prev.shapes);
    setSelectedImageId(null);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[future.length - 1];
    setFuture((f) => f.slice(0, -1));
    setHistory((h) => [...h, { images, strokes, shapes }]);
    setImages(next.images);
    setStrokes(next.strokes);
    setShapes(next.shapes);
    setSelectedImageId(null);
  };

  const handleClear = () => {
    if (strokes.length === 0 && shapes.length === 0 && images.length === 0) return;
    setHistory((h) => [...h.slice(-24), { images, strokes, shapes }]);
    setFuture([]);
    setImages([]);
    setStrokes([]);
    setShapes([]);
    setSelectedImageId(null);
  };

  const clearOverlay = () => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.restore();
  };

  const paintEraserRing = (x: number, y: number) => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    drawEraserCursor(ctx, x, y, eraserSize);
    ctx.restore();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    const x = e.clientX;
    const y = e.clientY;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture error
    }

    const snap: SceneSnapshot = {
      images: imagesRef.current,
      strokes: strokesRef.current,
      shapes: shapesRef.current,
    };

    if (tool === 'select') {
      // Check resize corner of selected image first
      if (selectedImageIdRef.current) {
        const curImg = imagesRef.current.find((im) => im.id === selectedImageIdRef.current);
        if (curImg) {
          const corner = hitImageCorner(x, y, curImg);
          if (corner) {
            dragRef.current = {
              kind: 'resize-image',
              startX: x,
              startY: y,
              targetId: curImg.id,
              corner,
              origBox: { x: curImg.x, y: curImg.y, w: curImg.w, h: curImg.h },
              liveImages: imagesRef.current,
              snapshot: snap,
            };
            return;
          }
        }
      }

      // Hit test images top-to-bottom
      for (let i = imagesRef.current.length - 1; i >= 0; i--) {
        const im = imagesRef.current[i];
        if (x >= im.x && x <= im.x + im.w && y >= im.y && y <= im.y + im.h) {
          setSelectedImageId(im.id);
          dragRef.current = {
            kind: 'move-image',
            startX: x,
            startY: y,
            targetId: im.id,
            origBox: { x: im.x, y: im.y, w: im.w, h: im.h },
            liveImages: imagesRef.current,
            snapshot: snap,
          };
          return;
        }
      }

      setSelectedImageId(null);
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      const st: CanvasStroke = {
        id: generateId('ost'),
        tool,
        color: tool === 'pen' ? color : highlightColor,
        size: tool === 'pen' ? strokeSize : Math.max(18, strokeSize * 4.5),
        opacity: tool === 'pen' ? 1 : 0.42,
        points: [{ x, y }],
      };
      dragRef.current = { kind: 'stroke', startX: x, startY: y, currentStroke: st, snapshot: snap };
      const ctx = overlayCanvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (tool === 'pen') drawPenSegmentFast(ctx, st.color, st.size, st.points);
        else drawActiveStrokeOverlay(ctx, window.innerWidth, window.innerHeight, st);
        ctx.restore();
      }
      return;
    }

    if (tool === 'eraser') {
      const res = eraseStrokesAlongSegment(strokesRef.current, x, y, x, y, eraserSize);
      dragRef.current = {
        kind: 'erase',
        startX: x,
        startY: y,
        lastX: x,
        lastY: y,
        erasedAny: res.changed,
        liveStrokes: res.strokes,
        snapshot: snap,
      };
      if (res.changed) {
        strokesRef.current = res.strokes;
        drawCommittedScene(imagesRef.current, res.strokes, shapesRef.current);
      }
      paintEraserRing(x, y);
      return;
    }

    const draftShape: CanvasShape = {
      id: generateId('osh'),
      type: mapBoardToolToShape(tool),
      x,
      y,
      w: 2,
      h: 2,
      strokeColor: color,
      fillColor: 'transparent',
      strokeWidth: Math.max(2, strokeSize),
      lineStyle: 'solid',
      opacity: 1,
    };
    dragRef.current = { kind: 'shape', startX: x, startY: y, draftShape, snapshot: snap };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const x = e.clientX;
    const y = e.clientY;
    const drag = dragRef.current;

    if (!drag) {
      if (tool === 'eraser') paintEraserRing(x, y);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);

    if (drag.kind === 'move-image' && drag.targetId && drag.origBox) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      const nextImages = imagesRef.current.map((im) =>
        im.id === drag.targetId
          ? { ...im, x: drag.origBox!.x + dx, y: drag.origBox!.y + dy }
          : im
      );
      drag.liveImages = nextImages;
      imagesRef.current = nextImages;
      drawCommittedScene(nextImages, strokesRef.current, shapesRef.current);
      drawOverlaySelection();
      return;
    }

    if (drag.kind === 'resize-image' && drag.targetId && drag.origBox && drag.corner) {
      const orig = drag.origBox;
      const aspect = orig.w / Math.max(1, orig.h);
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.w;
      let nh = orig.h;

      if (drag.corner === 'se') {
        nw = Math.max(48, orig.w + dx);
        nh = e.shiftKey ? Math.max(48, orig.h + dy) : Math.max(48, nw / aspect);
      } else if (drag.corner === 'sw') {
        nw = Math.max(48, orig.w - dx);
        nh = e.shiftKey ? Math.max(48, orig.h + dy) : Math.max(48, nw / aspect);
        nx = orig.x + orig.w - nw;
      } else if (drag.corner === 'ne') {
        nw = Math.max(48, orig.w + dx);
        nh = e.shiftKey ? Math.max(48, orig.h - dy) : Math.max(48, nw / aspect);
        ny = orig.y + orig.h - nh;
      } else {
        nw = Math.max(48, orig.w - dx);
        nh = e.shiftKey ? Math.max(48, orig.h - dy) : Math.max(48, nw / aspect);
        nx = orig.x + orig.w - nw;
        ny = orig.y + orig.h - nh;
      }

      const nextImages = imagesRef.current.map((im) =>
        im.id === drag.targetId ? { ...im, x: nx, y: ny, w: nw, h: nh } : im
      );
      drag.liveImages = nextImages;
      imagesRef.current = nextImages;
      drawCommittedScene(nextImages, strokesRef.current, shapesRef.current);
      drawOverlaySelection();
      return;
    }

    if (drag.kind === 'stroke' && drag.currentStroke) {
      const pts = drag.currentStroke.points;
      const last = pts[pts.length - 1];
      if (last && Math.hypot(x - last.x, y - last.y) < 1.2) return;
      pts.push({ x, y });
      const ctx = overlayCanvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (drag.currentStroke.tool === 'pen') {
          drawPenSegmentFast(ctx, drag.currentStroke.color, drag.currentStroke.size, pts);
        } else {
          drawActiveStrokeOverlay(ctx, window.innerWidth, window.innerHeight, drag.currentStroke);
        }
        ctx.restore();
      }
      return;
    }

    if (drag.kind === 'erase') {
      const prevX = drag.lastX ?? x;
      const prevY = drag.lastY ?? y;
      drag.lastX = x;
      drag.lastY = y;
      const cur = drag.liveStrokes ?? strokesRef.current;
      const res = eraseStrokesAlongSegment(cur, prevX, prevY, x, y, eraserSize);
      if (res.changed) {
        drag.erasedAny = true;
        drag.liveStrokes = res.strokes;
        strokesRef.current = res.strokes;
        drawCommittedScene(imagesRef.current, res.strokes, shapesRef.current);
      }
      paintEraserRing(x, y);
      return;
    }

    if (drag.kind === 'shape' && drag.draftShape) {
      const w = x - drag.startX;
      const h = y - drag.startY;
      const next: CanvasShape = {
        ...drag.draftShape,
        x: w < 0 ? x : drag.startX,
        y: h < 0 ? y : drag.startY,
        w: Math.max(8, Math.abs(w)),
        h: Math.max(8, Math.abs(h)),
      };
      drag.draftShape = next;
      const ctx = overlayCanvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        drawShape(ctx, next);
        ctx.restore();
      }
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if ((drag.kind === 'move-image' || drag.kind === 'resize-image') && drag.liveImages) {
      setHistory((h) => [...h.slice(-24), drag.snapshot]);
      setFuture([]);
      setImages(drag.liveImages);
      return;
    }

    if (drag.kind === 'stroke' && drag.currentStroke) {
      clearOverlay();
      setHistory((h) => [...h.slice(-24), drag.snapshot]);
      setFuture([]);
      setStrokes((prev) => [...prev, drag.currentStroke!]);
      return;
    }

    if (drag.kind === 'erase' && drag.erasedAny && drag.liveStrokes) {
      setHistory((h) => [...h.slice(-24), drag.snapshot]);
      setFuture([]);
      setStrokes(drag.liveStrokes);
      return;
    }

    if (drag.kind === 'shape' && drag.draftShape) {
      clearOverlay();
      const sh = drag.draftShape;
      if (sh.w < 10 && sh.h < 10) return;
      setHistory((h) => [...h.slice(-24), drag.snapshot]);
      setFuture([]);
      setShapes((prev) => [...prev, sh]);
    }
  };

  const handleDropImage = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith('image/'));
    if (file) {
      void insertImageBlob(file, file.name);
    }
  };

  const handleExit = () => {
    stopStream();
    onClose();
  };

  if (!open) return null;

  // Activation Launcher View
  if (mode === 'launcher') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0E14]/70 p-4"
        onClick={handleExit}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDropImage}
        role="dialog"
        aria-modal="true"
        aria-label="اكتب فالخارج"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void insertImageBlob(file, file.name);
            e.target.value = '';
          }}
        />

        <div
          className={`relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border bg-[#FFFEFC] shadow-2xl transition-colors dark:bg-[#121620] ${
            dragActive
              ? 'border-[#B08A4F] ring-4 ring-[#B08A4F]/25 dark:border-[#D4B47C]'
              : 'border-[#E4DDD0] dark:border-[#252C3B]'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="h-[2px] w-full gold-rule" />

          <div className="flex items-start justify-between gap-4 border-b border-[#E4DDD0] px-6 py-5 dark:border-[#252C3B]">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#141923] dark:text-[#F3EFE7]">
                اكتب فالخارج
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#626975] dark:text-[#949EAE]">
                حوّل شاشتك بالكامل، أو أي لقطة شاشة تلصقها (Ctrl+V)، إلى سبورة سريعة للكتابة والرسم والتظليل.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExit}
              className="rounded-lg p-1.5 text-[#626975] transition-colors hover:bg-[#F6F3EC] hover:text-[#141923] dark:text-[#949EAE] dark:hover:bg-[#1A2130] dark:hover:text-[#F3EFE7]"
              aria-label="إغلاق"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          <div className="space-y-3.5 p-6">
            {/* Primary Activation Card: Live Screen Share */}
            <div className="rounded-xl border border-[#B08A4F]/40 bg-[#F6F3EC]/70 p-4 dark:border-[#D4B47C]/30 dark:bg-[#181E2B]">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#142544] text-[#D4B47C] dark:bg-[#D4B47C]/15">
                  <MonitorUp className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-[#141923] dark:text-[#F3EFE7]">
                    الكتابة على الشاشة بالكامل وأي تطبيق
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#626975] dark:text-[#949EAE]">
                    عند الضغط على «تفعيل»، اختر شاشة اللابتوب بالكامل أو أي نافذة تطبيق، وستظهر مباشرة لتكتب وترسم فوقها وتحفظ اللقطة.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={activating}
                onClick={handleActivateLiveScreen}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#142544] px-5 py-3 text-sm font-semibold text-[#F3EFE7] transition-colors hover:bg-[#1C3461] disabled:opacity-60 dark:bg-[#D4B47C] dark:text-[#0B0E14] dark:hover:bg-[#E0C38E]"
              >
                <MonitorUp className="h-4 w-4" />
                {activating ? 'جارٍ التفعيل...' : 'تفعيل الكتابة على الشاشة الآن'}
              </button>

              {screenBlockedReason && (
                <div className="mt-3 rounded-lg border border-amber-400/50 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-100">
                  <p>{screenBlockedReason}</p>
                  {window.self !== window.top && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 font-semibold text-[#142544] underline underline-offset-4 dark:text-[#E5C994]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      فتح التطبيق في تبويب مستقل لتفعيل مشاركة الشاشة
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* External Desktop Overlay Card (works over ANY app outside the browser) */}
            <div className="rounded-xl border border-[#142544]/20 bg-[#FFFEFC] p-4 dark:border-[#D4B47C]/25 dark:bg-[#161B26]">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F6F3EC] text-[#7A5B2A] dark:bg-[#222A3A] dark:text-[#D4B47C]">
                  <Download className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-[#141923] dark:text-[#F3EFE7]">
                    الكتابة فوق تطبيقات خارج المتصفح (سطح المكتب)
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#626975] dark:text-[#949EAE]">
                    حمّل أداة «كتبي» الشفافة وخفيفة الحجم للكتابة مباشرة فوق PowerPoint وPDF وZoom وأي برنامج على جهازك دون مكتبات إضافية.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      downloadDesktopOverlayScript();
                      showNotice(
                        'تم تنزيل الأداة. شغّلها بالأمر: python kutubi_desktop_overlay.py'
                      );
                    }}
                    className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[#B08A4F]/55 bg-[#FBF7EE] px-3.5 py-2 text-xs font-semibold text-[#7A5B2A] transition-colors hover:bg-[#F3EAD5] dark:border-[#D4B47C]/45 dark:bg-[#D4B47C]/12 dark:text-[#E5C994] dark:hover:bg-[#D4B47C]/22"
                  >
                    <Download className="h-3.5 w-3.5" />
                    تحميل أداة الكتابة على سطح المكتب (kutubi_desktop_overlay.py)
                  </button>
                  <p className="mt-2 text-[11px] leading-relaxed text-[#626975] dark:text-[#949EAE]">
                    التشغيل: <span dir="ltr" className="inline-block rounded bg-[#F6F3EC] px-1.5 py-0.5 font-mono text-[#142544] dark:bg-[#222A3A] dark:text-[#E5C994]">python kutubi_desktop_overlay.py</span> — شفافة وفوق كل النوافذ مع زر «إيقاف الرسم» للنقر على التطبيق خلفها.
                  </p>
                </div>
              </div>
            </div>

            {/* Paste Screenshot or Upload Image Option */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={handlePasteButton}
                className="flex items-center gap-3 rounded-xl border border-[#E4DDD0] bg-white p-3.5 text-right transition-colors hover:border-[#B08A4F] dark:border-[#252C3B] dark:bg-[#161B26] dark:hover:border-[#D4B47C]/60"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F6F3EC] text-[#7A5B2A] dark:bg-[#222A3A] dark:text-[#D4B47C]">
                  <ClipboardPaste className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#141923] dark:text-[#F3EFE7]">
                    لصق لقطة شاشة (Ctrl+V)
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#626975] dark:text-[#949EAE]">
                    كبّرها وصغّرها وارسم عليها
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-3 rounded-xl border border-[#E4DDD0] bg-white p-3.5 text-right transition-colors hover:border-[#B08A4F] dark:border-[#252C3B] dark:bg-[#161B26] dark:hover:border-[#D4B47C]/60"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F6F3EC] text-[#142544] dark:bg-[#222A3A] dark:text-[#D4B47C]">
                  <ImagePlus className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#141923] dark:text-[#F3EFE7]">
                    اختيار صورة من الجهاز
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#626975] dark:text-[#949EAE]">
                    أو اسحب الصورة وأفلتها هنا
                  </div>
                </div>
              </button>
            </div>

            {/* Instant Fullscreen Whiteboard */}
            <button
              type="button"
              onClick={handleOpenWhiteboard}
              className="flex w-full items-center gap-3.5 rounded-xl border border-[#E4DDD0] bg-white p-4 text-right transition-colors hover:border-[#B08A4F] dark:border-[#252C3B] dark:bg-[#161B26] dark:hover:border-[#D4B47C]/60"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F6F3EC] text-[#142544] dark:bg-[#222A3A] dark:text-[#D4B47C]">
                <Presentation className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[#141923] dark:text-[#F3EFE7]">
                  سبورة فورية بكامل الشاشة
                </div>
                <div className="mt-0.5 text-xs text-[#626975] dark:text-[#949EAE]">
                  لوحة كتابة وشرح سريعة (بيضاء، كريمية، داكنة، أو مربعات) وتدعم لصق الصور.
                </div>
              </div>
            </button>

            {statusMsg && (
              <div className="rounded-lg border border-[#B08A4F]/40 bg-[#B08A4F]/10 px-3 py-2 text-xs font-medium text-[#141923] dark:text-[#F3EFE7]">
                {statusMsg}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const bgStyle: React.CSSProperties =
    mode === 'whiteboard'
      ? boardBg === 'dark'
        ? { backgroundColor: '#0F141D' }
        : boardBg === 'cream'
          ? { backgroundColor: '#FAF6EE' }
          : boardBg === 'grid'
            ? {
                backgroundColor: '#FFFFFF',
                backgroundImage:
                  'linear-gradient(to right, rgba(20,37,68,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(20,37,68,0.08) 1px, transparent 1px)',
                backgroundSize: '32px 32px',
              }
            : { backgroundColor: '#FFFFFF' }
      : { backgroundColor: '#0B0E14' };

  const selectedImg = selectedImageId ? images.find((im) => im.id === selectedImageId) : undefined;

  return (
    <div
      className="fixed inset-0 z-[70] select-none overflow-hidden"
      style={bgStyle}
      dir="rtl"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDropImage}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void insertImageBlob(file, file.name);
          e.target.value = '';
        }}
      />

      {/* Underlying live shared screen video */}
      {mode === 'live-screen' && (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`pointer-events-none absolute inset-0 h-full w-full object-contain ${
              frozen ? 'opacity-0' : 'opacity-100'
            }`}
          />
          <canvas
            ref={freezeCanvasRef}
            className={`pointer-events-none absolute inset-0 h-full w-full object-contain ${
              frozen ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      )}

      {/* Committed Images, Shapes & Strokes */}
      <canvas ref={baseCanvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {/* Live O(1) Ink / Selection / Eraser Ring Overlay */}
      <canvas
        ref={overlayCanvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (!dragRef.current && tool === 'eraser') clearOverlay();
        }}
        className={`absolute inset-0 h-full w-full touch-none ${
          tool === 'eraser'
            ? 'cursor-none'
            : tool === 'select'
              ? 'cursor-move'
              : 'cursor-crosshair'
        }`}
      />

      {/* Drag-over highlight */}
      {dragActive && (
        <div className="pointer-events-none fixed inset-4 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#B08A4F] bg-[#142544]/25 text-base font-bold text-white">
          أفلت الصورة هنا لتعديل حجمها والرسم فوقها
        </div>
      )}

      {/* Quick Selected Image Floating Controls */}
      {tool === 'select' && selectedImg && !toolbarHidden && (
        <div className="fixed top-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[#B08A4F]/45 bg-[#121620]/94 px-3 py-1.5 text-xs text-[#F3EFE7] shadow-xl">
          <button
            type="button"
            onClick={() => setTool('pen')}
            className="inline-flex items-center gap-1 rounded-lg bg-[#D4B47C] px-2.5 py-1 font-semibold text-[#0B0E14] hover:bg-[#E1C592]"
          >
            <PenTool className="h-3.5 w-3.5" />
            ارسم فوق الصورة
          </button>
          <button
            type="button"
            onClick={() => {
              setHistory((h) => [...h.slice(-24), { images, strokes, shapes }]);
              setFuture([]);
              setImages((prev) =>
                prev.map((im) =>
                  im.id === selectedImg.id
                    ? { ...im, w: Math.round(im.w * 1.15), h: Math.round(im.h * 1.15) }
                    : im
                )
              );
            }}
            className="rounded-lg px-2 py-1 hover:bg-white/10"
            title="تكبير الصورة"
          >
            تكبير +
          </button>
          <button
            type="button"
            onClick={() => {
              setHistory((h) => [...h.slice(-24), { images, strokes, shapes }]);
              setFuture([]);
              setImages((prev) =>
                prev.map((im) =>
                  im.id === selectedImg.id
                    ? {
                        ...im,
                        w: Math.max(48, Math.round(im.w * 0.85)),
                        h: Math.max(48, Math.round(im.h * 0.85)),
                      }
                    : im
                )
              );
            }}
            className="rounded-lg px-2 py-1 hover:bg-white/10"
            title="تصغير الصورة"
          >
            تصغير −
          </button>
          <button
            type="button"
            onClick={() => {
              setHistory((h) => [...h.slice(-24), { images, strokes, shapes }]);
              setFuture([]);
              setImages((prev) => prev.filter((im) => im.id !== selectedImg.id));
              setSelectedImageId(null);
            }}
            className="rounded-lg p-1 text-[#FCA5A5] hover:bg-red-500/20"
            title="حذف الصورة"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Toggle Toolbar Chip when hidden */}
      {toolbarHidden ? (
        <button
          type="button"
          onClick={() => setToolbarHidden(false)}
          className="fixed bottom-5 right-5 z-20 inline-flex items-center gap-1.5 rounded-xl border border-[#B08A4F]/50 bg-[#142544]/92 px-3.5 py-2 text-xs font-semibold text-[#F3EFE7] shadow-2xl"
        >
          <Eye className="h-4 w-4 text-[#D4B47C]" />
          إظهار الأدوات
        </button>
      ) : (
        <div className="fixed bottom-4 left-1/2 z-20 flex max-w-[97vw] -translate-x-1/2 flex-nowrap items-center gap-1.5 overflow-x-auto rounded-2xl border border-[#B08A4F]/35 bg-[#121620]/94 px-3 py-2 text-[#F3EFE7] shadow-2xl">
          {/* Tools */}
          {[
            { id: 'select' as BoardTool, icon: MousePointer2, title: 'تحريك وتكبير/تصغير الصور' },
            { id: 'pen' as BoardTool, icon: PenTool, title: 'قلم' },
            { id: 'highlighter' as BoardTool, icon: Highlighter, title: 'تظليل' },
            { id: 'eraser' as BoardTool, icon: Eraser, title: 'ممحاة دقيقة (تمسح الجزء فقط)' },
            { id: 'line' as BoardTool, icon: Minus, title: 'خط مستقيم' },
            { id: 'arrow' as BoardTool, icon: MoveRight, title: 'سهم' },
            { id: 'rect' as BoardTool, icon: Square, title: 'مستطيل' },
            { id: 'circle' as BoardTool, icon: Circle, title: 'دائرة' },
            { id: 'triangle' as BoardTool, icon: Triangle, title: 'مثلث' },
          ].map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                onClick={() => setTool(item.id)}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                  active
                    ? 'bg-[#D4B47C] text-[#0B0E14]'
                    : 'text-[#C8CDD8] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}

          <span className="mx-1 h-6 w-px shrink-0 bg-white/15" />

          {/* Paste / Add Image directly onto the board */}
          <button
            type="button"
            onClick={handlePasteButton}
            title="لصق صورة من الحافظة (Ctrl+V)"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#E5C994] hover:bg-white/10"
          >
            <ClipboardPaste className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="إضافة صورة من الجهاز"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#C8CDD8] hover:bg-white/10 hover:text-white"
          >
            <ImagePlus className="h-4 w-4" />
          </button>

          <span className="mx-1 h-6 w-px shrink-0 bg-white/15" />

          {/* Colors OR Eraser Size */}
          {tool === 'eraser' ? (
            <div className="flex shrink-0 items-center gap-2 px-1">
              <span className="text-[11px] text-[#E5C994] whitespace-nowrap">حجم الممحاة</span>
              <input
                type="range"
                min={6}
                max={60}
                value={eraserSize}
                onChange={(e) => setEraserSize(Number(e.target.value))}
                className="w-20 shrink-0 accent-[#D4B47C]"
              />
              <span className="w-6 text-[11px] tabular-nums text-[#C8CDD8]">{eraserSize}</span>
            </div>
          ) : (
            <>
              <div className="flex shrink-0 items-center gap-1">
                {(tool === 'highlighter' ? HIGHLIGHT_COLORS : BOARD_COLORS).map((c) => {
                  const selected = tool === 'highlighter' ? highlightColor === c : color === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        if (tool === 'highlighter') setHighlightColor(c);
                        else setColor(c);
                      }}
                      className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 ${
                        selected ? 'scale-110 ring-2 ring-[#D4B47C] border-white' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  );
                })}
                <input
                  type="color"
                  value={tool === 'highlighter' ? highlightColor : color}
                  onChange={(e) => {
                    if (tool === 'highlighter') setHighlightColor(e.target.value);
                    else setColor(e.target.value);
                  }}
                  className="h-6 w-6 cursor-pointer rounded border border-white/20 bg-transparent p-0.5"
                  title="لون مخصص"
                />
              </div>

              <span className="mx-1 h-6 w-px shrink-0 bg-white/15" />

              <input
                type="range"
                min={2}
                max={16}
                value={strokeSize}
                onChange={(e) => setStrokeSize(Number(e.target.value))}
                className="w-16 shrink-0 accent-[#D4B47C]"
                title="سُمك الخط"
              />
            </>
          )}

          {/* Whiteboard Background Switcher */}
          {mode === 'whiteboard' && (
            <>
              <span className="mx-1 h-6 w-px shrink-0 bg-white/15" />
              <div className="flex shrink-0 items-center gap-1">
                {(
                  [
                    { id: 'white', bg: '#FFFFFF', label: 'بيضاء' },
                    { id: 'cream', bg: '#FAF6EE', label: 'كريمية' },
                    { id: 'grid', bg: '#E5EAF2', label: 'مربعات' },
                    { id: 'dark', bg: '#0F141D', label: 'داكنة' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={`خلفية ${opt.label}`}
                    onClick={() => {
                      setBoardBg(opt.id);
                      if (opt.id === 'dark' && color === '#142544') setColor('#F3EFE7');
                      if (opt.id !== 'dark' && color === '#F3EFE7') setColor('#142544');
                    }}
                    className={`h-5 w-5 rounded border ${
                      boardBg === opt.id ? 'ring-2 ring-[#D4B47C] border-white' : 'border-white/30'
                    }`}
                    style={{ backgroundColor: opt.bg }}
                  />
                ))}
              </div>
            </>
          )}

          <span className="mx-1 h-6 w-px shrink-0 bg-white/15" />

          {/* Undo / Redo / Clear */}
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleUndo}
            title="تراجع"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#C8CDD8] hover:bg-white/10 disabled:opacity-30"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={future.length === 0}
            onClick={handleRedo}
            title="إعادة"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#C8CDD8] hover:bg-white/10 disabled:opacity-30"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleClear}
            title="مسح الكل"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#FCA5A5] hover:bg-red-500/20"
          >
            <Trash2 className="h-4 w-4" />
          </button>

          {mode === 'live-screen' && (
            <>
              <button
                type="button"
                onClick={handleToggleFreeze}
                title={frozen ? 'استئناف البث الحي' : 'تجميد الشاشة للشرح'}
                className={`flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium ${
                  frozen ? 'bg-[#D4B47C] text-[#0B0E14]' : 'text-[#C8CDD8] hover:bg-white/10'
                }`}
              >
                {frozen ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                disabled={activating}
                onClick={handleSwitchSharedScreen}
                title="تبديل التطبيق/الشاشة"
                className="flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#C8CDD8] hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">تبديل التطبيق</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleSaveSnapshot}
            title="حفظ لقطة الشاشة مع الرسوم"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#C8CDD8] hover:bg-white/10"
          >
            <Camera className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#C8CDD8] hover:bg-white/10"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setToolbarHidden(true)}
            title="إخفاء الشريط"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#C8CDD8] hover:bg-white/10"
          >
            <EyeOff className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleExit}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-red-600/90 px-2.5 text-xs font-semibold text-white hover:bg-red-600 whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" />
            إيقاف
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="fixed top-4 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-[#B08A4F]/40 bg-[#121620]/95 px-4 py-2 text-xs font-medium text-[#F3EFE7] shadow-xl">
          {statusMsg}
        </div>
      )}
    </div>
  );
}
