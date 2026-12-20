import { BookOpen, Check, Moon, Rows3, Sun, X } from 'lucide-react';
import type { AppSettings, PageViewMode, ThemeMode } from '../types/book';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ open, settings, onChange, onClose }: SettingsModalProps) {
  if (!open) return null;

  const setTheme = (theme: ThemeMode) => onChange({ ...settings, theme });
  const setPageViewMode = (pageViewMode: PageViewMode) =>
    onChange({ ...settings, pageViewMode });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0E14]/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="الإعدادات"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E4DDD0] bg-[#FFFEFC] shadow-2xl dark:border-[#252C3B] dark:bg-[#121620]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full gold-rule" />
        <div className="flex items-center justify-between border-b border-[#E4DDD0] px-6 py-4 dark:border-[#252C3B]">
          <h2 className="font-display text-xl font-bold text-[#141923] dark:text-[#F3EFE7]">
            الإعدادات
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#626975] transition-colors hover:bg-[#F6F3EC] hover:text-[#141923] dark:text-[#949EAE] dark:hover:bg-[#1A2130] dark:hover:text-[#F3EFE7]"
            aria-label="إغلاق"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          {/* Theme Selection */}
          <div>
            <h3 className="mb-1 text-sm font-semibold text-[#141923] dark:text-[#F3EFE7]">
              مظهر التطبيق
            </h3>
            <p className="mb-3 text-xs text-[#626975] dark:text-[#949EAE]">
              اختر الوضع المريح لعينيك أثناء القراءة والكتابة.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 p-4 transition-colors ${
                  settings.theme === 'light'
                    ? 'border-[#142544] bg-[#F6F3EC] text-[#142544] dark:border-[#D4B47C] dark:bg-[#1A2130] dark:text-[#D4B47C]'
                    : 'border-[#E4DDD0] bg-[#FAF8F3] text-[#141923] hover:border-[#B08A4F] dark:border-[#252C3B] dark:bg-[#171C28] dark:text-[#C5CCD9]'
                }`}
              >
                {settings.theme === 'light' && (
                  <span className="absolute left-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#142544] text-[#D4B47C] dark:bg-[#D4B47C] dark:text-[#0B0E14]">
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <Sun className="h-6 w-6" />
                <span className="text-sm font-medium">وضع فاتح</span>
              </button>

              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 p-4 transition-colors ${
                  settings.theme === 'dark'
                    ? 'border-[#142544] bg-[#F6F3EC] text-[#142544] dark:border-[#D4B47C] dark:bg-[#1A2130] dark:text-[#D4B47C]'
                    : 'border-[#E4DDD0] bg-[#FAF8F3] text-[#141923] hover:border-[#B08A4F] dark:border-[#252C3B] dark:bg-[#171C28] dark:text-[#C5CCD9]'
                }`}
              >
                {settings.theme === 'dark' && (
                  <span className="absolute left-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#142544] text-[#D4B47C] dark:bg-[#D4B47C] dark:text-[#0B0E14]">
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <Moon className="h-6 w-6" />
                <span className="text-sm font-medium">وضع داكن</span>
              </button>
            </div>
          </div>

          {/* Page Display Mode */}
          <div className="border-t border-[#E4DDD0] pt-5 dark:border-[#252C3B]">
            <h3 className="mb-1 text-sm font-semibold text-[#141923] dark:text-[#F3EFE7]">
              طريقة عرض الصفحات داخل الكتاب
            </h3>
            <p className="mb-3 text-xs text-[#626975] dark:text-[#949EAE]">
              حدّد كيف تتنقل بين صفحات الكتاب أثناء التصفّح أو الكتابة.
            </p>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setPageViewMode('continuous')}
                className={`flex w-full items-start gap-3.5 rounded-xl border-2 p-3.5 text-right transition-colors ${
                  settings.pageViewMode === 'continuous'
                    ? 'border-[#142544] bg-[#F6F3EC] dark:border-[#D4B47C] dark:bg-[#1A2130]'
                    : 'border-[#E4DDD0] bg-[#FAF8F3] hover:border-[#B08A4F] dark:border-[#252C3B] dark:bg-[#171C28]'
                }`}
              >
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    settings.pageViewMode === 'continuous'
                      ? 'bg-[#142544] text-[#D4B47C] dark:bg-[#D4B47C] dark:text-[#0B0E14]'
                      : 'bg-white text-[#626975] dark:bg-[#121620] dark:text-[#949EAE]'
                  }`}
                >
                  <Rows3 className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#141923] dark:text-[#F3EFE7]">
                      الصفحات تحت بعض (تمرير متصل فائق السرعة)
                    </span>
                    {settings.pageViewMode === 'continuous' && (
                      <Check className="h-4 w-4 shrink-0 text-[#142544] dark:text-[#D4B47C]" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[#626975] dark:text-[#949EAE]">
                    جميع الصفحات تظهر متتالية عموديًا بتمرير سلس وسريع جدًا.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPageViewMode('single')}
                className={`flex w-full items-start gap-3.5 rounded-xl border-2 p-3.5 text-right transition-colors ${
                  settings.pageViewMode === 'single'
                    ? 'border-[#142544] bg-[#F6F3EC] dark:border-[#D4B47C] dark:bg-[#1A2130]'
                    : 'border-[#E4DDD0] bg-[#FAF8F3] hover:border-[#B08A4F] dark:border-[#252C3B] dark:bg-[#171C28]'
                }`}
              >
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    settings.pageViewMode === 'single'
                      ? 'bg-[#142544] text-[#D4B47C] dark:bg-[#D4B47C] dark:text-[#0B0E14]'
                      : 'bg-white text-[#626975] dark:bg-[#121620] dark:text-[#949EAE]'
                  }`}
                >
                  <BookOpen className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#141923] dark:text-[#F3EFE7]">
                      صفحة واحدة مع زر التالي والسابق
                    </span>
                    {settings.pageViewMode === 'single' && (
                      <Check className="h-4 w-4 shrink-0 text-[#142544] dark:text-[#D4B47C]" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[#626975] dark:text-[#949EAE]">
                    عرض صفحة واحدة بتركيز كامل مع أزرار انتقال واضحة.
                  </p>
                </div>
              </button>
            </div>
          </div>

          <div className="flex justify-end border-t border-[#E4DDD0] pt-4 dark:border-[#252C3B]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[#142544] px-6 py-2 text-sm font-semibold text-[#F3EFE7] transition-colors hover:bg-[#1C3461] dark:bg-[#D4B47C] dark:text-[#0B0E14] dark:hover:bg-[#E0C38E]"
            >
              تم
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
