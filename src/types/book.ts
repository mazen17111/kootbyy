export type ToolType = 'select' | 'hand' | 'pen' | 'highlighter' | 'eraser' | 'text' | 'shape';

export type PageTemplate = 'blank' | 'lined' | 'grid' | 'dotted';

export type LineStyle = 'solid' | 'dashed' | 'dotted';

export type TextAlign = 'right' | 'center' | 'left';

export type ShapeType =
  // Basic
  | 'square'
  | 'rectangle'
  | 'rounded_rect'
  | 'circle'
  | 'ellipse'
  | 'line'
  | 'dashed_line'
  | 'double_line'
  | 'arrow'
  | 'double_arrow'
  | 'curved_arrow'
  // Triangles & Polygons
  | 'triangle'
  | 'right_triangle'
  | 'diamond'
  | 'parallelogram'
  | 'trapezoid'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'star5'
  | 'star6'
  | 'cross'
  // Diagrams, 3D & Math
  | 'cube3d'
  | 'cylinder3d'
  | 'pyramid3d'
  | 'cone3d'
  | 'speech_bubble'
  | 'cloud'
  | 'heart'
  | 'bracket_right'
  | 'right_angle'
  | 'axes'
  | 'number_line';

export interface StrokePoint {
  x: number;
  y: number;
}

export interface CanvasStroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  size: number;
  opacity: number;
  points: StrokePoint[];
}

export interface CanvasShape {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  w: number;
  h: number;
  strokeColor: string;
  fillColor: string; // 'transparent' or hex
  strokeWidth: number;
  lineStyle: LineStyle;
  opacity: number;
  flipX?: boolean;
  flipY?: boolean;
  hidden?: boolean;
}

export interface CanvasText {
  id: string;
  x: number;
  y: number;
  w: number;
  text: string;
  color: string;
  fontSize: number;
  bold: boolean;
  italic?: boolean;
  underline?: boolean;
  fontFamily?: string;
  align: TextAlign;
  bgColor: string; // 'transparent' or hex
  opacity?: number;
  rotation?: number; // degrees
  lineHeight?: number;
  hidden?: boolean;
  fromPdf?: boolean;
  /** Original bounding box in the PDF page image so moving/editing/deleting cleanly masks the original text */
  origRect?: {
    x: number;
    y: number;
    w: number;
    h: number;
    bgFill: string;
    enabled?: boolean;
  };
}

export interface CanvasMask {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  opacity: number;
  hidden?: boolean;
}

export interface CanvasImage {
  id: string;
  name?: string;
  dataUrl: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  rotation?: number;
  hidden?: boolean;
}

export interface BookPage {
  id: string;
  title?: string;
  template: PageTemplate;
  paperColor: string;
  width: number;
  height: number;
  backgroundImage?: string; // Data URL or asset path for image/PDF page
  backgroundImageName?: string;
  backgroundOpacity?: number;
  hideBackground?: boolean;
  sourceType: 'blank' | 'image' | 'pdf';
  /** Link to raw PDF binary stored in IndexedDB for instant element extraction in "تعديل pdf" mode */
  rawPdfId?: string;
  pdfPageIndex?: number; // 1-based page number inside original PDF
  elementsExtracted?: boolean;
  masks?: CanvasMask[];
  images?: CanvasImage[];
  strokes: CanvasStroke[];
  shapes: CanvasShape[];
  texts: CanvasText[];
  updatedAt: number;
}

export interface BookAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  addedAt: number;
}

export interface Book {
  id: string;
  title: string;
  subtitle?: string;
  color: string; // hex binding color
  coverImage?: string; // custom uploaded or preset cover URL/dataURL
  useFirstImageAsCover: boolean;
  pages: BookPage[];
  attachments: BookAttachment[];
  createdAt: number;
  updatedAt: number;
}

export interface ShapeDefinition {
  type: ShapeType;
  label: string;
  category: 'basic' | 'polygons' | 'diagrams';
}

export interface BookColorOption {
  name: string;
  hex: string;
  textHex: string;
}

export interface StandaloneFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  kind: 'image' | 'pdf' | 'other';
  /** Original public URL when imported via link so user can revisit/copy the source */
  sourceUrl?: string;
  /** Annotatable pages created when user uploads an image or PDF directly without a book */
  pages?: BookPage[];
  createdAt: number;
  updatedAt: number;
}

export type ThemeMode = 'light' | 'dark';

export type PageViewMode = 'continuous' | 'single';

export interface AppSettings {
  theme: ThemeMode;
  pageViewMode: PageViewMode;
}
