import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CatalogDb } from './catalog-db.js';
import type { RetailerCode } from './schema.js';

export type BrowserSyncStore = 'tesco' | 'dunnes';

export interface SyncServerHandle {
  port: number;
  syncUrl: string;
  waitForCompletion: () => Promise<void>;
  close: () => Promise<void>;
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (origin.startsWith('chrome-extension://')) return true;
  try {
    const u = new URL(origin);
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch {
    return false;
  }
}

function readJsonBody(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = raw ? JSON.parse(raw) : {};
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function renderSyncHtml(stores: BrowserSyncStore[], skipTescoCategories: string[]): string {
  const storesJson = JSON.stringify(stores);
  const skipJson = JSON.stringify(skipTescoCategories);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Meal Planner – Catalog Sync</title>
  <style>
    body { font: 15px/1.5 system-ui, -apple-system, sans-serif; max-width: 640px; margin: 40px auto; padding: 0 20px; color: #111827; }
    .card { border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px; background: #f9fafb; }
    .counts { display: flex; gap: 16px; margin: 14px 0; font-weight: 600; }
    .warn { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 12px; border-radius: 8px; margin: 12px 0; display: none; }
    button { padding: 8px 16px; border-radius: 8px; border: 1px solid #d1d5db; background: #111827; color: #fff; font-weight: 600; cursor: pointer; margin-right: 8px; }
    button.secondary { background: #fff; color: #111827; }
    code { font-size: 13px; word-break: break-all; color: #4b5563; }
  </style>
</head>
<body>
  <h1>Meal Planner – Catalog Sync</h1>
  <div class="card">
    <p id="bridge-msg">Connecting to Meal Planner Chrome Extension...</p>
    <div id="pause-box" class="warn"></div>
    <div class="counts" id="counts"></div>
    <p>Pages ingested: <strong id="pages">0</strong><br/>Last page: <code id="last-url">—</code></p>
    <div>
      <button type="button" id="resume-btn">Start / Resume Sync</button>
      <button type="button" class="secondary" id="skip-btn">Skip Current Aisle</button>
      <button type="button" class="secondary" id="done-btn">Finish &amp; Close Server</button>
    </div>
  </div>
  <script>
    const stores = ${storesJson};
    const skipTescoCategories = ${skipJson};
    const bridgeMsg = document.getElementById('bridge-msg');
    const pauseBox = document.getElementById('pause-box');
    let acked = false;

    window.addEventListener('message', (e) => {
      if (e.source !== window || !e.data || e.data.source !== 'meal-planner-cart-helper') return;
      if (e.data.type === 'catalog-sync-ack') {
        acked = true;
        bridgeMsg.textContent = e.data.ok
          ? 'Extension connected — paginating ' + stores.join(', ') + ' food aisles automatically.'
          : 'Extension error: ' + (e.data.reason || 'unknown');
      }
    });

    function trigger(type) {
      window.postMessage({ source: 'meal-planner', type, stores, skipTescoCategories, endpoint: location.origin }, location.origin);
      setTimeout(() => {
        if (!acked) {
          bridgeMsg.textContent = 'Extension did not respond yet. Build & reload extension in chrome://extensions, then click Start / Resume Sync.';
        }
      }, 1500);
    }

    document.getElementById('resume-btn').onclick = () => trigger('resume-catalog-sync');
    document.getElementById('skip-btn').onclick = () => trigger('skip-catalog-sync-aisle');
    document.getElementById('done-btn').onclick = async () => {
      window.postMessage({ source: 'meal-planner', type: 'stop-catalog-sync' }, location.origin);
      await fetch('/api/complete', { method: 'POST' });
      bridgeMsg.textContent = 'Sync completed. You can close this tab.';
    };

    async function poll() {
      try {
        const res = await fetch('/api/status');
        const s = await res.json();
        document.getElementById('counts').textContent =
          'Asia Market: ' + s.counts['asia-market'] + ' · Tesco: ' + s.counts.tesco + ' · Dunnes: ' + s.counts.dunnes;
        document.getElementById('pages').textContent = String(s.pagesIngested);
        document.getElementById('last-url').textContent = s.lastPageUrl || '—';
        if (s.pausedReason) {
          pauseBox.style.display = 'block';
          pauseBox.textContent = 'Paused: ' + s.pausedReason + ' — check the open store tab, then click Start / Resume Sync.';
        } else {
          pauseBox.style.display = 'none';
        }
        if (s.done) {
          bridgeMsg.textContent = 'All requested stores finished syncing! You can close this tab.';
          return;
        }
      } catch {
        return;
      }
      setTimeout(poll, 1500);
    }

    trigger('start-catalog-sync');
    poll();
  </script>
</body>
</html>`;
}

export async function startCatalogSyncServer(options: {
  db: CatalogDb;
  stores: BrowserSyncStore[];
  port?: number;
  refresh?: boolean;
  onIngest?: (info: { retailerCode: BrowserSyncStore; upserted: number; pageUrl?: string }) => void;
  onPause?: (reason: string) => void;
}): Promise<SyncServerHandle> {
  let pagesIngested = 0;
  let lastPageUrl: string | null = null;
  let pausedReason: string | null = null;
  let done = false;

  let resolveDone!: () => void;
  const donePromise = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const sendJson = (res: ServerResponse, status: number, body: unknown, origin?: string) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8' };
    if (origin && isAllowedOrigin(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type';
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden origin' });
      return;
    }
    if (req.method === 'OPTIONS') {
      sendJson(res, 200, { ok: true }, origin);
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/sync') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderSyncHtml(options.stores, []));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      sendJson(
        res,
        200,
        {
          stores: options.stores,
          counts: options.db.countByRetailer(),
          pagesIngested,
          lastPageUrl,
          pausedReason,
          done,
        },
        origin,
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ingest') {
      try {
        const body = await readJsonBody(req);
        const retailerCode = body.retailerCode;
        if (retailerCode !== 'tesco' && retailerCode !== 'dunnes') {
          sendJson(res, 400, { ok: false, error: 'Invalid retailerCode' }, origin);
          return;
        }
        const category = typeof body.category === 'string' ? body.category : null;
        const pageUrl = typeof body.pageUrl === 'string' ? body.pageUrl : undefined;
        const rawItems = Array.isArray(body.items) ? body.items : [];

        const upserted = options.db.upsertProducts(
          rawItems.map((entry) => {
            const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
            return {
              retailerCode: retailerCode as RetailerCode,
              url: typeof rec.url === 'string' ? rec.url : '',
              title: typeof rec.title === 'string' ? rec.title : '',
              category,
            };
          }),
        );

        pagesIngested += 1;
        if (pageUrl) lastPageUrl = pageUrl;
        pausedReason = null;
        options.onIngest?.({ retailerCode, upserted, pageUrl });
        sendJson(res, 200, { ok: true, upserted, counts: options.db.countByRetailer() }, origin);
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Bad request' }, origin);
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/pause') {
      try {
        const body = await readJsonBody(req);
        const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'Store tab needs check';
        pausedReason = reason;
        options.onPause?.(reason);
        sendJson(res, 200, { ok: true }, origin);
      } catch {
        sendJson(res, 400, { ok: false }, origin);
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/complete') {
      done = true;
      sendJson(res, 200, { ok: true, counts: options.db.countByRetailer() }, origin);
      setImmediate(() => {
        server.close();
        resolveDone();
      });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' }, origin);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 4319, '127.0.0.1', () => resolve());
  });

  const actualPort = (server.address() as AddressInfo).port;
  const syncUrl = `http://127.0.0.1:${actualPort}/sync`;

  return {
    port: actualPort,
    syncUrl,
    waitForCompletion: () => donePromise,
    close: () =>
      new Promise<void>((resolve) => {
        if (!server.listening) {
          resolveDone();
          resolve();
          return;
        }
        server.close(() => {
          resolveDone();
          resolve();
        });
      }),
  };
}
