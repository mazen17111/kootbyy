import type {
  BookPage,
  CanvasImage,
  CanvasMask,
  CanvasShape,
  CanvasStroke,
  CanvasText,
  LineStyle,
  PageTemplate,
  ShapeType,
} from '../types/book';
import { getCachedImageSync } from './imageCache';

function applyLineStyle(ctx: CanvasRenderingContext2D, style: LineStyle, strokeWidth: number) {
  const sw = Math.max(1, strokeWidth);
  if (style === 'dashed') {
    ctx.setLineDash([sw * 3.5, sw * 2.2]);
  } else if (style === 'dotted') {
    ctx.setLineDash([sw * 0.6, sw * 2.2]);
  } else {
    ctx.setLineDash([]);
  }
}

export function drawPaperTemplate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  template: PageTemplate,
  paperColor: string
) {
  ctx.save();
  ctx.fillStyle = paperColor || '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const isDark = isDarkColor(paperColor || '#FFFFFF');
  const lineColor = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(100,116,139,0.2)';
  const marginColor = isDark ? 'rgba(248,113,113,0.35)' : 'rgba(220,38,38,0.22)';

  if (template === 'lined') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    const step = 36;
    for (let y = 84; y < height - 40; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
      ctx.stroke();
    }
    // Right margin line for Arabic RTL notebooks
    ctx.strokeStyle = marginColor;
    ctx.beginPath();
    ctx.moveTo(width - 72.5, 0);
    ctx.lineTo(width - 72.5, height);
    ctx.stroke();
  } else if (template === 'grid') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    const step = 28;
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
      ctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
      ctx.stroke();
    }
  } else if (template === 'dotted') {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(100,116,139,0.36)';
    const step = 28;
    for (let x = step; x < width; x += step) {
      for (let y = step; y < height; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function isDarkColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45;
}

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: CanvasStroke) {
  if (stroke.points.length === 0) return;

  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = stroke.tool === 'highlighter' ? 'butt' : 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = stroke.opacity;

  if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
  }

  if (stroke.points.length === 1) {
    const p = stroke.points[0];
    ctx.beginPath();
    ctx.arc(p.x, p.y, stroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
  for (let i = 1; i < stroke.points.length - 1; i++) {
    const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
    const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
    ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY);
  }
  const last = stroke.points[stroke.points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a smooth incremental curve onto a live overlay canvas for zero-lag ink.
 * For highlighters we redraw the single active stroke cleanly on the transparent overlay
 * so alpha never doubles up.
 */
export function drawActiveStrokeOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stroke: CanvasStroke
) {
  ctx.clearRect(0, 0, width, height);
  drawStroke(ctx, stroke);
}

/**
 * Incremental segment draw for opaque pen strokes (O(1) per pointermove — 120fps).
 */
export function drawPenSegmentFast(
  ctx: CanvasRenderingContext2D,
  color: string,
  size: number,
  points: { x: number; y: number }[]
) {
  const len = points.length;
  if (len === 0) return;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 1;

  if (len === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (len === 2) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    ctx.lineTo(points[1].x, points[1].y);
    ctx.stroke();
  } else {
    const p0 = points[len - 3];
    const p1 = points[len - 2];
    const p2 = points[len - 1];
    const mid1X = (p0.x + p1.x) / 2;
    const mid1Y = (p0.y + p1.y) / 2;
    const mid2X = (p1.x + p2.x) / 2;
    const mid2Y = (p1.y + p2.y) / 2;
    ctx.beginPath();
    ctx.moveTo(mid1X, mid1Y);
    ctx.quadraticCurveTo(p1.x, p1.y, mid2X, mid2Y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPolygonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides: number,
  rotationOffset = -Math.PI / 2
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = rotationOffset + (i * Math.PI * 2) / sides;
    const px = cx + Math.cos(angle) * rx;
    const py = cy + Math.sin(angle) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  points: number,
  innerRatio = 0.45
) {
  ctx.beginPath();
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const ratio = i % 2 === 0 ? 1 : innerRatio;
    const px = cx + Math.cos(angle) * rx * ratio;
    const py = cy + Math.sin(angle) * ry * ratio;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  headLen: number
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX - headLen * Math.cos(angle - Math.PI / 6), toY - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(toX, toY);
  ctx.lineTo(toX - headLen * Math.cos(angle + Math.PI / 6), toY - headLen * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}

export function drawShape(ctx: CanvasRenderingContext2D, shape: CanvasShape) {
  if (shape.hidden) return;
  const { type, x, y, w, h, strokeColor, fillColor, strokeWidth, lineStyle, opacity, flipX, flipY } = shape;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);
  const hasFill = fillColor && fillColor !== 'transparent';

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = fillColor || 'transparent';
  ctx.lineWidth = Math.max(1, strokeWidth);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  applyLineStyle(ctx, lineStyle, strokeWidth);

  if (flipX || flipY) {
    ctx.translate(cx, cy);
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.translate(-cx, -cy);
  }

  const fillAndStroke = () => {
    if (hasFill) ctx.fill();
    ctx.stroke();
  };

  switch (type) {
    case 'square':
    case 'rectangle':
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      fillAndStroke();
      break;

    case 'rounded_rect': {
      const r = Math.min(20, Math.min(w, h) * 0.22);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      fillAndStroke();
      break;
    }

    case 'circle':
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      fillAndStroke();
      break;

    case 'line':
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + w, y);
      ctx.stroke();
      break;

    case 'dashed_line':
      ctx.setLineDash([Math.max(6, strokeWidth * 3.5), Math.max(4, strokeWidth * 2.2)]);
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy);
      ctx.stroke();
      break;

    case 'double_line': {
      const gap = Math.max(4, strokeWidth * 1.8);
      ctx.beginPath();
      ctx.moveTo(x, cy - gap / 2);
      ctx.lineTo(x + w, cy - gap / 2);
      ctx.moveTo(x, cy + gap / 2);
      ctx.lineTo(x + w, cy + gap / 2);
      ctx.stroke();
      break;
    }

    case 'arrow': {
      const head = Math.max(12, strokeWidth * 4);
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, x, cy, x + w, cy, head);
      break;
    }

    case 'double_arrow': {
      const head = Math.max(12, strokeWidth * 4);
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, x + w, cy, x, cy, head);
      drawArrowHead(ctx, x, cy, x + w, cy, head);
      break;
    }

    case 'curved_arrow': {
      const head = Math.max(12, strokeWidth * 4);
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.85);
      ctx.quadraticCurveTo(cx, y - h * 0.15, x + w, y + h * 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, cx, y - h * 0.15, x + w, y + h * 0.5, head);
      break;
    }

    case 'triangle':
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      fillAndStroke();
      break;

    case 'right_triangle':
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
      fillAndStroke();
      // Right angle symbol inside corner
      const ra = Math.min(18, Math.min(w, h) * 0.18);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x + ra, y + h);
      ctx.lineTo(x + ra, y + h - ra);
      ctx.lineTo(x, y + h - ra);
      ctx.stroke();
      break;

    case 'diamond':
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(cx, y + h);
      ctx.lineTo(x, cy);
      ctx.closePath();
      fillAndStroke();
      break;

    case 'parallelogram': {
      const skew = w * 0.22;
      ctx.beginPath();
      ctx.moveTo(x + skew, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w - skew, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      fillAndStroke();
      break;
    }

    case 'trapezoid': {
      const inset = w * 0.2;
      ctx.beginPath();
      ctx.moveTo(x + inset, y);
      ctx.lineTo(x + w - inset, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      fillAndStroke();
      break;
    }

    case 'pentagon':
      drawPolygonPath(ctx, cx, cy, rx, ry, 5);
      fillAndStroke();
      break;

    case 'hexagon':
      drawPolygonPath(ctx, cx, cy, rx, ry, 6, 0);
      fillAndStroke();
      break;

    case 'octagon':
      drawPolygonPath(ctx, cx, cy, rx, ry, 8, Math.PI / 8);
      fillAndStroke();
      break;

    case 'star5':
      drawStarPath(ctx, cx, cy, rx, ry, 5, 0.42);
      fillAndStroke();
      break;

    case 'star6':
      drawStarPath(ctx, cx, cy, rx, ry, 6, 0.52);
      fillAndStroke();
      break;

    case 'cross': {
      const t = 0.34;
      const x1 = x + w * t;
      const x2 = x + w * (1 - t);
      const y1 = y + h * t;
      const y2 = y + h * (1 - t);
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y);
      ctx.lineTo(x2, y1);
      ctx.lineTo(x + w, y1);
      ctx.lineTo(x + w, y2);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x2, y + h);
      ctx.lineTo(x1, y + h);
      ctx.lineTo(x1, y2);
      ctx.lineTo(x, y2);
      ctx.lineTo(x, y1);
      ctx.lineTo(x1, y1);
      ctx.closePath();
      fillAndStroke();
      break;
    }

    case 'cube3d': {
      const dx = w * 0.28;
      const dy = h * 0.25;
      // Front face
      ctx.beginPath();
      ctx.rect(x, y + dy, w - dx, h - dy);
      fillAndStroke();
      // Top face
      ctx.beginPath();
      ctx.moveTo(x, y + dy);
      ctx.lineTo(x + dx, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w - dx, y + dy);
      ctx.closePath();
      fillAndStroke();
      // Right side face
      ctx.beginPath();
      ctx.moveTo(x + w - dx, y + dy);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h - dy);
      ctx.lineTo(x + w - dx, y + h);
      ctx.closePath();
      fillAndStroke();
      // Back hidden edges
      ctx.save();
      ctx.globalAlpha = opacity * 0.35;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx, y + h - dy);
      ctx.lineTo(x, y + h);
      ctx.moveTo(x + dx, y + h - dy);
      ctx.lineTo(x + w, y + h - dy);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'cylinder3d': {
      const capRy = Math.max(8, h * 0.14);
      // Body
      ctx.beginPath();
      ctx.moveTo(x, y + capRy);
      ctx.lineTo(x, y + h - capRy);
      ctx.ellipse(cx, y + h - capRy, rx, capRy, 0, Math.PI, 0, true);
      ctx.lineTo(x + w, y + capRy);
      ctx.closePath();
      fillAndStroke();
      // Top cap
      ctx.beginPath();
      ctx.ellipse(cx, y + capRy, rx, capRy, 0, 0, Math.PI * 2);
      fillAndStroke();
      break;
    }

    case 'pyramid3d': {
      const apexX = cx;
      const apexY = y;
      const baseLeftX = x;
      const baseLeftY = y + h * 0.8;
      const baseFrontX = x + w * 0.42;
      const baseFrontY = y + h;
      const baseRightX = x + w;
      const baseRightY = y + h * 0.78;
      const baseBackX = x + w * 0.56;
      const baseBackY = y + h * 0.65;

      // Left face
      ctx.beginPath();
      ctx.moveTo(apexX, apexY);
      ctx.lineTo(baseLeftX, baseLeftY);
      ctx.lineTo(baseFrontX, baseFrontY);
      ctx.closePath();
      fillAndStroke();
      // Right face
      ctx.beginPath();
      ctx.moveTo(apexX, apexY);
      ctx.lineTo(baseFrontX, baseFrontY);
      ctx.lineTo(baseRightX, baseRightY);
      ctx.closePath();
      fillAndStroke();
      // Hidden edges
      ctx.save();
      ctx.globalAlpha = opacity * 0.35;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(baseLeftX, baseLeftY);
      ctx.lineTo(baseBackX, baseBackY);
      ctx.lineTo(baseRightX, baseRightY);
      ctx.moveTo(apexX, apexY);
      ctx.lineTo(baseBackX, baseBackY);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'cone3d': {
      const baseRy = Math.max(8, h * 0.14);
      const baseY = y + h - baseRy;
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(x, baseY);
      ctx.ellipse(cx, baseY, rx, baseRy, 0, Math.PI, 0, true);
      ctx.closePath();
      fillAndStroke();
      // Dashed back arc
      ctx.save();
      ctx.globalAlpha = opacity * 0.35;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.ellipse(cx, baseY, rx, baseRy, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'speech_bubble': {
      const bh = h * 0.78;
      const r = Math.min(18, Math.min(w, bh) * 0.25);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + bh - r);
      ctx.quadraticCurveTo(x + w, y + bh, x + w - r, y + bh);
      ctx.lineTo(x + w * 0.68, y + bh);
      ctx.lineTo(x + w * 0.74, y + h);
      ctx.lineTo(x + w * 0.54, y + bh);
      ctx.lineTo(x + r, y + bh);
      ctx.quadraticCurveTo(x, y + bh, x, y + bh - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      fillAndStroke();
      break;
    }

    case 'cloud': {
      ctx.beginPath();
      ctx.moveTo(x + w * 0.24, y + h * 0.78);
      ctx.bezierCurveTo(x, y + h * 0.78, x, y + h * 0.42, x + w * 0.22, y + h * 0.4);
      ctx.bezierCurveTo(x + w * 0.25, y + h * 0.12, x + w * 0.55, y + h * 0.08, x + w * 0.64, y + h * 0.28);
      ctx.bezierCurveTo(x + w * 0.85, y + h * 0.22, x + w, y + h * 0.44, x + w * 0.86, y + h * 0.64);
      ctx.bezierCurveTo(x + w * 0.94, y + h * 0.8, x + w * 0.78, y + h * 0.82, x + w * 0.68, y + h * 0.78);
      ctx.closePath();
      fillAndStroke();
      break;
    }

    case 'heart': {
      ctx.beginPath();
      ctx.moveTo(cx, y + h * 0.94);
      ctx.bezierCurveTo(x + w * 0.02, y + h * 0.62, x, y + h * 0.12, x + w * 0.28, y + h * 0.1);
      ctx.bezierCurveTo(x + w * 0.44, y + h * 0.1, cx, y + h * 0.28, cx, y + h * 0.34);
      ctx.bezierCurveTo(cx, y + h * 0.28, x + w * 0.56, y + h * 0.1, x + w * 0.72, y + h * 0.1);
      ctx.bezierCurveTo(x + w, y + h * 0.12, x + w * 0.98, y + h * 0.62, cx, y + h * 0.94);
      ctx.closePath();
      fillAndStroke();
      break;
    }

    case 'bracket_right': {
      ctx.beginPath();
      ctx.moveTo(x + w * 0.25, y);
      ctx.quadraticCurveTo(x + w * 0.6, y, x + w * 0.6, y + h * 0.25);
      ctx.lineTo(x + w * 0.6, y + h * 0.38);
      ctx.quadraticCurveTo(x + w * 0.6, cy, x + w, cy);
      ctx.quadraticCurveTo(x + w * 0.6, cy, x + w * 0.6, y + h * 0.62);
      ctx.lineTo(x + w * 0.6, y + h * 0.75);
      ctx.quadraticCurveTo(x + w * 0.6, y + h, x + w * 0.25, y + h);
      ctx.stroke();
      break;
    }

    case 'right_angle': {
      const m = Math.min(26, Math.min(w, h) * 0.32);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x + w, y + h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y + h - m);
      ctx.lineTo(x + m, y + h - m);
      ctx.lineTo(x + m, y + h);
      ctx.stroke();
      break;
    }

    case 'axes': {
      const head = Math.max(8, strokeWidth * 3);
      ctx.beginPath();
      // Y axis
      ctx.moveTo(cx, y + h);
      ctx.lineTo(cx, y);
      // X axis
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, cx, y + h, cx, y, head);
      drawArrowHead(ctx, x, cy, x + w, cy, head);
      // Tick marks
      const ticks = 3;
      ctx.lineWidth = Math.max(1, strokeWidth * 0.7);
      for (let i = 1; i <= ticks; i++) {
        const tx = (w / 2 / (ticks + 1)) * i;
        const ty = (h / 2 / (ticks + 1)) * i;
        ctx.beginPath();
        ctx.moveTo(cx + tx, cy - 4);
        ctx.lineTo(cx + tx, cy + 4);
        ctx.moveTo(cx - tx, cy - 4);
        ctx.lineTo(cx - tx, cy + 4);
        ctx.moveTo(cx - 4, cy + ty);
        ctx.lineTo(cx + 4, cy + ty);
        ctx.moveTo(cx - 4, cy - ty);
        ctx.lineTo(cx + 4, cy - ty);
        ctx.stroke();
      }
      break;
    }

    case 'number_line': {
      const head = Math.max(8, strokeWidth * 3);
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, x + w, cy, x, cy, head);
      drawArrowHead(ctx, x, cy, x + w, cy, head);
      const count = 7;
      for (let i = 1; i < count; i++) {
        const tx = x + (w / count) * i;
        const isCenter = i === Math.floor(count / 2);
        const tickH = isCenter ? 12 : 7;
        ctx.beginPath();
        ctx.moveTo(tx, cy - tickH);
        ctx.lineTo(tx, cy + tickH);
        ctx.stroke();
      }
      break;
    }
  }

  ctx.restore();
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  if (!text) return 'rtl';
  return ARABIC_CHAR_RE.test(text) ? 'rtl' : 'ltr';
}

export function drawMaskRect(ctx: CanvasRenderingContext2D, mask: CanvasMask) {
  if (mask.hidden) return;
  ctx.save();
  ctx.globalAlpha = mask.opacity ?? 1;
  ctx.fillStyle = mask.color || '#FFFFFF';
  ctx.fillRect(mask.x, mask.y, mask.w, mask.h);
  ctx.restore();
}

export function drawInsertedImage(
  ctx: CanvasRenderingContext2D,
  item: CanvasImage,
  imgEl?: HTMLImageElement | null
) {
  if (item.hidden) return;
  const el = imgEl || getCachedImageSync(item.dataUrl);
  if (!el || !el.complete || el.naturalWidth === 0) return;

  ctx.save();
  ctx.globalAlpha = item.opacity ?? 1;
  if (item.rotation) {
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate((item.rotation * Math.PI) / 180);
    ctx.drawImage(el, -item.w / 2, -item.h / 2, item.w, item.h);
  } else {
    ctx.drawImage(el, item.x, item.y, item.w, item.h);
  }
  ctx.restore();
}

export function drawTextBox(ctx: CanvasRenderingContext2D, item: CanvasText) {
  if (item.hidden) return 0;
  ctx.save();
  const paddingX = item.fromPdf ? 2 : 10;
  const paddingY = item.fromPdf ? 1 : 6;
  const lineRatio = item.lineHeight || (item.fromPdf ? 1.3 : 1.55);
  const lineHeight = item.fontSize * lineRatio;
  const fontFamily = item.fontFamily || '"IBM Plex Sans Arabic", system-ui, sans-serif';
  const weight = item.bold ? '700' : '400';
  const style = item.italic ? 'italic ' : '';
  ctx.font = `${style}${weight} ${item.fontSize}px ${fontFamily}`;
  ctx.textBaseline = 'top';
  ctx.direction = detectTextDirection(item.text || '');
  ctx.globalAlpha = item.opacity ?? 1;

  const maxTextW = Math.max(24, item.w - paddingX * 2);
  const lines = wrapArabicText(ctx, item.text || '', maxTextW);
  const totalH = Math.max(lineHeight, lines.length * lineHeight) + paddingY * 2;

  if (item.rotation) {
    const cx = item.x + item.w / 2;
    const cy = item.y + totalH / 2;
    ctx.translate(cx, cy);
    ctx.rotate((item.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }

  if (item.bgColor && item.bgColor !== 'transparent') {
    ctx.fillStyle = item.bgColor;
    ctx.beginPath();
    ctx.roundRect(item.x, item.y, item.w, totalH, item.fromPdf ? 2 : 6);
    ctx.fill();
  }

  ctx.fillStyle = item.color;
  ctx.textAlign = item.align;

  let textX = item.x + item.w - paddingX;
  if (item.align === 'center') textX = item.x + item.w / 2;
  else if (item.align === 'left') textX = item.x + paddingX;

  lines.forEach((line, idx) => {
    const ly = item.y + paddingY + idx * lineHeight;
    ctx.fillText(line, textX, ly);
    if (item.underline && line.trim()) {
      const m = ctx.measureText(line);
      let ux = textX;
      if (item.align === 'right') ux = textX - m.width;
      else if (item.align === 'center') ux = textX - m.width / 2;
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(1, item.fontSize * 0.065);
      ctx.beginPath();
      ctx.moveTo(ux, ly + item.fontSize * 1.08);
      ctx.lineTo(ux + m.width, ly + item.fontSize * 1.08);
      ctx.stroke();
      ctx.restore();
    }
  });

  ctx.restore();
  return totalH;
}

export function wrapArabicText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function measureTextBoxHeight(ctx: CanvasRenderingContext2D, item: CanvasText): number {
  ctx.save();
  const paddingX = item.fromPdf ? 2 : 10;
  const paddingY = item.fromPdf ? 1 : 6;
  const lineRatio = item.lineHeight || (item.fromPdf ? 1.3 : 1.55);
  const lineHeight = item.fontSize * lineRatio;
  const fontFamily = item.fontFamily || '"IBM Plex Sans Arabic", system-ui, sans-serif';
  const weight = item.bold ? '700' : '400';
  const style = item.italic ? 'italic ' : '';
  ctx.font = `${style}${weight} ${item.fontSize}px ${fontFamily}`;
  ctx.direction = detectTextDirection(item.text || '');
  const maxTextW = Math.max(24, item.w - paddingX * 2);
  const lines = wrapArabicText(ctx, item.text || ' ', maxTextW);
  ctx.restore();
  return Math.max(lineHeight, lines.length * lineHeight) + paddingY * 2;
}

export function isPointNearStroke(px: number, py: number, stroke: CanvasStroke, threshold: number): boolean {
  const r = Math.max(threshold, stroke.size / 2 + 6);
  const rSq = r * r;
  for (let i = 0; i < stroke.points.length; i++) {
    const p = stroke.points[i];
    const dx = px - p.x;
    const dy = py - p.y;
    if (dx * dx + dy * dy <= rSq) return true;
    if (i > 0) {
      const prev = stroke.points[i - 1];
      if (distToSegmentSq(px, py, prev.x, prev.y, p.x, p.y) <= rSq) {
        return true;
      }
    }
  }
  return false;
}

function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  if (l2 === 0) return (px - x1) ** 2 + (py - y1) ** 2;
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * (x2 - x1);
  const projY = y1 + t * (y2 - y1);
  return (px - projX) ** 2 + (py - projY) ** 2;
}

let eraseSeq = 0;

/**
 * True partial eraser: removes ONLY the exact portions of pen/highlighter strokes
 * swept by the eraser circle between (x1, y1) and (x2, y2), splitting strokes cleanly
 * so untouched segments remain sharp and vector-crisp for undo/redo and PDF export.
 */
export function eraseStrokesAlongSegment(
  strokes: CanvasStroke[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number
): { strokes: CanvasStroke[]; changed: boolean } {
  if (strokes.length === 0) return { strokes, changed: false };

  const minEx = Math.min(x1, x2);
  const maxEx = Math.max(x1, x2);
  const minEy = Math.min(y1, y2);
  const maxEy = Math.max(y1, y2);

  let changed = false;
  const out: CanvasStroke[] = [];

  for (let si = 0; si < strokes.length; si++) {
    const stroke = strokes[si];
    const pts = stroke.points;
    if (pts.length === 0) {
      changed = true;
      continue;
    }

    const r = Math.max(4, radius + (stroke.tool === 'highlighter' ? stroke.size * 0.12 : stroke.size * 0.25));
    const rSq = r * r;

    // Fast bounding-box rejection
    let sMinX = pts[0].x;
    let sMaxX = pts[0].x;
    let sMinY = pts[0].y;
    let sMaxY = pts[0].y;
    for (let i = 1; i < pts.length; i++) {
      const px = pts[i].x;
      const py = pts[i].y;
      if (px < sMinX) sMinX = px;
      if (px > sMaxX) sMaxX = px;
      if (py < sMinY) sMinY = py;
      if (py > sMaxY) sMaxY = py;
    }
    if (
      sMaxX < minEx - r ||
      sMinX > maxEx + r ||
      sMaxY < minEy - r ||
      sMinY > maxEy + r
    ) {
      out.push(stroke);
      continue;
    }

    // Single dot stroke
    if (pts.length === 1) {
      if (distToSegmentSq(pts[0].x, pts[0].y, x1, y1, x2, y2) <= rSq) {
        changed = true;
      } else {
        out.push(stroke);
      }
      continue;
    }

    // Check if any point or segment even comes close to the eraser capsule
    let touches = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (distToSegmentSq(p.x, p.y, x1, y1, x2, y2) <= rSq) {
        touches = true;
        break;
      }
      if (i > 0) {
        const prev = pts[i - 1];
        if (segmentDistSq(prev.x, prev.y, p.x, p.y, x1, y1, x2, y2) <= rSq) {
          touches = true;
          break;
        }
      }
    }

    if (!touches) {
      out.push(stroke);
      continue;
    }

    // Subdivide only segments near the eraser capsule and drop points strictly inside it
    const pieces: { x: number; y: number }[][] = [];
    let current: { x: number; y: number }[] = [];

    const firstInside = distToSegmentSq(pts[0].x, pts[0].y, x1, y1, x2, y2) <= rSq;
    if (!firstInside) {
      current.push({ x: pts[0].x, y: pts[0].y });
    }

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const nearSeg = segmentDistSq(a.x, a.y, b.x, b.y, x1, y1, x2, y2) <= rSq;

      if (!nearSeg) {
        if (current.length === 0) current.push({ x: a.x, y: a.y });
        current.push({ x: b.x, y: b.y });
        continue;
      }

      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(2, Math.min(48, Math.ceil(segLen / 2.2)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const sx = a.x + (b.x - a.x) * t;
        const sy = a.y + (b.y - a.y) * t;
        const inside = distToSegmentSq(sx, sy, x1, y1, x2, y2) <= rSq;
        if (inside) {
          if (current.length > 0) {
            pieces.push(current);
            current = [];
          }
        } else {
          const last = current[current.length - 1];
          if (!last || Math.hypot(sx - last.x, sy - last.y) >= 0.8) {
            current.push({ x: sx, y: sy });
          }
        }
      }
    }

    if (current.length > 0) {
      pieces.push(current);
    }

    changed = true;
    for (let pi = 0; pi < pieces.length; pi++) {
      const piece = pieces[pi];
      if (piece.length === 0) continue;
      // Drop dust-sized 1px remnants created by slicing through the edge of a stroke
      if (piece.length === 1) continue;
      out.push({
        id: pi === 0 ? stroke.id : `${stroke.id}_e${++eraseSeq}`,
        tool: stroke.tool,
        color: stroke.color,
        size: stroke.size,
        opacity: stroke.opacity,
        points: piece,
      });
    }
  }

  return { strokes: changed ? out : strokes, changed };
}

/**
 * Shortest squared distance between segment AB and segment CD.
 */
function segmentDistSq(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    distToSegmentSq(ax, ay, cx, cy, dx, dy),
    distToSegmentSq(bx, by, cx, cy, dx, dy),
    distToSegmentSq(cx, cy, ax, ay, bx, by),
    distToSegmentSq(dx, dy, ax, ay, bx, by)
  );
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

/**
 * Draws a crisp double-ring eraser preview circle so users see the exact erase radius.
 */
export function drawEraserCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(20, 37, 68, 0.85)';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x, y, Math.max(1, radius - 1.5), 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.stroke();
  ctx.restore();
}

export function renderFullPageToContext(
  ctx: CanvasRenderingContext2D,
  page: BookPage,
  bgImageEl?: HTMLImageElement | null,
  extraImages?: Map<string, HTMLImageElement>
) {
  drawPaperTemplate(ctx, page.width, page.height, page.template, page.paperColor);

  const bg = bgImageEl ?? (page.backgroundImage ? getCachedImageSync(page.backgroundImage) : null);
  if (!page.hideBackground && bg && bg.complete && bg.naturalWidth > 0) {
    ctx.save();
    ctx.globalAlpha = page.backgroundOpacity ?? 1;
    // Draw fitted image centered preserving aspect ratio
    const imgRatio = bg.naturalWidth / bg.naturalHeight;
    const pageRatio = page.width / page.height;
    let drawW = page.width;
    let drawH = page.height;
    let drawX = 0;
    let drawY = 0;

    if (imgRatio > pageRatio) {
      drawH = page.width / imgRatio;
      drawY = (page.height - drawH) / 2;
    } else {
      drawW = page.height * imgRatio;
      drawX = (page.width - drawW) / 2;
    }
    ctx.drawImage(bg, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Cover masks for extracted PDF texts whose original spot needs masking
  if (!page.hideBackground) {
    for (const textItem of page.texts) {
      if (textItem.origRect && textItem.origRect.enabled !== false) {
        ctx.save();
        ctx.fillStyle = textItem.origRect.bgFill || page.paperColor || '#FFFFFF';
        ctx.fillRect(
          textItem.origRect.x - 2,
          textItem.origRect.y - 2,
          textItem.origRect.w + 4,
          textItem.origRect.h + 4
        );
        ctx.restore();
      }
    }
  }

  // User-added whiteout / color masks
  if (page.masks && page.masks.length > 0) {
    for (const mask of page.masks) {
      drawMaskRect(ctx, mask);
    }
  }

  // Inserted images / signatures / logos
  if (page.images && page.images.length > 0) {
    for (const imgItem of page.images) {
      const imgEl = extraImages?.get(imgItem.dataUrl) || getCachedImageSync(imgItem.dataUrl);
      drawInsertedImage(ctx, imgItem, imgEl);
    }
  }

  // Highlighters first so ink and text sit crisply on top
  for (const stroke of page.strokes) {
    if (stroke.tool === 'highlighter') drawStroke(ctx, stroke);
  }
  for (const shape of page.shapes) {
    drawShape(ctx, shape);
  }
  for (const stroke of page.strokes) {
    if (stroke.tool === 'pen') drawStroke(ctx, stroke);
  }
  for (const textItem of page.texts) {
    drawTextBox(ctx, textItem);
  }
}

export function getShapePreviewSVG(type: ShapeType): string {
  // Returns crisp inner SVG elements inside viewBox="0 0 32 32"
  switch (type) {
    case 'square':
      return '<rect x="6" y="6" width="20" height="20" />';
    case 'rectangle':
      return '<rect x="4" y="8" width="24" height="16" />';
    case 'rounded_rect':
      return '<rect x="4" y="8" width="24" height="16" rx="5" />';
    case 'circle':
      return '<circle cx="16" cy="16" r="10" />';
    case 'ellipse':
      return '<ellipse cx="16" cy="16" rx="12" ry="8" />';
    case 'line':
      return '<line x1="5" y1="26" x2="27" y2="6" />';
    case 'dashed_line':
      return '<line x1="4" y1="16" x2="28" y2="16" stroke-dasharray="4 3" />';
    case 'double_line':
      return '<line x1="4" y1="13" x2="28" y2="13" /><line x1="4" y1="19" x2="28" y2="19" />';
    case 'arrow':
      return '<line x1="5" y1="16" x2="27" y2="16" /><polyline points="20,10 27,16 20,22" />';
    case 'double_arrow':
      return '<line x1="5" y1="16" x2="27" y2="16" /><polyline points="11,11 5,16 11,21" /><polyline points="21,11 27,16 21,21" />';
    case 'curved_arrow':
      return '<path d="M5,24 Q16,4 27,14" /><polyline points="21,10 27,14 23,20" />';
    case 'triangle':
      return '<polygon points="16,5 28,26 4,26" />';
    case 'right_triangle':
      return '<polygon points="6,5 6,26 27,26" /><polyline points="11,26 11,21 6,21" />';
    case 'diamond':
      return '<polygon points="16,4 27,16 16,28 5,16" />';
    case 'parallelogram':
      return '<polygon points="10,8 28,8 22,24 4,24" />';
    case 'trapezoid':
      return '<polygon points="9,8 23,8 28,24 4,24" />';
    case 'pentagon':
      return '<polygon points="16,4 28,13 23,27 9,27 4,13" />';
    case 'hexagon':
      return '<polygon points="27,16 21.5,26 10.5,26 5,16 10.5,6 21.5,6" />';
    case 'octagon':
      return '<polygon points="11,5 21,5 27,11 27,21 21,27 11,27 5,21 5,11" />';
    case 'star5':
      return '<polygon points="16,4 19.5,11.5 28,12.5 21.5,18.2 23.2,26.5 16,22.3 8.8,26.5 10.5,18.2 4,12.5 12.5,11.5" />';
    case 'star6':
      return '<polygon points="16,4 19.5,10 26.5,10 23,16 26.5,22 19.5,22 16,28 12.5,22 5.5,22 9,16 5.5,10 12.5,10" />';
    case 'cross':
      return '<polygon points="12,5 20,5 20,12 27,12 27,20 20,20 20,27 12,27 12,20 5,20 5,12 12,12" />';
    case 'cube3d':
      return '<rect x="6" y="12" width="14" height="14" /><polygon points="6,12 12,6 26,6 20,12" /><polygon points="20,12 26,6 26,20 20,26" />';
    case 'cylinder3d':
      return '<ellipse cx="16" cy="9" rx="9" ry="4" /><path d="M7,9 L7,23 A9,4 0 0 0 25,23 L25,9" />';
    case 'pyramid3d':
      return '<polygon points="16,4 5,24 14,28" /><polygon points="16,4 14,28 27,23" />';
    case 'cone3d':
      return '<path d="M16,4 L6,23 A10,4 0 0 0 26,23 Z" />';
    case 'speech_bubble':
      return '<path d="M7,6 H25 A3,3 0 0 1 28,9 V19 A3,3 0 0 1 25,22 H21 L23,27 L17,22 H7 A3,3 0 0 1 4,19 V9 A3,3 0 0 1 7,6 Z" />';
    case 'cloud':
      return '<path d="M9,23 C4,23 4,16 8,15 C9,9 17,8 19,12 C24,11 28,15 26,20 C27,23 23,24 20,23 Z" />';
    case 'heart':
      return '<path d="M16,26 C8,20 4,14 5,10 C6,6 12,6 16,11 C20,6 26,6 27,10 C28,14 24,20 16,26 Z" />';
    case 'bracket_right':
      return '<path d="M12,5 Q19,5 19,10 V13 Q19,16 24,16 Q19,16 19,19 V22 Q19,27 12,27" />';
    case 'right_angle':
      return '<polyline points="6,5 6,26 27,26" /><polyline points="6,19 13,19 13,26" />';
    case 'axes':
      return '<line x1="16" y1="28" x2="16" y2="4" /><line x1="4" y1="16" x2="28" y2="16" /><polyline points="12,8 16,4 20,8" /><polyline points="24,12 28,16 24,20" />';
    case 'number_line':
      return '<line x1="4" y1="16" x2="28" y2="16" /><polyline points="8,12 4,16 8,20" /><polyline points="24,12 28,16 24,20" /><line x1="11" y1="13" x2="11" y2="19" /><line x1="16" y1="11" x2="16" y2="21" /><line x1="21" y1="13" x2="21" y2="19" />';
  }
}
