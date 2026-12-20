import { useState } from 'react';
import { FileDown, Loader2, X } from 'lucide-react';
import type { Book } from '../types/book';
import { formatPageCount } from '../lib/db';
import { exportBookToPdf } from '../lib/pdfService';

interface ExportPdfModalProps {
  book: Book | null;
  onClose: () => void;
}

export function ExportPdfModal({ book, onClose }: ExportPdfModalProps) {
  const [includeCover, setIncludeCover] = useState(true);
  const [quality, setQuality] = useState<'standard' | 'high'>('high');
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 1, label: '' });
  const [error, setError] = useState('');

  if (!book) return null;

  const handleExport = async () => {
    if (book.pages.length === 0 && !includeCover) {
      setError('لا توجد صفحات لتصديرها.');
      return;
    }
    setExporting(true);
    setError('');
    try {
      await exportBookToPdf(
        book,
        {
          includeCover,
          scale: quality === 'high' ? 2.2 : 1.5,
        },
        (current, total, label) => {
          setProgress({ current, total: Math.max(1, total), label });
        }
      );
      onClose();
    } catch {
      setError('حدث خطأ أثناء إنشاء ملف PDF. يرجى المحاولة مرة أخرى.');
    } finally {
      setExporting(false);
    }
  };

  const percent = Math.round((progress.current / progress.total) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0E14]/60 p-4"
      onClick={() => !exporting && onClose()}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E4DDD0] bg-[#FFFEFC] shadow-2xl dark:border-[#252C3B] dark:bg-[#121620]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full gold-rule" />
        <div className="flex items-center justify-between border-b border-[#E4DDD0] px-6 py-4 dark:border-[#252C3B]">
          <h2 className="font-display text-xl font-bold text-[#141923] dark:text-[#F3EFE7]">تصدير الكتاب بصيغة PDF</h2>
          {!exporting && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#626975] transition-colors hover:bg-[#F6F3EC] hover:text-[#141923] dark:text-[#949EAE] dark:hover:bg-[#1A2130] dark:hover:text-white"
              aria-label="إغلاق"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="space-y-5 p-6">
          <div className="flex items-center gap-3.5">
            <div
              className="h-14 w-11 shrink-0 rounded-l-md rounded-r-sm shadow-sm ring-1 ring-[#B08A4F]/30"
              style={{ backgroundColor: book.color }}
            />
            <div className="min-w-0">
              <div className="truncate font-display text-lg font-bold text-[#141923] dark:text-[#F3EFE7]">
                {book.title}
              </div>
              <div className="text-xs text-[#626975] dark:text-[#949EAE] tabular-nums">
                {formatPageCount(book.pages.length)}
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E4DDD0] bg-[#F6F3EC]/70 p-3.5 dark:border-[#252C3B] dark:bg-[#171C28]">
            <input
              type="checkbox"
              checked={includeCover}
              onChange={(e) => setIncludeCover(e.target.checked)}
              disabled={exporting}
              className="mt-0.5 h-4 w-4 rounded border-[#CFC6B6] text-[#142544] accent-[#142544] dark:accent-[#D4B47C]"
            />
            <div>
              <div className="text-sm font-medium text-[#141923] dark:text-[#F3EFE7]">تضمين غلاف الكتاب</div>
              <div className="mt-0.5 text-xs text-[#626975] dark:text-[#949EAE]">
                إضافة صفحة غلاف أنيقة تحمل صورة الغلاف وعنوان الكتاب في بداية الملف.
              </div>
            </div>
          </label>

          <div>
            <div className="mb-2 text-sm font-medium text-[#141923] dark:text-[#F3EFE7]">جودة التصدير</div>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F6F3EC] p-1 dark:bg-[#0B0E14]">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setQuality('standard')}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  quality === 'standard'
                    ? 'bg-white text-[#141923] shadow-sm dark:bg-[#1A2130] dark:text-[#F3EFE7]'
                    : 'text-[#626975] hover:text-[#141923] dark:text-[#949EAE] dark:hover:text-white'
                }`}
              >
                قياسية (حجم أصغر)
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => setQuality('high')}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  quality === 'high'
                    ? 'bg-white text-[#141923] shadow-sm dark:bg-[#1A2130] dark:text-[#F3EFE7]'
                    : 'text-[#626975] hover:text-[#141923] dark:text-[#949EAE] dark:hover:text-white'
                }`}
              >
                عالية (للطباعة)
              </button>
            </div>
          </div>

          {exporting && (
            <div className="space-y-2 rounded-xl bg-[#F6F3EC] p-3.5 dark:bg-[#171C28]">
              <div className="flex items-center justify-between text-xs font-medium text-[#141923] dark:text-[#F3EFE7]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B08A4F] dark:text-[#D4B47C]" />
                  {progress.label || 'جارٍ التصدير...'}
                </span>
                <span className="tabular-nums">{percent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4DDD0] dark:bg-[#252C3B]">
                <div
                  className="h-full rounded-full bg-[#142544] transition-all duration-200 dark:bg-[#D4B47C]"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          )}

          {error && <p className="text-xs text-[#B91C1C] dark:text-[#F87171]">{error}</p>}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={exporting}
              className="rounded-xl border border-[#E4DDD0] bg-white px-4 py-2 text-sm font-medium text-[#141923] transition-colors hover:bg-[#F6F3EC] disabled:opacity-50 dark:border-[#252C3B] dark:bg-[#1A2130] dark:text-[#F3EFE7] dark:hover:bg-[#232B3E] whitespace-nowrap shrink-0"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#142544] px-5 py-2 text-sm font-semibold text-[#F3EFE7] transition-colors hover:bg-[#1C3461] disabled:opacity-60 dark:bg-[#D4B47C] dark:text-[#0B0E14] dark:hover:bg-[#E0C38E] whitespace-nowrap shrink-0"
            >
              <FileDown className="h-4 w-4" />
              {exporting ? 'جارٍ التصدير...' : 'تنزيل PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
