import React, { useRef } from 'react';
import {
  Download,
  File,
  FileImage,
  FileText,
  Paperclip,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { BookAttachment } from '../types/book';
import { formatArabicDate, formatFileSize } from '../lib/db';

interface AttachmentsDrawerProps {
  open: boolean;
  attachments: BookAttachment[];
  onClose: () => void;
  onAddFiles: (files: FileList) => void;
  onDeleteAttachment: (id: string) => void;
  onUseImageAsPage?: (attachment: BookAttachment) => void;
}

export function AttachmentsDrawer({
  open,
  attachments,
  onClose,
  onAddFiles,
  onDeleteAttachment,
  onUseImageAsPage,
}: AttachmentsDrawerProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleDownload = (att: BookAttachment) => {
    const a = document.createElement('a');
    a.href = att.dataUrl;
    a.download = att.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const getIcon = (mime: string) => {
    if (mime.startsWith('image/')) return <FileImage className="h-5 w-5 text-[#0F766E]" />;
    if (mime === 'application/pdf') return <FileText className="h-5 w-5 text-[#DC2626]" />;
    return <File className="h-5 w-5 text-[#1E40AF]" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-r border-[#E2E5EA] bg-white shadow-2xl dark:border-[#263042] dark:bg-[#161C27]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E5EA] px-5 py-4 dark:border-[#263042]">
          <div className="flex items-center gap-2.5">
            <Paperclip className="h-4.5 w-4.5 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div>
              <h2 className="text-base font-semibold text-[#171C26] dark:text-[#E8ECF3]">ملفات ومرفقات الكتاب</h2>
              <p className="text-xs text-[#5B6472] dark:text-[#98A4B8] tabular-nums">
                {attachments.length === 0
                  ? 'لا توجد ملفات مرفقة بعد'
                  : `${attachments.length} ملف محفوظ داخل الكتاب`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5B6472] transition-colors hover:bg-[#F5F6F8] hover:text-[#171C26] dark:text-[#98A4B8] dark:hover:bg-[#1F2736] dark:hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-[#E2E5EA] bg-[#F5F6F8]/60 p-4 dark:border-[#263042] dark:bg-[#111620]">
          <input
            ref={inputRef}
            type="file"
            multiple
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1E40AF] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
          >
            <Plus className="h-4 w-4" />
            إضافة ملفات (صور، PDF، مستندات...)
          </button>
          <p className="mt-2 text-center text-[11px] text-[#5B6472] dark:text-[#98A4B8]">
            الصور وملفات PDF المضافة هنا يمكن إدراجها أيضًا كصفحات للكتابة والرسم فوقها.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {attachments.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center py-12">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#F5F6F8] text-[#5B6472] dark:bg-[#1D2533] dark:text-[#98A4B8]">
                <Paperclip className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]">لا توجد ملفات مرفقة</p>
              <p className="mt-1 max-w-xs text-xs text-[#5B6472] dark:text-[#98A4B8]">
                أضف مراجعك أو صورك أو ملفات PDF لتحتفظ بها منظمة داخل هذا الكتاب في مكان واحد.
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {attachments.map((att) => (
                <li
                  key={att.id}
                  className="rounded-xl border border-[#E2E5EA] bg-white p-3 transition-colors hover:bg-[#F5F6F8]/50 dark:border-[#263042] dark:bg-[#1D2533] dark:hover:bg-[#242F42]"
                >
                  <div className="flex items-start gap-3">
                    {att.mimeType.startsWith('image/') ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="h-12 w-12 shrink-0 rounded-lg border border-[#E2E5EA] object-cover dark:border-[#263042]"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#F5F6F8] dark:bg-[#161C27]">
                        {getIcon(att.mimeType)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#171C26] dark:text-[#E8ECF3]" title={att.name}>
                        {att.name}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#5B6472] dark:text-[#98A4B8] tabular-nums">
                        <span>{formatFileSize(att.size)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatArabicDate(att.addedAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-end gap-1.5 border-t border-[#E2E5EA]/70 pt-2 dark:border-[#263042]">
                    {att.mimeType.startsWith('image/') && onUseImageAsPage && (
                      <button
                        type="button"
                        onClick={() => onUseImageAsPage(att)}
                        className="ml-auto rounded-lg px-2.5 py-1 text-xs font-medium text-[#1E40AF] transition-colors hover:bg-[#1E40AF]/10 dark:text-[#93C5FD] dark:hover:bg-[#3B82F6]/20 whitespace-nowrap"
                      >
                        إضافة كصفحة بالكتاب
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownload(att)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-[#171C26] transition-colors hover:bg-[#E2E5EA]/60 dark:text-[#E8ECF3] dark:hover:bg-[#263042]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      تنزيل
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAttachment(att.id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#DC2626] transition-colors hover:bg-red-50 dark:text-[#F87171] dark:hover:bg-red-950/40"
                      aria-label="حذف الملف"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
