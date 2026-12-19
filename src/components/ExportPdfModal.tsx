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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={() => !exporting && onClose()}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#E2E5EA] bg-white shadow-2xl dark:border-[#263042] dark:bg-[#161C27]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E5EA] px-6 py-4 dark:border-[#263042]">
          <h2 className="text-lg font-semibold text-[#171C26] dark:text-[#E8ECF3]">تصدير الكتاب بصيغة PDF</h2>
          {!exporting && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-white"
              aria-label="إغلاق"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="space-y-5 p-6">
          <div className="flex items-center gap-3.5">
            <div
              className="h-14 w-11 shrink-0 rounded-l-md rounded-r-sm shadow-sm"
              style={{ backgroundColor: book.color }}
            />
            <div className="min-w-0">
              <div className="truncate font-display text-lg font-bold text-[#171C26] dark:text-[#E8ECF3]">
                {book.title}
              </div>
              <div className="text-xs text-[#5B6472] dark:text-[#98A4B8] tabular-nums">
                {formatPageCount(book.pages.length)}
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#E2E5EA] bg-[#F5F6F8]/60 p-3.5 dark:border-[#263042] dark:bg-[#1D2533]">
            <input
              type="checkbox"
              checked={includeCover}
              onChange={(e) => setIncludeCover(e.target.checked)}
              disabled={exporting}
              className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#1E40AF] focus:ring-[#1E40AF]"
            />
            <div>
              <div className="text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">تضمين غلاف الكتاب</div>
              <div className="mt-0.5 text-xs text-[#5B6472] dark:text-[#98A4B8]">
                إضافة صفحة غلاف أنيقة تحمل صورة الغلاف وعنوان الكتاب في بداية الملف.
              </div>
            </div>
          </label>

          <div>
            <div className="mb-2 text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">جودة التصدير</div>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F5F6F8] p-1 dark:bg-[#0F131A]">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setQuality('standard')}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  quality === 'standard'
                    ? 'bg-white text-[#171C26] shadow-sm dark:bg-[#1F2736] dark:text-white'
                    : 'text-[#5B6472] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:text-white'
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
                    ? 'bg-white text-[#171C26] shadow-sm dark:bg-[#1F2736] dark:text-white'
                    : 'text-[#5B6472] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:text-white'
                }`}
              >
                عالية (للطباعة)
              </button>
            </div>
          </div>

          {exporting && (
            <div className="space-y-2 rounded-xl bg-[#F5F6F8] p-3.5 dark:bg-[#1D2533]">
              <div className="flex items-center justify-between text-xs font-medium text-[#171C26] dark:text-[#E8ECF3]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E40AF] dark:text-[#60A5FA]" />
                  {progress.label || 'جارٍ التصدير...'}
                </span>
                <span className="tabular-nums">{percent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E5EA] dark:bg-[#263042]">
                <div
                  className="h-full rounded-full bg-[#1E40AF] transition-all duration-200 dark:bg-[#60A5FA]"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          )}

          {error && <p className="text-xs text-[#DC2626] dark:text-[#F87171]">{error}</p>}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={exporting}
              className="rounded-lg border border-[#E2E5EA] bg-white px-4 py-2 text-sm font-medium text-[#171C26] transition-colors hover:bg-[#F5F6F8] disabled:opacity-50 dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#E8ECF3] dark:hover:bg-[#263042] whitespace-nowrap shrink-0"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1E40AF] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] whitespace-nowrap shrink-0"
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
