import type { Book, StandaloneFile } from '../types/book';

const DB_NAME = 'kutubi_library_db';
const DB_VERSION = 3;
const STORE_BOOKS = 'books';
const STORE_FILES = 'standalone_files';
const STORE_META = 'meta';
const STORE_RAW_PDFS = 'raw_pdfs';

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;

  cachedDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error);
    };

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_RAW_PDFS)) {
        db.createObjectStore(STORE_RAW_PDFS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
  });

  return cachedDbPromise;
}

export async function saveRawPdf(id: string, name: string, data: ArrayBuffer): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RAW_PDFS, 'readwrite');
    const store = tx.objectStore(STORE_RAW_PDFS);
    const req = store.put({ id, name, data, updatedAt: Date.now() });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getRawPdf(id: string): Promise<{ id: string; name: string; data: ArrayBuffer } | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RAW_PDFS, 'readonly');
    const store = tx.objectStore(STORE_RAW_PDFS);
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteRawPdf(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RAW_PDFS, 'readwrite');
    const store = tx.objectStore(STORE_RAW_PDFS);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getAllBooks(): Promise<Book[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readonly');
    const store = tx.objectStore(STORE_BOOKS);
    const req = store.getAll();
    req.onsuccess = () => {
      const books = (req.result as Book[]) || [];
      books.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(books);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveBook(book: Book): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    const store = tx.objectStore(STORE_BOOKS);
    const req = store.put(book);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function deleteBookById(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    const store = tx.objectStore(STORE_BOOKS);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getAllStandaloneFiles(): Promise<StandaloneFile[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const store = tx.objectStore(STORE_FILES);
    const req = store.getAll();
    req.onsuccess = () => {
      const files = (req.result as StandaloneFile[]) || [];
      files.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(files);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveStandaloneFile(file: StandaloneFile): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    const store = tx.objectStore(STORE_FILES);
    const req = store.put(file);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function deleteStandaloneFileById(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    const store = tx.objectStore(STORE_FILES);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function hasSeededLibrary(): Promise<boolean> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const store = tx.objectStore(STORE_META);
    const req = store.get('seeded_v1');
    req.onsuccess = () => resolve(Boolean(req.result?.value));
    req.onerror = () => reject(req.error);
  });
}

export async function markLibrarySeeded(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    const req = store.put({ key: 'seeded_v1', value: true });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/**
 * Helper to resolve which cover image should be displayed for a book.
 * Honors `useFirstImageAsCover`: if enabled, picks the first image page's background.
 */
export function resolveBookCoverImage(book: Book): string | undefined {
  if (book.useFirstImageAsCover) {
    const firstImagePage = book.pages.find((p) => Boolean(p.backgroundImage));
    if (firstImagePage?.backgroundImage) {
      return firstImagePage.backgroundImage;
    }
  }
  return book.coverImage;
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
}

export function formatArabicDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function formatPageCount(count: number): string {
  if (count === 0) return 'بدون صفحات';
  if (count === 1) return 'صفحة واحدة';
  if (count === 2) return 'صفحتان';
  if (count >= 3 && count <= 10) return `${count} صفحات`;
  return `${count} صفحة`;
}
