import type { BookColorOption, PageTemplate, ShapeDefinition } from '../types/book';

export const DEFAULT_PAGE_WIDTH = 794; // A4 @ 96dpi
export const DEFAULT_PAGE_HEIGHT = 1123;

export const BOOK_COLORS: BookColorOption[] = [
  { name: 'كحلي داكن', hex: '#1E3A5F', textHex: '#FFFFFF' },
  { name: 'أزرق ملكي', hex: '#1E40AF', textHex: '#FFFFFF' },
  { name: 'أخضر غابات', hex: '#1D4D3E', textHex: '#FFFFFF' },
  { name: 'عنابي كلاسيكي', hex: '#6B2333', textHex: '#FFFFFF' },
  { name: 'كهرماني محروق', hex: '#9A5B13', textHex: '#FFFFFF' },
  { name: 'تركوازي داكن', hex: '#155E63', textHex: '#FFFFFF' },
  { name: 'بنفسجي عميق', hex: '#4C2E66', textHex: '#FFFFFF' },
  { name: 'رمادي فحمي', hex: '#28303D', textHex: '#FFFFFF' },
  { name: 'زيتوني هادئ', hex: '#4A5741', textHex: '#FFFFFF' },
  { name: 'ورد خشبي', hex: '#8C4356', textHex: '#FFFFFF' },
  { name: 'برونزي دافئ', hex: '#6E503B', textHex: '#FFFFFF' },
  { name: 'فولاذي أزرق', hex: '#3E556B', textHex: '#FFFFFF' },
];

export const PRESET_COVERS = [
  {
    id: 'geometry',
    label: 'هندسة وأدوات',
    url: '/src/assets/images/cover_geometry_notebook_1797686911570.jpg',
    suggestedColor: '#1E3A5F',
  },
  {
    id: 'study',
    label: 'دفتر دراسة',
    url: '/src/assets/images/cover_study_journal_1797686913298.jpg',
    suggestedColor: '#4A5741',
  },
  {
    id: 'project',
    label: 'مخططات معمارية',
    url: '/src/assets/images/cover_project_sketch_1797686912275.jpg',
    suggestedColor: '#3E556B',
  },
  {
    id: 'watercolor',
    label: 'ألوان مائية',
    url: '/src/assets/images/cover_art_watercolor_1797686911485.jpg',
    suggestedColor: '#6B2333',
  },
];

export const INK_COLORS = [
  '#171C26', // Graphite Black
  '#475569', // Slate
  '#1E40AF', // Royal Cobalt
  '#0369A1', // Deep Sky
  '#0F766E', // Teal
  '#15803D', // Emerald
  '#B45309', // Amber
  '#DC2626', // Crimson
  '#BE185D', // Rose
  '#6D28D9', // Violet
  '#7C2D12', // Umber
  '#FFFFFF', // White
];

export const HIGHLIGHTER_COLORS = [
  '#FDE047', // Warm Yellow
  '#86EFAC', // Mint Green
  '#7DD3FC', // Sky Blue
  '#FDA4AF', // Soft Coral
  '#D8B4FE', // Lavender
  '#FDBA74', // Peach
  '#BEF264', // Lime
  '#CBD5E1', // Neutral Gray
];

export const PAPER_COLORS = [
  { name: 'أبيض نقي', hex: '#FFFFFF' },
  { name: 'عاجي هادئ', hex: '#FAF8F3' },
  { name: 'رمادي فاتح', hex: '#F3F5F7' },
  { name: 'أزرق سماوي خفيف', hex: '#F0F5FA' },
  { name: 'وردي خافت', hex: '#FBF4F5' },
  { name: 'كحلي للمخططات', hex: '#1B2D45' },
];

export const PAGE_TEMPLATES: { id: PageTemplate; label: string }[] = [
  { id: 'blank', label: 'بيضاء' },
  { id: 'lined', label: 'مسطّرة' },
  { id: 'grid', label: 'مربعات' },
  { id: 'dotted', label: 'منقطة' },
];

export const EDITOR_FONTS: { label: string; value: string }[] = [
  { label: 'IBM Plex عربي (افتراضي)', value: '"IBM Plex Sans Arabic", system-ui, sans-serif' },
  { label: 'أميري (نسخ كلاسيكي)', value: '"Amiri", Georgia, serif' },
  { label: 'القاهرة (عصري)', value: '"Cairo", system-ui, sans-serif' },
  { label: 'تجوال (هادئ)', value: '"Tajawal", system-ui, sans-serif' },
  { label: 'Arial / بدون زوائد', value: 'Arial, Tahoma, sans-serif' },
  { label: 'Georgia / كلاسيكي', value: 'Georgia, "Times New Roman", serif' },
  { label: 'خط أحادي (Monospace)', value: '"Courier New", monospace' },
];

export const SHAPE_CATEGORIES: {
  id: 'basic' | 'polygons' | 'diagrams';
  label: string;
}[] = [
  { id: 'basic', label: 'أشكال وخطوط أساسية' },
  { id: 'polygons', label: 'مثلثات ومضلعات' },
  { id: 'diagrams', label: 'مجسمات ومخططات ورياضيات' },
];

export const SHAPES_CATALOG: ShapeDefinition[] = [
  // Basic
  { type: 'square', label: 'مربع', category: 'basic' },
  { type: 'rectangle', label: 'مستطيل', category: 'basic' },
  { type: 'rounded_rect', label: 'مستطيل مدوّر', category: 'basic' },
  { type: 'circle', label: 'دائرة', category: 'basic' },
  { type: 'ellipse', label: 'بيضاوي', category: 'basic' },
  { type: 'line', label: 'خط مستقيم', category: 'basic' },
  { type: 'dashed_line', label: 'خط متقطع', category: 'basic' },
  { type: 'double_line', label: 'خط مزدوج', category: 'basic' },
  { type: 'arrow', label: 'سهم', category: 'basic' },
  { type: 'double_arrow', label: 'سهم مزدوج', category: 'basic' },
  { type: 'curved_arrow', label: 'سهم منحني', category: 'basic' },
  // Triangles & Polygons
  { type: 'triangle', label: 'مثلث متساوي', category: 'polygons' },
  { type: 'right_triangle', label: 'مثلث قائم', category: 'polygons' },
  { type: 'diamond', label: 'معين', category: 'polygons' },
  { type: 'parallelogram', label: 'متوازي أضلاع', category: 'polygons' },
  { type: 'trapezoid', label: 'شبه منحرف', category: 'polygons' },
  { type: 'pentagon', label: 'خماسي', category: 'polygons' },
  { type: 'hexagon', label: 'سداسي', category: 'polygons' },
  { type: 'octagon', label: 'ثماني', category: 'polygons' },
  { type: 'star5', label: 'نجمة خماسية', category: 'polygons' },
  { type: 'star6', label: 'نجمة سداسية', category: 'polygons' },
  { type: 'cross', label: 'علامة زائد', category: 'polygons' },
  // Diagrams, 3D & Math
  { type: 'cube3d', label: 'مكعب', category: 'diagrams' },
  { type: 'cylinder3d', label: 'أسطوانة', category: 'diagrams' },
  { type: 'pyramid3d', label: 'هرم', category: 'diagrams' },
  { type: 'cone3d', label: 'مخروط', category: 'diagrams' },
  { type: 'speech_bubble', label: 'فقاعة كلام', category: 'diagrams' },
  { type: 'cloud', label: 'سحابة', category: 'diagrams' },
  { type: 'heart', label: 'قلب', category: 'diagrams' },
  { type: 'bracket_right', label: 'قوس تجميع', category: 'diagrams' },
  { type: 'right_angle', label: 'زاوية قائمة', category: 'diagrams' },
  { type: 'axes', label: 'محاور إحداثية', category: 'diagrams' },
  { type: 'number_line', label: 'خط أعداد', category: 'diagrams' },
];
