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
          className="relative block aspect-[3/4] w-full overflow-hidden rounded-l-xl rounded-r-[3px] text-right book-cover-shadow transition-transform duration-200 hover:-translate-y-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B08A4F] focus-visible:ring-offset-2"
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
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0E14]/88 via-[#0B0E14]/28 to-transparent" />
              {/* Subtle luxury gold hairline frame */}
              <div className="pointer-events-none absolute inset-3 rounded-[2px] border border-[#D4B47C]/25" />
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="absolute inset-3.5 rounded-[2px] border border-[#D4B47C]/45" />
              <div className="absolute inset-[18px] rounded-[1px] border border-white/15" />
              <svg
                className="h-16 w-16 text-[#D4B47C]/55 -translate-y-11"
                viewBox="0 0 64 64"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                aria-hidden="true"
              >
                <polygon points="32,7 57,32 32,57 7,32" />
                <polygon points="32,14 50,32 32,50 14,32" strokeOpacity="0.6" />
                <circle cx="32" cy="32" r="7" />
              </svg>
            </div>
          )}

          {/* Realistic Embossed Spine Shadow (Right side in RTL) */}
          <div className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-black/40 via-black/14 to-transparent" />
          <div className="pointer-events-none absolute inset-y-0 right-3.5 w-[1px] bg-white/12" />
          {/* Subtle Paper Edge Highlight */}
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-[#F6F3EC]/25" />

          {/* Cover Typography */}
          <div className="absolute inset-x-0 bottom-0 p-5 text-[#F6F3EC]">
            <div className="mb-2 h-[1px] w-8 bg-[#D4B47C]/80" />
            <h3 className="font-display text-2xl font-bold leading-snug line-clamp-2 drop-shadow-sm">
              {book.title}
            </h3>
            {book.subtitle && (
              <p className="mt-1 line-clamp-1 text-xs text-[#F6F3EC]/78">{book.subtitle}</p>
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
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0B0E14]/50 text-[#F6F3EC] transition-colors hover:bg-[#0B0E14]/75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B47C]"
            aria-label="خيارات الكتاب"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div className="absolute left-0 top-10 z-20 w-44 rounded-xl border border-[#E4DDD0] bg-[#FFFEFC] p-1.5 shadow-xl dark:border-[#252C3B] dark:bg-[#121620]">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEdit(book);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right text-sm text-[#141923] transition-colors hover:bg-[#F6F3EC] dark:text-[#F3EFE7] dark:hover:bg-[#1A2130]"
              >
                <Pencil className="h-4 w-4 text-[#B08A4F] dark:text-[#D4B47C]" />
                تعديل الغلاف واللون
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onExportPdf(book);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right text-sm text-[#141923] transition-colors hover:bg-[#F6F3EC] dark:text-[#F3EFE7] dark:hover:bg-[#1A2130]"
              >
                <FileDown className="h-4 w-4 text-[#626975] dark:text-[#949EAE]" />
                تصدير PDF
              </button>
              <div className="my-1 border-t border-[#E4DDD0] dark:border-[#252C3B]" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete(book);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-right text-sm text-[#B91C1C] transition-colors hover:bg-red-50 dark:text-[#F87171] dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-4 w-4" />
                حذف الكتاب
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Clean Editorial Metadata Below Cover */}
      <div className="mt-3.5 flex items-center justify-between gap-2 px-0.5">
        <button
          type="button"
          onClick={() => onOpen(book)}
          className="truncate text-right text-sm font-bold text-[#141923] transition-colors hover:text-[#8C6A34] dark:text-[#F3EFE7] dark:hover:text-[#D4B47C]"
        >
          {book.title}
        </button>
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-[#B08A4F]/40"
          style={{ backgroundColor: book.color }}
          title="لون الكتاب"
        />
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 px-0.5 text-xs text-[#626975] dark:text-[#949EAE] tabular-nums">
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
