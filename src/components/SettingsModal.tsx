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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="الإعدادات"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E2E5EA] bg-white shadow-2xl dark:border-[#263042] dark:bg-[#161C27]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E5EA] px-6 py-4 dark:border-[#263042]">
          <h2 className="text-lg font-semibold text-[#171C26] dark:text-[#E8ECF3]">
            الإعدادات
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          {/* Theme Selection */}
          <div>
            <h3 className="mb-1 text-sm font-semibold text-[#171C26] dark:text-[#E8ECF3]">
              مظهر التطبيق
            </h3>
            <p className="mb-3 text-xs text-[#5B6472] dark:text-[#98A4B8]">
              اختر الوضع المريح لعينيك أثناء القراءة والكتابة.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 p-4 transition-all ${
                  settings.theme === 'light'
                    ? 'border-[#1E40AF] bg-[#1E40AF]/6 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#1E40AF]/20 dark:text-[#93C5FD]'
                    : 'border-[#E2E5EA] bg-[#F5F6F8]/60 text-[#171C26] hover:border-[#CBD5E1] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#C5CFDF] dark:hover:border-[#3B4A66]'
                }`}
              >
                {settings.theme === 'light' && (
                  <span className="absolute left-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#1E40AF] text-white dark:bg-[#60A5FA] dark:text-[#0F131A]">
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <Sun className="h-6 w-6" />
                <span className="text-sm font-medium">وضع فاتح</span>
              </button>

              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 p-4 transition-all ${
                  settings.theme === 'dark'
                    ? 'border-[#1E40AF] bg-[#1E40AF]/6 text-[#1E40AF] dark:border-[#60A5FA] dark:bg-[#1E40AF]/20 dark:text-[#93C5FD]'
                    : 'border-[#E2E5EA] bg-[#F5F6F8]/60 text-[#171C26] hover:border-[#CBD5E1] dark:border-[#263042] dark:bg-[#1D2533] dark:text-[#C5CFDF] dark:hover:border-[#3B4A66]'
                }`}
              >
                {settings.theme === 'dark' && (
                  <span className="absolute left-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#1E40AF] text-white dark:bg-[#60A5FA] dark:text-[#0F131A]">
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <Moon className="h-6 w-6" />
                <span className="text-sm font-medium">وضع داكن</span>
              </button>
            </div>
          </div>

          {/* Page Display Mode */}
          <div className="border-t border-[#E2E5EA] pt-5 dark:border-[#263042]">
            <h3 className="mb-1 text-sm font-semibold text-[#171C26] dark:text-[#E8ECF3]">
              طريقة عرض الصفحات داخل الكتاب
            </h3>
            <p className="mb-3 text-xs text-[#5B6472] dark:text-[#98A4B8]">
              حدّد كيف تتنقل بين صفحات الكتاب أثناء التصفّح أو الكتابة.
            </p>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setPageViewMode('continuous')}
                className={`flex w-full items-start gap-3.5 rounded-xl border-2 p-3.5 text-right transition-all ${
                  settings.pageViewMode === 'continuous'
                    ? 'border-[#1E40AF] bg-[#1E40AF]/6 dark:border-[#60A5FA] dark:bg-[#1E40AF]/20'
                    : 'border-[#E2E5EA] bg-[#F5F6F8]/50 hover:border-[#CBD5E1] dark:border-[#263042] dark:bg-[#1D2533] dark:hover:border-[#3B4A66]'
                }`}
              >
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    settings.pageViewMode === 'continuous'
                      ? 'bg-[#1E40AF] text-white dark:bg-[#60A5FA] dark:text-[#0F131A]'
                      : 'bg-white text-[#5B6472] dark:bg-[#161C27] dark:text-[#98A4B8]'
                  }`}
                >
                  <Rows3 className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#171C26] dark:text-[#E8ECF3]">
                      الصفحات تحت بعض (تمرير متصل)
                    </span>
                    {settings.pageViewMode === 'continuous' && (
                      <Check className="h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[#5B6472] dark:text-[#98A4B8]">
                    جميع الصفحات تظهر متتالية عموديًا؛ مرّر لأعلى أو لأسفل للتنقل بينها بحرية.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPageViewMode('single')}
                className={`flex w-full items-start gap-3.5 rounded-xl border-2 p-3.5 text-right transition-all ${
                  settings.pageViewMode === 'single'
                    ? 'border-[#1E40AF] bg-[#1E40AF]/6 dark:border-[#60A5FA] dark:bg-[#1E40AF]/20'
                    : 'border-[#E2E5EA] bg-[#F5F6F8]/50 hover:border-[#CBD5E1] dark:border-[#263042] dark:bg-[#1D2533] dark:hover:border-[#3B4A66]'
                }`}
              >
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    settings.pageViewMode === 'single'
                      ? 'bg-[#1E40AF] text-white dark:bg-[#60A5FA] dark:text-[#0F131A]'
                      : 'bg-white text-[#5B6472] dark:bg-[#161C27] dark:text-[#98A4B8]'
                  }`}
                >
                  <BookOpen className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#171C26] dark:text-[#E8ECF3]">
                      صفحة واحدة مع زر التالي والسابق
                    </span>
                    {settings.pageViewMode === 'single' && (
                      <Check className="h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[#5B6472] dark:text-[#98A4B8]">
                    عرض صفحة واحدة بتركيز كامل مع أزرار انتقال واضحة للصفحة التالية والسابقة.
                  </p>
                </div>
              </button>
            </div>
          </div>

          <div className="flex justify-end border-t border-[#E2E5EA] pt-4 dark:border-[#263042]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[#1E40AF] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
            >
              تم
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
