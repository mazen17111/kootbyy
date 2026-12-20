import { X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0E14]/60 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E4DDD0] bg-[#FFFEFC] shadow-2xl dark:border-[#252C3B] dark:bg-[#121620]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full gold-rule" />
        <div className="p-6">
          <div className="mb-3 flex items-start justify-between gap-4">
            <h3 className="font-display text-xl font-bold text-[#141923] dark:text-[#F3EFE7]">{title}</h3>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg p-1.5 text-[#626975] transition-colors hover:bg-[#F6F3EC] hover:text-[#141923] dark:text-[#949EAE] dark:hover:bg-[#1A2130] dark:hover:text-white"
              aria-label="إغلاق"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mb-6 text-sm leading-relaxed text-[#626975] dark:text-[#949EAE]">{message}</p>
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-[#E4DDD0] bg-white px-4 py-2 text-sm font-medium text-[#141923] transition-colors hover:bg-[#F6F3EC] dark:border-[#252C3B] dark:bg-[#1A2130] dark:text-[#F3EFE7] dark:hover:bg-[#232B3E] whitespace-nowrap shrink-0"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`rounded-xl px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 ${
                danger
                  ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                  : 'bg-[#142544] hover:bg-[#1C3461] dark:bg-[#D4B47C] dark:text-[#0B0E14] dark:hover:bg-[#E0C38E]'
              }`}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
