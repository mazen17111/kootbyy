import { useMemo, useState } from 'react';
import { LayoutGrid, List, Search, X } from 'lucide-react';
import type { ShapeType } from '../types/book';
import { SHAPE_CATEGORIES, SHAPES_CATALOG } from '../lib/constants';
import { getShapePreviewSVG } from '../lib/shapeRenderer';

interface ShapePickerMenuProps {
  selectedShape: ShapeType;
  onSelectShape: (shape: ShapeType) => void;
  onClose: () => void;
}

export function ShapePickerMenu({
  selectedShape,
  onSelectShape,
  onClose,
}: ShapePickerMenuProps) {
  const [activeCategory, setActiveCategory] = useState<'all' | 'basic' | 'polygons' | 'diagrams'>('all');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  const trimmedQuery = query.trim().toLowerCase();

  const filteredShapes = useMemo(() => {
    return SHAPES_CATALOG.filter((s) => {
      const catMatch = activeCategory === 'all' || s.category === activeCategory;
      const queryMatch = !trimmedQuery || s.label.toLowerCase().includes(trimmedQuery);
      return catMatch && queryMatch;
    });
  }, [activeCategory, trimmedQuery]);

  const categoriesToRender = useMemo(() => {
    if (activeCategory !== 'all') {
      return SHAPE_CATEGORIES.filter((c) => c.id === activeCategory);
    }
    return SHAPE_CATEGORIES;
  }, [activeCategory]);

  return (
    <div
      className="w-[min(92vw,390px)] max-h-[70vh] flex flex-col overflow-hidden rounded-2xl border border-[#E2E5EA] bg-white shadow-2xl dark:border-[#263042] dark:bg-[#161C27]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-[#E2E5EA] px-4 py-3 dark:border-[#263042]">
        <div>
          <h3 className="text-sm font-semibold text-[#171C26] dark:text-[#E8ECF3]">قائمة الأشكال الهندسية</h3>
          <p className="text-[11px] text-[#5B6472] dark:text-[#98A4B8]">
            اختر أي شكل ثم اسحب على الصفحة لرسمه
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`rounded-lg p-1.5 transition-colors ${
              viewMode === 'list'
                ? 'bg-[#1E40AF]/10 text-[#1E40AF] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
                : 'text-[#5B6472] hover:bg-[#F5F6F8] dark:text-[#98A4B8] dark:hover:bg-[#1F2736]'
            }`}
            title="عرض كقائمة"
            aria-label="عرض كقائمة"
          >
            <List className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`rounded-lg p-1.5 transition-colors ${
              viewMode === 'grid'
                ? 'bg-[#1E40AF]/10 text-[#1E40AF] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
                : 'text-[#5B6472] hover:bg-[#F5F6F8] dark:text-[#98A4B8] dark:hover:bg-[#1F2736]'
            }`}
            title="عرض كشبكة"
            aria-label="عرض كشبكة"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live Search */}
      <div className="border-b border-[#E2E5EA] px-3.5 py-2.5 dark:border-[#263042]">
        <div className="relative">
          <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث عن شكل... مثلث، مربع، أسطوانة، سهم..."
            className="w-full rounded-lg border border-[#E2E5EA] bg-[#F5F6F8]/60 py-1.5 pr-8 pl-3 text-xs text-[#171C26] placeholder:text-[#94A3B8] focus:border-[#1E40AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/15 dark:border-[#263042] dark:bg-[#0F131A] dark:text-[#E8ECF3] dark:focus:border-[#60A5FA] dark:focus:bg-[#0F131A]"
            autoFocus
          />
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1 border-b border-[#E2E5EA] bg-[#F5F6F8]/60 p-2 overflow-x-auto dark:border-[#263042] dark:bg-[#111620]">
        <button
          type="button"
          onClick={() => setActiveCategory('all')}
          className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            activeCategory === 'all'
              ? 'bg-white text-[#1E40AF] shadow-sm dark:bg-[#1F2736] dark:text-[#93C5FD]'
              : 'text-[#5B6472] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:text-white'
          }`}
        >
          الكل ({SHAPES_CATALOG.length})
        </button>
        {SHAPE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setActiveCategory(cat.id)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeCategory === cat.id
                ? 'bg-white text-[#1E40AF] shadow-sm dark:bg-[#1F2736] dark:text-[#93C5FD]'
                : 'text-[#5B6472] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:text-white'
            }`}
          >
            {cat.id === 'basic'
              ? 'أساسية'
              : cat.id === 'polygons'
                ? 'مثلثات ومضلعات'
                : 'مجسمات ومخططات'}
          </button>
        ))}
      </div>

      {/* Shapes List or Grid */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {filteredShapes.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#5B6472] dark:text-[#98A4B8]">
            لا توجد أشكال مطابقة للبحث &quot;{query}&quot;
          </p>
        ) : (
          categoriesToRender.map((category) => {
            const items = filteredShapes.filter((s) => s.category === category.id);
            if (items.length === 0) return null;
            return (
              <div key={category.id}>
                <h4 className="mb-2 px-1 text-xs font-semibold text-[#5B6472] dark:text-[#98A4B8]">
                  {category.label}
                </h4>
                {viewMode === 'list' ? (
                  <div className="space-y-1">
                    {items.map((shape) => {
                      const isSelected = selectedShape === shape.type;
                      return (
                        <button
                          key={shape.type}
                          type="button"
                          onClick={() => {
                            onSelectShape(shape.type);
                            onClose();
                          }}
                          className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-right transition-all ${
                            isSelected
                              ? 'border-[#1E40AF] bg-[#1E40AF]/8 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
                              : 'border-transparent bg-[#F5F6F8]/60 text-[#171C26] hover:border-[#CBD5E1] hover:bg-white dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:border-[#3B4A66] dark:hover:bg-[#242F42]'
                          }`}
                        >
                          <svg
                            viewBox="0 0 32 32"
                            className="h-6 w-6 shrink-0"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            dangerouslySetInnerHTML={{ __html: getShapePreviewSVG(shape.type) }}
                          />
                          <span className="text-sm font-medium">{shape.label}</span>
                          {isSelected && (
                            <span className="mr-auto text-[11px] font-semibold">محدد</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-1.5">
                    {items.map((shape) => {
                      const isSelected = selectedShape === shape.type;
                      return (
                        <button
                          key={shape.type}
                          type="button"
                          onClick={() => {
                            onSelectShape(shape.type);
                            onClose();
                          }}
                          className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2 transition-all ${
                            isSelected
                              ? 'border-[#1E40AF] bg-[#1E40AF]/8 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#3B82F6]/20 dark:text-[#93C5FD]'
                              : 'border-transparent bg-[#F5F6F8]/70 text-[#171C26] hover:border-[#CBD5E1] hover:bg-white dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:border-[#3B4A66] dark:hover:bg-[#242F42]'
                          }`}
                          title={shape.label}
                        >
                          <svg
                            viewBox="0 0 32 32"
                            className="h-7 w-7"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            dangerouslySetInnerHTML={{ __html: getShapePreviewSVG(shape.type) }}
                          />
                          <span className="w-full truncate text-center text-[10px] font-medium leading-tight">
                            {shape.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
