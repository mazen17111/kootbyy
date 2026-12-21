import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  BookPlus,
  Download,
  ExternalLink,
  File,
  FileImage,
  FileText,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  MonitorUp,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, Book, BookPage, StandaloneFile } from './types/book';
import { BOOK_COLORS, DEFAULT_PAGE_HEIGHT, DEFAULT_PAGE_WIDTH } from './lib/constants';
import {
  deleteBookById,
  deleteRawPdf,
  deleteStandaloneFileById,
  formatArabicDate,
  formatFileSize,
  formatPageCount,
  generateId,
  getAllBooks,
  getAllStandaloneFiles,
  getRawPdf,
  hasSeededLibrary,
  markLibrarySeeded,
  saveBook,
  saveStandaloneFile,
} from './lib/db';
import { prewarmImageCache } from './lib/imageCache';
import {
  fastImportPdfProgressive,
  readFileAsDataUrl,
  readImageDimensions,
} from './lib/pdfService';
import { createSeedBooks } from './lib/seed';
import { useFullscreen } from './hooks/useFullscreen';
import { AddLinkModal } from './components/AddLinkModal';
import { BookCoverCard } from './components/BookCoverCard';
import { BookEditor } from './components/BookEditor';
import { BookModal } from './components/BookModal';
import { ConfirmModal } from './components/ConfirmModal';
import { ExportPdfModal } from './components/ExportPdfModal';
import { SettingsModal } from './components/SettingsModal';
import { WriteOutsideModal } from './components/WriteOutsideModal';

type SortMode = 'recent' | 'pages' | 'title';

const SETTINGS_STORAGE_KEY = 'kutubi_settings_v1';
const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  pageViewMode: 'continuous',
};

function loadInitialSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      pageViewMode: parsed.pageViewMode === 'single' ? 'single' : 'continuous',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [books, setBooks] = useState<Book[]>([]);
  const [standaloneFiles, setStandaloneFiles] = useState<StandaloneFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [uploadingStatus, setUploadingStatus] = useState<string | null>(null);
  const [dragOverLibrary, setDragOverLibrary] = useState(false);

  // App Preferences (persisted in localStorage)
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);

  // Modals & Fullscreen
  const { isFullscreen, enterFullscreen, toggleFullscreen } = useFullscreen();
  const [writeOutsideOpen, setWriteOutsideOpen] = useState(false);
  const [addLinkOpen, setAddLinkOpen] = useState(false);
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [exportingBook, setExportingBook] = useState<Book | null>(null);
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [deletingFile, setDeletingFile] = useState<StandaloneFile | null>(null);

  const standaloneUploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const seeded = await hasSeededLibrary();
        let loaded = await getAllBooks();
        if (!seeded && loaded.length === 0) {
          const seeds = createSeedBooks();
          for (const b of seeds) {
            await saveBook(b);
          }
          await markLibrarySeeded();
          loaded = seeds;
        }
        const loadedFiles = await getAllStandaloneFiles().catch(() => []);
        if (mounted) {
          setBooks(loaded);
          setStandaloneFiles(loadedFiles);
        }
      } catch {
        // Fallback in memory if IndexedDB is blocked
        if (mounted) setBooks(createSeedBooks());
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, []);

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeBookId) || null,
    [books, activeBookId]
  );

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? books.filter(
          (b) =>
            b.title.toLowerCase().includes(q) ||
            (b.subtitle || '').toLowerCase().includes(q)
        )
      : [...books];

    if (sortMode === 'recent') {
      list.sort((a, b) => b.updatedAt - a.updatedAt);
    } else if (sortMode === 'pages') {
      list.sort((a, b) => b.pages.length - a.pages.length);
    } else {
      list.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
    }
    return list;
  }, [books, searchQuery, sortMode]);

  const totalPages = useMemo(
    () => books.reduce((sum, b) => sum + b.pages.length, 0),
    [books]
  );

  const saveTimerRef = useRef<number | null>(null);
  const fileSaveTimerRef = useRef<number | null>(null);
  const pendingBookRef = useRef<Book | null>(null);
  const pendingFileRef = useRef<StandaloneFile | null>(null);
  const standaloneFilesRef = useRef<StandaloneFile[]>(standaloneFiles);
  standaloneFilesRef.current = standaloneFiles;

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        if (pendingBookRef.current) {
          saveBook(pendingBookRef.current).catch(() => {});
        }
      }
      if (fileSaveTimerRef.current !== null) {
        window.clearTimeout(fileSaveTimerRef.current);
        if (pendingFileRef.current) {
          saveStandaloneFile(pendingFileRef.current).catch(() => {});
        }
      }
    };
  }, []);

  const handleUpdateBook = (updated: Book) => {
    setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    pendingBookRef.current = updated;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      if (pendingBookRef.current) {
        saveBook(pendingBookRef.current).catch(() => {});
        pendingBookRef.current = null;
      }
      saveTimerRef.current = null;
    }, 600);
  };

  const handleSaveBookModal = async (data: {
    title: string;
    subtitle: string;
    color: string;
    coverImage?: string;
    useFirstImageAsCover: boolean;
  }) => {
    const now = Date.now();
    if (editingBook) {
      const updated: Book = {
        ...editingBook,
        title: data.title,
        subtitle: data.subtitle,
        color: data.color,
        coverImage: data.coverImage,
        useFirstImageAsCover: data.useFirstImageAsCover,
        updatedAt: now,
      };
      setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      await saveBook(updated).catch(() => {});
      setBookModalOpen(false);
      setEditingBook(null);
      return;
    }

    const newBook: Book = {
      id: generateId('book'),
      title: data.title,
      subtitle: data.subtitle,
      color: data.color,
      coverImage: data.coverImage,
      useFirstImageAsCover: data.useFirstImageAsCover,
      createdAt: now,
      updatedAt: now,
      attachments: [],
      pages: [
        {
          id: generateId('pg'),
          title: 'الصفحة الأولى',
          template: 'lined',
          paperColor: '#FFFFFF',
          width: DEFAULT_PAGE_WIDTH,
          height: DEFAULT_PAGE_HEIGHT,
          sourceType: 'blank',
          strokes: [],
          shapes: [],
          texts: [],
          updatedAt: now,
        },
      ],
    };

    setBooks((prev) => [newBook, ...prev]);
    await saveBook(newBook).catch(() => {});
    setBookModalOpen(false);
    setEditingBook(null);
    setActiveBookId(newBook.id);
  };

  const handleDeleteBook = async () => {
    if (!deletingBook) return;
    const id = deletingBook.id;
    setBooks((prev) => prev.filter((b) => b.id !== id));
    if (activeBookId === id) setActiveBookId(null);
    setDeletingBook(null);
    await deleteBookById(id).catch(() => {});
  };

  const activeFile = useMemo(
    () => standaloneFiles.find((f) => f.id === activeFileId) || null,
    [standaloneFiles, activeFileId]
  );

  // Wrap active standalone file as a virtual Book so the full BookEditor studio works identically!
  const activeFileAsBook = useMemo<Book | null>(() => {
    if (!activeFile || !activeFile.pages || activeFile.pages.length === 0) return null;
    return {
      id: activeFile.id,
      title: activeFile.name.replace(/\.[^/.]+$/, ''),
      subtitle: 'ملف مستقل',
      color: BOOK_COLORS[1].hex,
      coverImage: activeFile.kind === 'image' ? activeFile.dataUrl : activeFile.pages[0]?.backgroundImage,
      useFirstImageAsCover: true,
      pages: activeFile.pages,
      attachments: [],
      createdAt: activeFile.createdAt,
      updatedAt: activeFile.updatedAt,
    };
  }, [activeFile]);

  const filteredStandaloneFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return standaloneFiles;
    return standaloneFiles.filter((f) => f.name.toLowerCase().includes(q));
  }, [standaloneFiles, searchQuery]);

  const scheduleStandaloneFileSave = (file: StandaloneFile) => {
    pendingFileRef.current = file;
    if (fileSaveTimerRef.current !== null) {
      window.clearTimeout(fileSaveTimerRef.current);
    }
    fileSaveTimerRef.current = window.setTimeout(() => {
      if (pendingFileRef.current) {
        saveStandaloneFile(pendingFileRef.current).catch(() => {});
        pendingFileRef.current = null;
      }
      fileSaveTimerRef.current = null;
    }, 600);
  };

  const handleUploadStandaloneFiles = async (
    fileList: FileList | File[],
    sourceUrl?: string
  ) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const safeSourceUrl =
      sourceUrl && /^https?:\/\//i.test(sourceUrl.trim()) ? sourceUrl.trim() : undefined;

    setUploadingStatus('جارٍ فتح الملف بسرعة...');
    try {
      const openImmediately = files.length === 1;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const mime = file.type || '';
        const isImage = mime.startsWith('image/');
        const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        const now = Date.now();

        if (isPdf) {
          const fileId = generateId('file');
          let rawPdfIdRef: string | undefined;

          try {
            await fastImportPdfProgressive(file, {
              onFirstPage: (first, totalPages, rawPdfId) => {
                rawPdfIdRef = rawPdfId;
                prewarmImageCache(first.dataUrl);
                const firstPage: BookPage = {
                  id: generateId('pg'),
                  title: first.name,
                  template: 'blank',
                  paperColor: '#FFFFFF',
                  width: first.width,
                  height: first.height,
                  backgroundImage: first.dataUrl,
                  backgroundImageName: first.name,
                  sourceType: 'pdf',
                  rawPdfId,
                  pdfPageIndex: first.pdfPageIndex,
                  strokes: [],
                  shapes: [],
                  texts: [],
                  updatedAt: Date.now(),
                };
                const item: StandaloneFile = {
                  id: fileId,
                  name: file.name,
                  mimeType: 'application/pdf',
                  size: file.size,
                  dataUrl: '', // Raw binary lives in raw_pdfs IndexedDB store!
                  kind: 'pdf',
                  sourceUrl: safeSourceUrl,
                  pages: [firstPage],
                  createdAt: now,
                  updatedAt: now,
                };
                setStandaloneFiles((prev) => [item, ...prev]);
                saveStandaloneFile(item).catch(() => {});
                if (openImmediately && i === 0) {
                  setActiveFileId(fileId);
                }
                if (totalPages > 1) {
                  setUploadingStatus(`جارٍ تجهيز الصفحات (1 من ${totalPages})...`);
                }
              },
              onBatch: (batch, done, totalPages) => {
                const newPages: BookPage[] = batch.map((r) => {
                  prewarmImageCache(r.dataUrl);
                  return {
                    id: generateId('pg'),
                    title: r.name,
                    template: 'blank',
                    paperColor: '#FFFFFF',
                    width: r.width,
                    height: r.height,
                    backgroundImage: r.dataUrl,
                    backgroundImageName: r.name,
                    sourceType: 'pdf',
                    rawPdfId: r.rawPdfId,
                    pdfPageIndex: r.pdfPageIndex,
                    strokes: [],
                    shapes: [],
                    texts: [],
                    updatedAt: Date.now(),
                  };
                });
                // Functional merge preserves any strokes/texts already added to earlier pages!
                setStandaloneFiles((prev) =>
                  prev.map((f) => {
                    if (f.id !== fileId) return f;
                    const updated: StandaloneFile = {
                      ...f,
                      pages: [...(f.pages || []), ...newPages],
                      updatedAt: Date.now(),
                    };
                    if (done >= totalPages) {
                      saveStandaloneFile(updated).catch(() => {});
                    } else {
                      scheduleStandaloneFileSave(updated);
                    }
                    return updated;
                  })
                );
                setUploadingStatus(`جارٍ تجهيز الصفحات (${done} من ${totalPages})...`);
              },
            });
          } catch {
            // Fallback: keep file record downloadable if PDF couldn't be rendered
            const fallbackDataUrl = await readFileAsDataUrl(file).catch(() => '');
            const item: StandaloneFile = {
              id: fileId,
              name: file.name,
              mimeType: 'application/pdf',
              size: file.size,
              dataUrl: fallbackDataUrl,
              kind: 'pdf',
              sourceUrl: safeSourceUrl,
              createdAt: now,
              updatedAt: now,
            };
            if (!rawPdfIdRef) {
              setStandaloneFiles((prev) => [item, ...prev]);
              await saveStandaloneFile(item).catch(() => {});
            }
          }
        } else if (isImage) {
          const dataUrl = await readFileAsDataUrl(file);
          prewarmImageCache(dataUrl);
          const dims = await readImageDimensions(dataUrl);
          const page: BookPage = {
            id: generateId('pg'),
            title: file.name.replace(/\.[^/.]+$/, ''),
            template: 'blank',
            paperColor: '#FFFFFF',
            width: dims.width,
            height: dims.height,
            backgroundImage: dataUrl,
            backgroundImageName: file.name,
            sourceType: 'image',
            strokes: [],
            shapes: [],
            texts: [],
            updatedAt: now,
          };
          const item: StandaloneFile = {
            id: generateId('file'),
            name: file.name,
            mimeType: mime,
            size: file.size,
            dataUrl,
            kind: 'image',
            sourceUrl: safeSourceUrl,
            pages: [page],
            createdAt: now,
            updatedAt: now,
          };
          setStandaloneFiles((prev) => [item, ...prev]);
          await saveStandaloneFile(item).catch(() => {});
          if (openImmediately && i === 0) {
            setActiveFileId(item.id);
          }
        } else {
          const dataUrl = await readFileAsDataUrl(file);
          const item: StandaloneFile = {
            id: generateId('file'),
            name: file.name,
            mimeType: mime || 'application/octet-stream',
            size: file.size,
            dataUrl,
            kind: 'other',
            sourceUrl: safeSourceUrl,
            createdAt: now,
            updatedAt: now,
          };
          setStandaloneFiles((prev) => [item, ...prev]);
          await saveStandaloneFile(item).catch(() => {});
        }
      }
    } finally {
      setUploadingStatus(null);
      if (standaloneUploadRef.current) standaloneUploadRef.current.value = '';
    }
  };

  const handleImportFromUrl = async (rawUrl: string, customTitle?: string) => {
    const res = await fetch('/api/fetch-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: rawUrl }),
    });

    if (!res.ok) {
      let message = 'تعذّر تحميل الملف من الرابط.';
      try {
        const data = (await res.json()) as { error?: string };
        if (data?.error) message = data.error;
      } catch {
        // Ignore JSON parse failure
      }
      throw new Error(message);
    }

    const contentType = (res.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const rawNameHeader = res.headers.get('x-kutubi-file-name');
    const rawFinalUrlHeader = res.headers.get('x-kutubi-final-url');

    let serverFileName = 'file.pdf';
    if (rawNameHeader) {
      try {
        serverFileName = decodeURIComponent(rawNameHeader);
      } catch {
        serverFileName = rawNameHeader;
      }
    }

    const extMatch = serverFileName.match(/(\.[a-zA-Z0-9]+)$/);
    const ext = extMatch
      ? extMatch[1]
      : contentType === 'application/pdf'
        ? '.pdf'
        : contentType === 'image/png'
          ? '.png'
          : contentType === 'image/webp'
            ? '.webp'
            : contentType === 'image/gif'
              ? '.gif'
              : '.jpg';

    const trimmedTitle = customTitle?.trim();
    const finalFileName = trimmedTitle
      ? trimmedTitle.toLowerCase().endsWith(ext.toLowerCase())
        ? trimmedTitle
        : `${trimmedTitle}${ext}`
      : serverFileName;

    let savedSourceUrl = rawUrl.trim();
    if (rawFinalUrlHeader) {
      try {
        const decoded = decodeURIComponent(rawFinalUrlHeader);
        if (/^https?:\/\//i.test(decoded)) savedSourceUrl = decoded;
      } catch {
        // Fall back to user-provided URL
      }
    }

    const blob = await res.blob();
    const file = new window.File([blob], finalFileName, {
      type: contentType || blob.type || 'application/octet-stream',
    });

    await handleUploadStandaloneFiles([file], savedSourceUrl);
  };

  const handleUpdateStandaloneFilePages = (updatedVirtualBook: Book) => {
    const fileId = updatedVirtualBook.id;
    const latest = standaloneFilesRef.current.find((f) => f.id === fileId);
    if (!latest) return;
    const updatedFile: StandaloneFile = {
      ...latest,
      pages: updatedVirtualBook.pages,
      updatedAt: Date.now(),
    };
    setStandaloneFiles((prev) => prev.map((f) => (f.id === fileId ? updatedFile : f)));
    scheduleStandaloneFileSave(updatedFile);
  };

  const handleConvertFileToBook = async (file: StandaloneFile) => {
    const now = Date.now();
    const coverImg = file.kind === 'image' ? file.dataUrl : file.pages?.[0]?.backgroundImage;
    const newBook: Book = {
      id: generateId('book'),
      title: file.name.replace(/\.[^/.]+$/, ''),
      subtitle: 'محوّل من ملف مستقل',
      color: BOOK_COLORS[0].hex,
      coverImage: coverImg,
      useFirstImageAsCover: Boolean(coverImg),
      pages:
        file.pages && file.pages.length > 0
          ? file.pages
          : [
              {
                id: generateId('pg'),
                title: 'الصفحة الأولى',
                template: 'lined',
                paperColor: '#FFFFFF',
                width: DEFAULT_PAGE_WIDTH,
                height: DEFAULT_PAGE_HEIGHT,
                sourceType: 'blank',
                strokes: [],
                shapes: [],
                texts: [],
                updatedAt: now,
              },
            ],
      attachments:
        file.kind === 'other'
          ? [
              {
                id: generateId('att'),
                name: file.name,
                mimeType: file.mimeType,
                size: file.size,
                dataUrl: file.dataUrl,
                addedAt: now,
              },
            ]
          : [],
      createdAt: now,
      updatedAt: now,
    };

    setBooks((prev) => [newBook, ...prev]);
    await saveBook(newBook).catch(() => {});
    setStandaloneFiles((prev) => prev.filter((f) => f.id !== file.id));
    await deleteStandaloneFileById(file.id).catch(() => {});
    setActiveFileId(null);
    setActiveBookId(newBook.id);
  };

  const handleDeleteStandaloneFile = async () => {
    if (!deletingFile) return;
    const id = deletingFile.id;
    const rawPdfIds = new Set(
      (deletingFile.pages || []).map((p) => p.rawPdfId).filter((v): v is string => Boolean(v))
    );
    setStandaloneFiles((prev) => prev.filter((f) => f.id !== id));
    if (activeFileId === id) setActiveFileId(null);
    setDeletingFile(null);
    await deleteStandaloneFileById(id).catch(() => {});
    rawPdfIds.forEach((rid) => {
      deleteRawPdf(rid).catch(() => {});
    });
  };

  const handleDownloadStandaloneFile = async (file: StandaloneFile) => {
    if (file.dataUrl) {
      const a = document.createElement('a');
      a.href = file.dataUrl;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    const rawPdfId = file.pages?.find((p) => p.rawPdfId)?.rawPdfId;
    if (rawPdfId) {
      const rec = await getRawPdf(rawPdfId).catch(() => null);
      if (rec?.data) {
        const blob = new Blob([rec.data], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
    }

    if (file.pages && file.pages.length > 0) {
      setExportingBook({
        id: file.id,
        title: file.name.replace(/\.[^/.]+$/, ''),
        color: BOOK_COLORS[1].hex,
        useFirstImageAsCover: false,
        pages: file.pages,
        attachments: [],
        createdAt: file.createdAt,
        updatedAt: file.updatedAt,
      });
    }
  };

  const handleLibraryDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOverLibrary(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleUploadStandaloneFiles(e.dataTransfer.files);
    }
  };

  // Full-screen Book Editor Studio (for regular books OR standalone editable files!)
  if (activeBook) {
    return (
      <>
        <BookEditor
          book={activeBook}
          settings={settings}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onOpenWriteOutside={() => setWriteOutsideOpen(true)}
          onUpdateBook={handleUpdateBook}
          onBack={() => setActiveBookId(null)}
          onEditBookMeta={() => {
            setEditingBook(activeBook);
            setBookModalOpen(true);
          }}
          onExportPdf={() => setExportingBook(activeBook)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <BookModal
          open={bookModalOpen}
          editingBook={editingBook}
          onClose={() => {
            setBookModalOpen(false);
            setEditingBook(null);
          }}
          onSave={handleSaveBookModal}
        />

        <ExportPdfModal
          book={exportingBook}
          onClose={() => setExportingBook(null)}
        />

        <SettingsModal
          open={settingsOpen}
          settings={settings}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
        />

        <WriteOutsideModal
          open={writeOutsideOpen}
          isFullscreen={isFullscreen}
          onEnterFullscreen={enterFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onClose={() => setWriteOutsideOpen(false)}
        />
      </>
    );
  }

  if (activeFile && activeFileAsBook) {
    return (
      <>
        <BookEditor
          book={activeFileAsBook}
          settings={settings}
          isStandaloneFile
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onOpenWriteOutside={() => setWriteOutsideOpen(true)}
          onConvertToBook={() => handleConvertFileToBook(activeFile)}
          onUpdateBook={handleUpdateStandaloneFilePages}
          onBack={() => setActiveFileId(null)}
          onEditBookMeta={() => {}}
          onExportPdf={() => setExportingBook(activeFileAsBook)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {uploadingStatus && (
          <div className="fixed bottom-6 left-6 z-40 flex items-center gap-2.5 rounded-xl border border-[#E4DDD0] bg-[#FFFEFC] px-4 py-2.5 text-xs font-medium text-[#141A24] shadow-xl dark:border-[#232A38] dark:bg-[#121620] dark:text-[#F2EFE8]">
            <Loader2 className="h-4 w-4 animate-spin text-[#B08A4F] dark:text-[#D4B47C]" />
            <span>{uploadingStatus}</span>
          </div>
        )}

        <ExportPdfModal
          book={exportingBook}
          onClose={() => setExportingBook(null)}
        />

        <SettingsModal
          open={settingsOpen}
          settings={settings}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
        />

        <WriteOutsideModal
          open={writeOutsideOpen}
          isFullscreen={isFullscreen}
          onEnterFullscreen={enterFullscreen}
          onToggleFullscreen={toggleFullscreen}
          onClose={() => setWriteOutsideOpen(false)}
        />
      </>
    );
  }

  return (
    <div
      className={`min-h-screen bg-[#F6F3EC] text-[#141A24] transition-colors dark:bg-[#0B0E14] dark:text-[#F2EFE8] ${
        dragOverLibrary ? 'ring-4 ring-inset ring-[#B08A4F]/45 dark:ring-[#D4B47C]/45' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOverLibrary(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOverLibrary(false);
      }}
      onDrop={handleLibraryDrop}
    >
      <input
        ref={standaloneUploadRef}
        type="file"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleUploadStandaloneFiles(e.target.files);
          }
        }}
        className="hidden"
      />

      {/* Luxury Solid Top Bar (no backdrop-blur for peak scroll FPS) */}
      <header className="sticky top-0 z-30 border-b border-[#E4DDD0] bg-[#FFFEFC] dark:border-[#232A38] dark:bg-[#121620]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-6">
          {/* Zone 1: Luxury Book Emblem Logo */}
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSortMode('recent');
            }}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/src/assets/images/kutubi_book_logo_1797771083136.jpg"
              alt="شعار كتبي"
              className="h-9 w-9 rounded-lg object-cover ring-1 ring-[#B08A4F]/45 dark:ring-[#D4B47C]/50"
            />
            <span className="font-display text-2xl font-bold tracking-tight text-[#142544] dark:text-[#F2EFE8]">
              كتبي
            </span>
          </button>

          {/* Zone 2: Clean Sort / Navigation Links */}
          <nav className="hidden items-center gap-7 lg:flex" aria-label="ترتيب الكتب">
            {[
              { id: 'recent' as SortMode, label: 'الأحدث' },
              { id: 'pages' as SortMode, label: 'الأكثر صفحات' },
              { id: 'title' as SortMode, label: 'أبجديًا' },
            ].map((item) => {
              const active = sortMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSortMode(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#142544] dark:text-[#D4B47C]'
                      : 'text-[#6B7280] hover:text-[#141A24] dark:text-[#9FA8BA] dark:hover:text-[#F2EFE8]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[20px] h-[2px] bg-[#B08A4F] dark:bg-[#D4B47C]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Write Outside, Fullscreen, Settings & Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setWriteOutsideOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#B08A4F]/55 bg-[#FBF7EE] px-3 py-2 text-xs sm:text-sm font-semibold text-[#7A5B2A] transition-colors hover:bg-[#F3EAD5] dark:border-[#D4B47C]/45 dark:bg-[#D4B47C]/12 dark:text-[#E5C994] dark:hover:bg-[#D4B47C]/22 whitespace-nowrap shrink-0"
              title="تفعيل الكتابة والرسم فوق شاشة اللابتوب بالكامل وأي تطبيق خارجي"
            >
              <MonitorUp className="h-4 w-4" />
              <span>اكتب فالخارج</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] p-2 text-[#5D6574] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#9FA8BA] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] shrink-0"
              title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center justify-center rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] p-2 text-[#5D6574] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#9FA8BA] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] shrink-0"
              title="الإعدادات"
              aria-label="الإعدادات"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingBook(null);
                setBookModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#142544] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-[#FAF7F0] transition-colors hover:bg-[#1D3561] dark:bg-[#D4B47C] dark:text-[#0F131C] dark:hover:bg-[#E1C592] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">كتاب جديد</span>
            </button>
          </div>
        </div>
        <div className="gold-rule" aria-hidden="true" />
      </header>

      {/* Main Library Content */}
      <main className="mx-auto max-w-7xl px-5 sm:px-6 py-10">
        {/* Library Intro Row */}
        <section className="mb-10 flex flex-col justify-between gap-6 border-b border-[#E4DDD0] pb-8 dark:border-[#232A38] md:flex-row md:items-end">
          <div className="max-w-2xl">
            <h1 className="font-display text-4xl font-bold leading-tight text-[#142544] dark:text-[#F2EFE8] text-balance">
              مكتبتك الشخصية
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-[#5D6574] dark:text-[#9FA8BA]">
              أنشئ كتبك ودفاترك وأضف الصور والملفات، واكتب بسرعة فائقة وارسم بالأشكال الهندسية، أو فعّل وضع الكتابة في الخارج للرسم فوق أي تطبيق.
            </p>
            {!loading && (
              <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-[#6B7280] dark:text-[#9FA8BA] tabular-nums">
                <span>
                  {books.length === 1
                    ? 'كتاب واحد'
                    : books.length === 2
                      ? 'كتابان'
                      : `${books.length} كتب`}
                </span>
                <span className="text-[#B08A4F] dark:text-[#D4B47C]" aria-hidden="true">◆</span>
                <span>{totalPages} صفحة</span>
                <span className="text-[#B08A4F] dark:text-[#D4B47C]" aria-hidden="true">◆</span>
                <span>محفوظة على جهازك</span>
              </div>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => standaloneUploadRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] px-4 py-2 text-sm font-medium text-[#141A24] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#121620] dark:text-[#F2EFE8] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4 text-[#B08A4F] dark:text-[#D4B47C]" />
                <span>رفع ملف بدون كتاب</span>
              </button>
              <button
                type="button"
                onClick={() => setAddLinkOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] px-4 py-2 text-sm font-medium text-[#141A24] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#121620] dark:text-[#F2EFE8] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] whitespace-nowrap shrink-0"
              >
                <Link2 className="h-4 w-4 text-[#B08A4F] dark:text-[#D4B47C]" />
                <span>الكتابة على رابط</span>
              </button>
              <button
                type="button"
                onClick={() => setWriteOutsideOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#B08A4F]/55 bg-[#FBF7EE] px-4 py-2 text-sm font-semibold text-[#7A5B2A] transition-colors hover:bg-[#F3EAD5] dark:border-[#D4B47C]/45 dark:bg-[#D4B47C]/12 dark:text-[#E5C994] dark:hover:bg-[#D4B47C]/22 whitespace-nowrap shrink-0"
              >
                <MonitorUp className="h-4 w-4" />
                <span>اكتب فالخارج · تفعيل</span>
              </button>
              {uploadingStatus && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7A5B2A] dark:text-[#D4B47C]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {uploadingStatus}
                </span>
              )}
            </div>
          </div>

          {/* Search & Mobile Sort */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9080] dark:text-[#747E92]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث في كتبك وملفاتك..."
                className="w-full rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] py-2 pr-9 pl-3.5 text-sm text-[#141A24] placeholder:text-[#9A9080] focus:border-[#B08A4F] focus:outline-none focus:ring-2 focus:ring-[#B08A4F]/15 dark:border-[#2A3242] dark:bg-[#121620] dark:text-[#F2EFE8] dark:placeholder:text-[#747E92] dark:focus:border-[#D4B47C]"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-[#EAE4D7] p-1 dark:bg-[#191F2C] lg:hidden">
              {[
                { id: 'recent' as SortMode, label: 'الأحدث' },
                { id: 'pages' as SortMode, label: 'الصفحات' },
                { id: 'title' as SortMode, label: 'الاسم' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSortMode(item.id)}
                  className={`flex-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    sortMode === item.id
                      ? 'bg-[#FFFEFC] text-[#142544] shadow-sm dark:bg-[#0B0E14] dark:text-[#D4B47C]'
                      : 'text-[#5D6574] dark:text-[#9FA8BA]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Books Grid */}
        {loading ? (
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="animate-pulse">
                <div className="aspect-[3/4] w-full rounded-l-xl rounded-r-sm bg-[#E4DDD0] dark:bg-[#191F2C]" />
                <div className="mt-3 h-4 w-3/4 rounded bg-[#E4DDD0] dark:bg-[#191F2C]" />
                <div className="mt-1.5 h-3 w-1/2 rounded bg-[#EDE8DD] dark:bg-[#121620]" />
              </div>
            ))}
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D1C6B2] bg-[#FFFEFC]/80 px-6 py-20 text-center dark:border-[#2F3748] dark:bg-[#121620]/70">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3EFE6] text-[#B08A4F] dark:bg-[#191F2C] dark:text-[#D4B47C]">
              <BookOpen className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-semibold text-[#142544] dark:text-[#F2EFE8]">
              {searchQuery ? 'لا توجد كتب مطابقة لبحثك' : 'مكتبتك فارغة حاليًا'}
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-[#5D6574] dark:text-[#9FA8BA]">
              {searchQuery
                ? 'جرّب البحث بكلمة مختلفة أو امسح مربع البحث.'
                : 'ابدأ بإنشاء أول كتاب لك واختر له لونًا وصورة غلاف، ثم أضف الملفات والرسومات بداخله.'}
            </p>
            <button
              type="button"
              onClick={() => {
                if (searchQuery) {
                  setSearchQuery('');
                } else {
                  setEditingBook(null);
                  setBookModalOpen(true);
                }
              }}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#142544] px-5 py-2.5 text-sm font-medium text-[#FAF7F0] transition-colors hover:bg-[#1D3561] dark:bg-[#D4B47C] dark:text-[#0F131C] dark:hover:bg-[#E1C592]"
            >
              {searchQuery ? (
                'عرض كل الكتب'
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  إنشاء أول كتاب
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredBooks.map((book) => (
              <BookCoverCard
                key={book.id}
                book={book}
                onOpen={(b) => setActiveBookId(b.id)}
                onEdit={(b) => {
                  setEditingBook(b);
                  setBookModalOpen(true);
                }}
                onExportPdf={(b) => setExportingBook(b)}
                onDelete={(b) => setDeletingBook(b)}
              />
            ))}

            {/* Quick Add Book Slot */}
            {!searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setEditingBook(null);
                  setBookModalOpen(true);
                }}
                className="group flex flex-col text-right focus:outline-none"
              >
                <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-3 rounded-l-xl rounded-r-[4px] border-2 border-dashed border-[#D1C6B2] bg-[#FFFEFC]/60 text-[#5D6574] transition-transform duration-200 group-hover:-translate-y-1 group-hover:border-[#B08A4F] group-hover:bg-[#FFFEFC] group-hover:text-[#142544] dark:border-[#2F3748] dark:bg-[#121620]/60 dark:text-[#9FA8BA] dark:group-hover:border-[#D4B47C] dark:group-hover:bg-[#121620] dark:group-hover:text-[#D4B47C]">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F3EFE6] transition-colors group-hover:bg-[#B08A4F]/15 dark:bg-[#191F2C] dark:group-hover:bg-[#D4B47C]/15">
                    <Plus className="h-5 w-5" />
                  </span>
                  <span className="text-sm font-medium">إضافة كتاب جديد</span>
                </div>
              </button>
            )}
          </div>
        )}

        {/* Standalone Files Section (uploaded without a book) */}
        {!loading && filteredStandaloneFiles.length > 0 && (
          <section className="mt-14 border-t border-[#E4DDD0] pt-9 dark:border-[#232A38]">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#142544] dark:text-[#F2EFE8]">
                  الملفات المستقلة
                </h2>
                <p className="mt-1 text-xs text-[#5D6574] dark:text-[#9FA8BA]">
                  ملفات مرفوعة مباشرة بدون كتاب — اضغط على أي صورة أو ملف PDF للكتابة والرسم فوقه فورًا أو حوّله إلى كتاب.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddLinkOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] px-3 py-1.5 text-xs font-medium text-[#141A24] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#121620] dark:text-[#F2EFE8] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] whitespace-nowrap"
                >
                  <Link2 className="h-3.5 w-3.5 text-[#B08A4F] dark:text-[#D4B47C]" />
                  من رابط
                </button>
                <button
                  type="button"
                  onClick={() => standaloneUploadRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4DDD0] bg-[#FFFEFC] px-3 py-1.5 text-xs font-medium text-[#141A24] transition-colors hover:border-[#B08A4F] hover:text-[#142544] dark:border-[#2A3242] dark:bg-[#121620] dark:text-[#F2EFE8] dark:hover:border-[#D4B47C]/60 dark:hover:text-[#D4B47C] whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5 text-[#B08A4F] dark:text-[#D4B47C]" />
                  رفع ملف آخر
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredStandaloneFiles.map((file) => {
                const canAnnotate = Boolean(file.pages && file.pages.length > 0);
                const thumbSrc =
                  file.kind === 'image' ? file.dataUrl : file.pages?.[0]?.backgroundImage;
                return (
                  <article
                    key={file.id}
                    className="flex flex-col rounded-xl border border-[#E4DDD0] bg-[#FFFEFC] p-3.5 transition-shadow hover:shadow-md dark:border-[#232A38] dark:bg-[#121620]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (canAnnotate) setActiveFileId(file.id);
                        else handleDownloadStandaloneFile(file);
                      }}
                      className="flex items-start gap-3.5 text-right"
                    >
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={file.name}
                          decoding="async"
                          loading="lazy"
                          className="h-16 w-14 shrink-0 rounded-lg border border-[#E4DDD0] object-cover dark:border-[#2A3242]"
                        />
                      ) : (
                        <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-lg bg-[#F3EFE6] dark:bg-[#191F2C]">
                          {file.kind === 'image' ? (
                            <FileImage className="h-6 w-6 text-[#0F766E] dark:text-[#2DD4BF]" />
                          ) : file.kind === 'pdf' ? (
                            <FileText className="h-6 w-6 text-[#B91C1C] dark:text-[#F87171]" />
                          ) : (
                            <File className="h-6 w-6 text-[#142544] dark:text-[#D4B47C]" />
                          )}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-semibold text-[#141A24] dark:text-[#F2EFE8]" title={file.name}>
                          {file.name}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#6B7280] dark:text-[#9FA8BA] tabular-nums">
                          <span>{formatFileSize(file.size)}</span>
                          {file.pages && file.pages.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatPageCount(file.pages.length)}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatArabicDate(file.updatedAt)}</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {canAnnotate && (
                            <span className="inline-block text-xs font-medium text-[#7A5B2A] dark:text-[#D4B47C]">
                              فتح للكتابة والرسم
                            </span>
                          )}
                          {file.sourceUrl && /^https?:\/\//i.test(file.sourceUrl) && (
                            <a
                              href={file.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded border border-[#E4DDD0] bg-[#F6F3EC] px-1.5 py-0.5 text-[11px] font-medium text-[#142544] transition-colors hover:border-[#B08A4F] dark:border-[#2A3242] dark:bg-[#191F2C] dark:text-[#D4B47C]"
                              title={file.sourceUrl}
                            >
                              <ExternalLink className="h-3 w-3" />
                              من رابط
                            </a>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-[#E4DDD0]/80 pt-2.5 dark:border-[#232A38]">
                      <button
                        type="button"
                        onClick={() => handleConvertFileToBook(file)}
                        className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#142544] transition-colors hover:bg-[#F3EFE6] dark:text-[#D4B47C] dark:hover:bg-[#D4B47C]/12 whitespace-nowrap"
                      >
                        <BookPlus className="h-3.5 w-3.5" />
                        تحويل إلى كتاب
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadStandaloneFile(file)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#5D6574] transition-colors hover:bg-[#F3EFE6] hover:text-[#141A24] dark:text-[#9FA8BA] dark:hover:bg-[#191F2C] dark:hover:text-[#F2EFE8]"
                        title="تنزيل"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingFile(file)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                        title="حذف الملف"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Modals */}
      <BookModal
        open={bookModalOpen}
        editingBook={editingBook}
        onClose={() => {
          setBookModalOpen(false);
          setEditingBook(null);
        }}
        onSave={handleSaveBookModal}
      />

      <ExportPdfModal
        book={exportingBook}
        onClose={() => setExportingBook(null)}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deletingBook)}
        title="حذف الكتاب"
        message={`هل أنت متأكد من حذف كتاب "${deletingBook?.title || ''}" بجميع صفحاته وملفاته؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="حذف نهائي"
        onConfirm={handleDeleteBook}
        onCancel={() => setDeletingBook(null)}
      />

      <ConfirmModal
        open={Boolean(deletingFile)}
        title="حذف الملف"
        message={`هل أنت متأكد من حذف الملف "${deletingFile?.name || ''}"؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="حذف نهائي"
        onConfirm={handleDeleteStandaloneFile}
        onCancel={() => setDeletingFile(null)}
      />

      <WriteOutsideModal
        open={writeOutsideOpen}
        isFullscreen={isFullscreen}
        onEnterFullscreen={enterFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onClose={() => setWriteOutsideOpen(false)}
      />

      <AddLinkModal
        open={addLinkOpen}
        onClose={() => setAddLinkOpen(false)}
        onImportFromUrl={handleImportFromUrl}
      />
    </div>
  );
}
