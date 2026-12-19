import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Trash2, X } from 'lucide-react';
import type { Book } from '../types/book';
import { BOOK_COLORS, PRESET_COVERS } from '../lib/constants';
import { readFileAsDataUrl } from '../lib/pdfService';

interface BookModalProps {
  open: boolean;
  editingBook?: Book | null;
  onClose: () => void;
  onSave: (data: {
    title: string;
    subtitle: string;
    color: string;
    coverImage?: string;
    useFirstImageAsCover: boolean;
  }) => void;
}

export function BookModal({ open, editingBook, onClose, onSave }: BookModalProps) {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [color, setColor] = useState(BOOK_COLORS[0].hex);
  const [coverImage, setCoverImage] = useState<string | undefined>(undefined);
  const [useFirstImageAsCover, setUseFirstImageAsCover] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (editingBook) {
      setTitle(editingBook.title);
      setSubtitle(editingBook.subtitle || '');
      setColor(editingBook.color);
      setCoverImage(editingBook.coverImage);
      setUseFirstImageAsCover(editingBook.useFirstImageAsCover);
    } else {
      setTitle('');
      setSubtitle('');
      setColor(BOOK_COLORS[0].hex);
      setCoverImage(PRESET_COVERS[0].url);
      setUseFirstImageAsCover(false);
    }
    setError('');
  }, [open, editingBook]);

  if (!open) return null;

  const firstBookImage = editingBook?.pages.find((p) => Boolean(p.backgroundImage))?.backgroundImage;
  const previewImage =
    useFirstImageAsCover && firstBookImage ? firstBookImage : coverImage;

  const handleUploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setCoverImage(dataUrl);
      setUseFirstImageAsCover(false);
    } catch {
      setError('تعذّر قراءة الصورة المختارة.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('يرجى كتابة عنوان للكتاب.');
      return;
    }
    onSave({
      title: trimmed,
      subtitle: subtitle.trim(),
      color,
      coverImage,
      useFirstImageAsCover,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#E2E5EA] bg-white shadow-2xl dark:border-[#263042] dark:bg-[#161C27]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E5EA] px-6 py-4 dark:border-[#263042]">
          <h2 className="text-lg font-semibold text-[#171C26] dark:text-[#E8ECF3]">
            {editingBook ? 'تعديل بيانات الكتاب' : 'إنشاء كتاب جديد'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
          {/* Live Cover Preview */}
          <div className="flex flex-col items-center justify-start md:col-span-5">
            <div
              className="relative aspect-[3/4] w-full max-w-[230px] overflow-hidden rounded-l-xl rounded-r-sm book-cover-shadow transition-colors duration-200"
              style={{ backgroundColor: color }}
            >
              {previewImage ? (
                <>
                  <img
                    src={previewImage}
                    alt={title || 'معاينة غلاف الكتاب'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                </>
              ) : (
                <div className="absolute inset-4 rounded-sm border border-white/25" />
              )}

              {/* Subtle spine shadow on the right (RTL book binding!) */}
              <div className="pointer-events-none absolute inset-y-0 right-0 w-3 bg-gradient-to-l from-black/30 to-transparent" />

              <div className="absolute inset-x-0 bottom-0 p-5 text-right text-white">
                <h3 className="font-display text-2xl font-bold leading-snug break-words">
                  {title.trim() || 'عنوان الكتاب'}
                </h3>
                {subtitle.trim() && (
                  <p className="mt-1 line-clamp-2 text-xs text-white/85">{subtitle.trim()}</p>
                )}
              </div>
            </div>
            <p className="mt-3 text-center text-xs text-[#5B6472] dark:text-[#98A4B8]">
              {useFirstImageAsCover
                ? firstBookImage
                  ? 'يعرض أول صورة مضافة داخل الكتاب كغلاف'
                  : 'سيُعتمد أول ملف صورة تضيفه داخل الكتاب كغلاف تلقائي'
                : previewImage
                  ? 'معاينة الغلاف المختار'
                  : 'غلاف بلون التجليد الكلاسيكي'}
            </p>
          </div>

          {/* Form Fields */}
          <div className="flex flex-col gap-5 md:col-span-7">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">
                عنوان الكتاب
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError('');
                }}
                placeholder="مثال: مذكرات الفيزياء، أفكار الرسم، مشروع..."
                className="w-full rounded-lg border border-[#E2E5EA] bg-white px-3.5 py-2.5 text-sm text-[#171C26] placeholder:text-[#94A3B8] focus:border-[#1E40AF] focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/15 dark:border-[#263042] dark:bg-[#0F131A] dark:text-[#E8ECF3] dark:focus:border-[#60A5FA]"
                autoFocus
              />
              {error && <p className="mt-1.5 text-xs text-[#DC2626] dark:text-[#F87171]">{error}</p>}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">
                وصف قصير <span className="text-xs font-normal text-[#5B6472] dark:text-[#98A4B8]">(اختياري)</span>
              </label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="مثال: الفصل الأول · ملخصات وتمارين"
                className="w-full rounded-lg border border-[#E2E5EA] bg-white px-3.5 py-2.5 text-sm text-[#171C26] placeholder:text-[#94A3B8] focus:border-[#1E40AF] focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/15 dark:border-[#263042] dark:bg-[#0F131A] dark:text-[#E8ECF3] dark:focus:border-[#60A5FA]"
              />
            </div>

            {/* Book Color Picker */}
            <div>
              <label className="mb-2 block text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">
                لون الكتاب
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {BOOK_COLORS.map((c) => {
                  const selected = color.toLowerCase() === c.hex.toLowerCase();
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setColor(c.hex)}
                      title={c.name}
                      className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-transform hover:scale-110 ${
                        selected
                          ? 'ring-2 ring-[#171C26] ring-offset-2 dark:ring-white dark:ring-offset-[#161C27]'
                          : 'ring-1 ring-black/10 dark:ring-white/20'
                      }`}
                      style={{ backgroundColor: c.hex }}
                      aria-label={c.name}
                    >
                      {selected && <Check className="h-4 w-4 text-white" />}
                    </button>
                  );
                })}
                <label
                  title="اختيار لون مخصص"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-[#94A3B8] text-[10px] font-medium text-[#5B6472] hover:border-[#171C26] dark:hover:border-white"
                >
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-10 w-10 cursor-pointer border-0 bg-transparent p-0"
                    aria-label="اختيار لون مخصص"
                  />
                </label>
              </div>
            </div>

            {/* First Image as Cover Option */}
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E2E5EA] bg-[#F5F6F8]/70 p-3.5 transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:hover:bg-[#242F42]">
              <input
                type="checkbox"
                checked={useFirstImageAsCover}
                onChange={(e) => setUseFirstImageAsCover(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#1E40AF] focus:ring-[#1E40AF]"
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">
                  استخدام أول صورة في الكتاب كغلاف تلقائي
                </div>
                <div className="mt-0.5 text-xs text-[#5B6472] dark:text-[#98A4B8]">
                  عند تفعيل هذا الخيار ستظهر أول صورة تضيفها داخل الكتاب كصورة الغلاف الرئيسية له.
                </div>
              </div>
            </label>

            {/* Cover Image Controls */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">صورة الغلاف</label>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadCover}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#263042] whitespace-nowrap shrink-0"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    رفع صورة
                  </button>
                  {coverImage && (
                    <button
                      type="button"
                      onClick={() => {
                        setCoverImage(undefined);
                        setUseFirstImageAsCover(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-[#5B6472] transition-colors hover:bg-red-50 hover:text-[#DC2626] dark:text-[#98A4B8] dark:hover:bg-red-950/40 dark:hover:text-[#F87171] whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      بدون صورة
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                {PRESET_COVERS.map((preset) => {
                  const active = !useFirstImageAsCover && coverImage === preset.url;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setCoverImage(preset.url);
                        setColor(preset.suggestedColor);
                        setUseFirstImageAsCover(false);
                      }}
                      className={`group relative aspect-[3/4] overflow-hidden rounded-lg border-2 transition-all ${
                        active
                          ? 'border-[#1E40AF] ring-2 ring-[#1E40AF]/20'
                          : 'border-transparent hover:border-[#CBD5E1]'
                      }`}
                      title={preset.label}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      {active && (
                        <div className="absolute inset-0 flex items-center justify-center bg-[#1E40AF]/30">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1E40AF] text-white shadow">
                            <Check className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-2 flex items-center justify-end gap-2.5 border-t border-[#E2E5EA] pt-4 dark:border-[#263042]">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E2E5EA] bg-white px-4 py-2 text-sm font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#263042] whitespace-nowrap shrink-0"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#1E40AF] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] whitespace-nowrap shrink-0"
              >
                {editingBook ? 'حفظ التغييرات' : 'إنشاء الكتاب'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
