import { useEffect, useRef, useState } from 'react';
import { FileDown, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { Book } from '../types/book';
import { formatArabicDate, formatPageCount, resolveBookCoverImage } from '../lib/db';

interface BookCoverCardProps {
  book: Book;
  onOpen: (book: Book) => void;
  onEdit: (book: Book) => void;
  onExportPdf: (book: Book) => void;
  onDelete: (book: Book) => void;
}

export function BookCoverCard({
  book,
  onOpen,
  onEdit,
  onExportPdf,
  onDelete,
}: BookCoverCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const coverSrc = resolveBookCoverImage(book);

  useEffect(() => {
    setImgFailed(false);
  }, [coverSrc]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const showImage = Boolean(coverSrc) && !imgFailed;

  return (
    <article className="group flex flex-col">
      {/* Tactile Book Cover */}
      <div className="relative">
        <button
          type="button"
          onClick={() => onOpen(book)}
          className="relative block aspect-[3/4] w-full overflow-hidden rounded-l-xl rounded-r-[4px] text-right book-cover-shadow transition-transform duration-200 hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E40AF] focus-visible:ring-offset-2"
          style={{ backgroundColor: book.color }}
        >
          {showImage ? (
            <>
              <img
                src={coverSrc}
                alt={book.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/82 via-black/28 to-transparent" />
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="absolute inset-4 rounded-sm border border-white/22" />
              <svg
                className="h-14 w-14 text-white/28 -translate-y-10"
                viewBox="0 0 64 64"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <polygon points="32,8 56,32 32,56 8,32" />
                <circle cx="32" cy="32" r="10" />
              </svg>
            </div>
          )}

          {/* Realistic Spine Shadow (Right side in RTL) */}
          <div className="pointer-events-none absolute inset-y-0 right-0 w-3.5 bg-gradient-to-l from-black/32 via-black/10 to-transparent" />
          {/* Subtle Paper Edge Highlight */}
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-white/15" />

          {/* Cover Typography */}
          <div className="absolute inset-x-0 bottom-0 p-5 text-white">
            <h3 className="font-display text-2xl font-bold leading-snug line-clamp-2">
              {book.title}
            </h3>
            {book.subtitle && (
              <p className="mt-1 line-clamp-1 text-xs text-white/82">{book.subtitle}</p>
            )}
          </div>
        </button>

        {/* Quick Actions Trigger */}
        <div ref={menuRef} className="absolute left-2.5 top-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((v) => !v);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-black/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            aria-label="خيارات الكتاب"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div className="absolute left-0 top-10 z-20 w-44 rounded-xl border border-[#E2E5EA] bg-white p-1.5 shadow-xl dark:border-[#263042] dark:bg-[#161C27]">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEdit(book);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right text-sm text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:text-[#E8ECF3] dark:hover:bg-[#1F2736]"
              >
                <Pencil className="h-4 w-4 text-[#5B6472] dark:text-[#98A4B8]" />
                تعديل الغلاف واللون
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onExportPdf(book);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right text-sm text-[#171C26] transition-colors hover:bg-[#F5F6F8] dark:text-[#E8ECF3] dark:hover:bg-[#1F2736]"
              >
                <FileDown className="h-4 w-4 text-[#5B6472] dark:text-[#98A4B8]" />
                تصدير PDF
              </button>
              <div className="my-1 border-t border-[#E2E5EA] dark:border-[#263042]" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete(book);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right text-sm text-[#DC2626] transition-colors hover:bg-red-50 dark:text-[#F87171] dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-4 w-4" />
                حذف الكتاب
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Clean Unboxed Metadata Below Cover */}
      <div className="mt-3 flex items-center justify-between gap-2 px-0.5">
        <button
          type="button"
          onClick={() => onOpen(book)}
          className="truncate text-right text-sm font-semibold text-[#171C26] transition-colors hover:text-[#1E40AF] dark:text-[#E8ECF3] dark:hover:text-[#60A5FA]"
        >
          {book.title}
        </button>
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
          style={{ backgroundColor: book.color }}
          title="لون الكتاب"
        />
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 px-0.5 text-xs text-[#5B6472] dark:text-[#98A4B8] tabular-nums">
        <span>{formatPageCount(book.pages.length)}</span>
        {book.attachments.length > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>{book.attachments.length} ملف</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>{formatArabicDate(book.updatedAt)}</span>
      </div>
    </article>
  );
}
