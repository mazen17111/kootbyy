import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import 'dotenv/config';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 5;
const MAX_FILE_BYTES = 30 * 1024 * 1024; // 30 MB
const FETCH_TIMEOUT_MS = 18_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 25;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // "this network"
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (ipVersion === 6) {
    if (clean === '::' || clean === '::1') return true;
    // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
      return true;
    }
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

function normalizePublicFileUrl(raw: string): string {
  const parsed = new URL(raw);
  const host = parsed.hostname.toLowerCase();

  // Google Drive share link -> direct download URL
  if (host === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idParam;
    if (fileId && /^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    }
  }

  // Dropbox share link -> direct download
  if (host === 'www.dropbox.com' || host === 'dropbox.com') {
    parsed.searchParams.set('dl', '1');
    return parsed.toString();
  }

  // GitHub blob link -> raw file link
  if (host === 'github.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 5 && parts[2] === 'blob') {
      const owner = parts[0];
      const repo = parts[1];
      const branch = parts[3];
      const filePath = parts.slice(4).join('/');
      return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
    }
  }

  return parsed.toString();
}

async function assertSafePublicUrl(urlString: string): Promise<URL> {
  if (!urlString || urlString.length > MAX_URL_LENGTH) {
    throw new Error('INVALID_URL');
  }
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    throw new Error('INVALID_URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('UNSUPPORTED_SCHEME');
  }
  if (parsed.username || parsed.password) {
    throw new Error('INVALID_URL');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('BLOCKED_HOST');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('BLOCKED_HOST');
    }
    return parsed;
  }

  const resolved = await dns.lookup(hostname, { all: true, verbatim: true });
  if (resolved.length === 0) {
    throw new Error('DNS_FAILED');
  }
  for (const rec of resolved) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('BLOCKED_HOST');
    }
  }

  return parsed;
}

function deriveFileName(urlObj: URL, contentDisposition: string | null, detectedMime: string): string {
  if (contentDisposition) {
    const utf8Match = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
    if (utf8Match?.[1]) {
      try {
        return decodeURIComponent(utf8Match[1].trim()).replace(/[/\\:*?"<>|]+/g, '_').slice(0, 120);
      } catch {
        // Fallback below
      }
    }
    const plainMatch = contentDisposition.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
    if (plainMatch?.[1]) {
      return plainMatch[1].trim().replace(/[/\\:*?"<>|]+/g, '_').slice(0, 120);
    }
  }

  const base = path.posix.basename(urlObj.pathname || '') || 'ملف-من-رابط';
  const cleaned = decodeURIComponent(base).replace(/[/\\:*?"<>|]+/g, '_').trim();
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(cleaned);
  if (hasExt && cleaned !== 'uc') {
    return cleaned.slice(0, 120);
  }
  const ext =
    detectedMime === 'application/pdf'
      ? '.pdf'
      : detectedMime === 'image/png'
        ? '.png'
        : detectedMime === 'image/webp'
          ? '.webp'
          : detectedMime === 'image/gif'
            ? '.gif'
            : '.jpg';
  return `${cleaned === 'uc' ? 'ملف-من-رابط' : cleaned}${ext}`.slice(0, 120);
}

function sniffMimeType(bytes: Uint8Array, headerMime: string, urlPath: string): string | null {
  const cleanHeader = (headerMime || '').split(';')[0].trim().toLowerCase();

  // Check PDF magic bytes: "%PDF-"
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // PNG magic bytes
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }

  // JPEG magic bytes
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF magic bytes
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }

  // WEBP magic bytes: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  if (cleanHeader === 'application/pdf') return 'application/pdf';
  if (ALLOWED_IMAGE_MIMES.has(cleanHeader)) {
    return cleanHeader === 'image/jpg' ? 'image/jpeg' : cleanHeader;
  }

  // Some servers send octet-stream for PDFs
  if (cleanHeader === 'application/octet-stream' && urlPath.toLowerCase().endsWith('.pdf')) {
    return 'application/pdf';
  }

  return null;
}

async function readStreamWithLimit(response: globalThis.Response, maxBytes: number): Promise<Uint8Array> {
  const lenHeader = response.headers.get('content-length');
  if (lenHeader) {
    const parsedLen = Number(lenHeader);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new Error('FILE_TOO_LARGE');
    }
  }

  if (!response.body) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) throw new Error('FILE_TOO_LARGE');
    return new Uint8Array(ab);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('FILE_TOO_LARGE');
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function handleFetchFile(req: Request, res: Response): Promise<void> {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(clientIp)) {
    res.status(429).json({ error: 'طلبات كثيرة جدًا. انتظر لحظة ثم أعد المحاولة.' });
    return;
  }

  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'يرجى إدخال رابط ملف صالح.' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let currentUrl = normalizePublicFileUrl(rawUrl);
    let finalUrlObj = await assertSafePublicUrl(currentUrl);
    let upstreamRes: globalThis.Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      finalUrlObj = await assertSafePublicUrl(currentUrl);
      upstreamRes = await fetch(finalUrlObj.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'application/pdf,image/png,image/jpeg,image/webp,image/gif,*/*;q=0.5',
          'User-Agent': 'KutubiDocumentViewer/1.0',
        },
      });

      if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
        const loc = upstreamRes.headers.get('location');
        if (!loc || hop === MAX_REDIRECTS) {
          res.status(502).json({ error: 'تعذّر تتبع رابط الملف. تأكد من أن الرابط مباشر ومتاح للعامة.' });
          return;
        }
        currentUrl = new URL(loc, finalUrlObj).toString();
        continue;
      }
      break;
    }

    if (!upstreamRes || !upstreamRes.ok) {
      res.status(502).json({
        error: 'تعذّر تحميل الملف من هذا الرابط. تأكد من أنه صحيح ومتاح للعرض العام.',
      });
      return;
    }

    const bytes = await readStreamWithLimit(upstreamRes, MAX_FILE_BYTES);
    const detectedMime = sniffMimeType(
      bytes,
      upstreamRes.headers.get('content-type') || '',
      finalUrlObj.pathname
    );

    if (!detectedMime) {
      res.status(415).json({
        error:
          'هذا الرابط لا يشير إلى ملف PDF أو صورة مباشرة. استخدم رابطًا مباشرًا لملف PDF أو صورة (PNG/JPG/WEBP)، أو تأكد أن رابط المشاركة عام.',
      });
      return;
    }

    const fileName = deriveFileName(
      finalUrlObj,
      upstreamRes.headers.get('content-disposition'),
      detectedMime
    );

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', detectedMime);
    res.setHeader('Content-Length', String(bytes.byteLength));
    res.setHeader('X-Kutubi-File-Name', encodeURIComponent(fileName));
    res.setHeader('X-Kutubi-Final-Url', encodeURIComponent(finalUrlObj.toString()));
    res.status(200).send(Buffer.from(bytes));
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (err instanceof Error && err.name === 'AbortError') {
      res.status(504).json({ error: 'استغرق تحميل الملف وقتًا أطول من اللازم. جرّب رابطًا أصغر أو أعد المحاولة.' });
      return;
    }
    if (code === 'FILE_TOO_LARGE') {
      res.status(413).json({ error: 'حجم الملف أكبر من الحد المسموح (30 ميجابايت).' });
      return;
    }
    if (code === 'INVALID_URL' || code === 'UNSUPPORTED_SCHEME') {
      res.status(400).json({ error: 'يرجى إدخال رابط يبدأ بـ http:// أو https:// بشكل صحيح.' });
      return;
    }
    if (code === 'BLOCKED_HOST') {
      res.status(403).json({ error: 'لا يمكن تحميل الروابط الداخلية أو الخاصة لأسباب الأمان.' });
      return;
    }
    res.status(502).json({
      error: 'تعذّر الوصول إلى الرابط المطلوب. تأكد من الاتصال بالإنترنت ومن صحة الرابط.',
    });
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '16kb' }));

  app.post('/api/fetch-file', (req, res) => {
    void handleFetchFile(req, res);
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kutubi server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
