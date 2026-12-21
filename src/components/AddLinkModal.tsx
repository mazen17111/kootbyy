import React, { useEffect, useState } from 'react';
import { ClipboardPaste, Link2, Loader2, X } from 'lucide-react';

interface AddLinkModalProps {
  open: boolean;
  onClose: () => void;
  onImportFromUrl: (url: string, customTitle?: string) => Promise<void>;
}

export function AddLinkModal({ open, onClose, onImportFromUrl }: AddLinkModalProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setUrl('');
      setTitle('');
      setError(null);
      setLoading(false);
    }
  }, [open]);

  if (!open) return null;

  const handlePasteUrl = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setError(null);
      }
    } catch {
      setError('استخدم Ctrl+V للصق الرابط داخل الحقل.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = url.trim();
    if (!clean) {
      setError('يرجى إدخال رابط ملف PDF أو صورة.');
      return;
    }
    if (!/^https?:\/\//i.test(clean)) {
      setError('يجب أن يبدأ الرابط بـ https:// أو http://');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onImportFromUrl(clean, title.trim() || undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الملف من هذا الرابط.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0E14]/65 p-4"
      onClick={() => !loading && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="الكتابة على رابط"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#E4DDD0] bg-[#FFFEFC] shadow-2xl dark:border-[#232A38] dark:bg-[#121620]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full gold-rule" />

        <div className="flex items-start justify-between gap-4 border-b border-[#E4DDD0] px-6 py-4 dark:border-[#232A38]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#142544] text-[#D4B47C] dark:bg-[#D4B47C]/15">
              <Link2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-[#142544] dark:text-[#F2EFE8]">
                الكتابة على رابط ملف
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7280] dark:text-[#9FA8BA]">
                أدخل رابط PDF أو صورة وسيُحفظ في منصتك للرجوع إليه والكتابة عليه في أي وقت.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#6B7280] transition-colors hover:bg-[#F3EFE6] hover:text-[#142544] disabled:opacity-40 dark:text-[#9FA8BA] dark:hover:bg-[#1B2230]"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label
              htmlFor="kutubi-file-url"
              className="mb-1.5 block text-xs font-semibold text-[#141A24] dark:text-[#F2EFE8]"
            >
              رابط الملف (PDF أو صورة)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="kutubi-file-url"
                type="url"
                dir="ltr"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError(null);
                }}
                placeholder="https://example.com/lesson.pdf"
                autoFocus
                disabled={loading}
                className="flex-1 rounded-xl border border-[#E4DDD0] bg-[#FAF8F3] px-3.5 py-2.5 text-sm text-[#141A24] placeholder:text-[#9A9080] focus:border-[#B08A4F] focus:outline-none focus:ring-2 focus:ring-[#B08A4F]/15 dark:border-[#2A3242] dark:bg-[#0E121A] dark:text-[#F2EFE8] dark:focus:border-[#D4B47C]"
              />
              <button
                type="button"
                disabled={loading}
                onClick={handlePasteUrl}
                title="لصق الرابط"
                className="inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-[#E4DDD0] bg-[#FFFEFC] px-3 text-xs font-medium text-[#5D6574] transition-colors hover:border-[#B08A4F] hover:text-[#142544] disabled:opacity-40 dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#9FA8BA] dark:hover:border-[#D4B47C]/60"
              >
                <ClipboardPaste className="h-4 w-4" />
                لصق
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#6B7280] dark:text-[#9FA8BA]">
              يدعم الروابط المباشرة لملفات PDF والصور، كما يدعم روابط المشاركة العامة من Google Drive وDropbox وGitHub.
            </p>
          </div>

          <div>
            <label
              htmlFor="kutubi-file-title"
              className="mb-1.5 block text-xs font-semibold text-[#141A24] dark:text-[#F2EFE8]"
            >
              اسم اختياري في مكتبتك
            </label>
            <input
              id="kutubi-file-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: ملخص الرياضيات — الفصل الثاني"
              disabled={loading}
              className="w-full rounded-xl border border-[#E4DDD0] bg-[#FAF8F3] px-3.5 py-2.5 text-sm text-[#141A24] placeholder:text-[#9A9080] focus:border-[#B08A4F] focus:outline-none focus:ring-2 focus:ring-[#B08A4F]/15 dark:border-[#2A3242] dark:bg-[#0E121A] dark:text-[#F2EFE8] dark:focus:border-[#D4B47C]"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="rounded-xl border border-[#E4DDD0] bg-[#FFFEFC] px-4 py-2 text-xs font-medium text-[#5D6574] transition-colors hover:bg-[#F3EFE6] disabled:opacity-40 dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#9FA8BA]"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-[#142544] px-5 py-2 text-xs font-semibold text-[#FAF7F0] transition-colors hover:bg-[#1D3561] disabled:opacity-60 dark:bg-[#D4B47C] dark:text-[#0F131C] dark:hover:bg-[#E1C592]"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  جارٍ التحميل والفتح...
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" />
                  فتح وحفظ للكتابة
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
