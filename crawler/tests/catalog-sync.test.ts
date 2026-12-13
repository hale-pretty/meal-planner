import { describe, expect, it } from 'vitest';
import { CatalogDb } from '../src/catalog-db.js';
import { indexUnembeddedProducts } from '../src/embeddings.js';
import { crawlAsiaMarketCatalog } from '../src/retailers.js';
import { startCatalogSyncServer } from '../src/sync-server.js';

describe('CatalogDb SQLite store', () => {
  it('canonicalizes URLs, deduplicates titles, and preserves categories across upserts', () => {
    const db = new CatalogDb(':memory:');
    try {
      const count = db.upsertProducts([
        {
          url: 'https://www.tesco.ie/groceries/en-IE/products/291234567?source=grid',
          title: 'View',
          category: 'Fresh Food',
        },
        {
          url: 'https://www.tesco.ie/groceries/en-IE/products/291234567',
          title: 'Tesco Cypriot Halloumi 225G',
        },
        {
          url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/dunnes-vegan-mayo-270g-id-100999888',
          title: 'Dunnes Stores Plant Based Vegan Mayo 270g - Dunnes Stores',
          category: 'Pantry',
        },
        {
          url: 'https://www.tesco.ie/groceries/en-IE/shop/fresh-food/all',
          title: 'Non-product category link should be ignored',
        },
      ]);

      expect(count).toBe(2);
      expect(db.countByRetailer()).toEqual({ 'asia-market': 0, tesco: 1, dunnes: 1 });

      const tescoItems = db.listProducts('tesco');
      expect(tescoItems).toHaveLength(1);
      expect(tescoItems[0]).toMatchObject({
        retailerCode: 'tesco',
        productUrl: 'https://www.tesco.ie/groceries/en-IE/products/291234567',
        title: 'Tesco Cypriot Halloumi 225G',
        category: 'Fresh Food',
      });

      // Second upsert without category preserves existing category via COALESCE
      db.upsertProducts([
        {
          url: 'https://www.dunnesstoresgrocery.com/product/dunnes-vegan-mayo-270g-id-100999888',
          title: 'Dunnes Stores Plant Based Vegan Mayo 270g',
        },
      ]);
      expect(db.listProducts('dunnes')[0]).toMatchObject({
        title: 'Dunnes Stores Plant Based Vegan Mayo 270g',
        category: 'Pantry',
      });
    } finally {
      db.close();
    }
  });

  it('incrementally embeds only new or renamed rows in SQLite', async () => {
    const db = new CatalogDb(':memory:');
    try {
      db.upsertProducts([
        { url: 'https://www.tesco.ie/shop/en-IE/products/291234567', title: 'Tesco Halloumi 225G' },
      ]);
      const mockEmbedder = {
        embedBatch: async (texts: string[]) => texts.map(() => new Float32Array([0.6, 0.8])),
      };
      expect(await indexUnembeddedProducts({ db, embedder: mockEmbedder })).toBe(1);
      expect(await indexUnembeddedProducts({ db, embedder: mockEmbedder })).toBe(0);
    } finally {
      db.close();
    }
  });
});

describe('crawlAsiaMarketCatalog', () => {
  it('paginates /products.json, skips out-of-stock items, and handles multi-variant URLs', async () => {
    const db = new CatalogDb(':memory:');
    try {
      const page1Products = Array.from({ length: 250 }, (_, idx) => ({
        handle: `item-${idx + 1}`,
        title: `Asia Market Item ${idx + 1} 200g`,
        product_type: 'Pantry',
        variants: [{ id: 1000 + idx, title: 'Default Title', available: idx !== 0 }],
      }));
      const page2Products = [
        {
          handle: 'lee-kum-kee-soy-sauce',
          title: 'Lee Kum Kee Light Soy Sauce',
          product_type: 'Sauces',
          variants: [
            { id: 501, title: '150ml', available: true },
            { id: 502, title: '500ml', available: true },
            { id: 503, title: '1.9L', available: false },
          ],
        },
      ];

      const requestedUrls: string[] = [];
      const mockFetch = (async (input: string | URL | Request) => {
        const url = String(input);
        requestedUrls.push(url);
        const page = Number(new URL(url).searchParams.get('page'));
        const products = page === 1 ? page1Products : page === 2 ? page2Products : [];
        return new Response(JSON.stringify({ products }), { status: 200 });
      }) as typeof fetch;

      const res = await crawlAsiaMarketCatalog({ db, fetchImpl: mockFetch, delayMs: 0 });
      expect(requestedUrls).toHaveLength(2);
      expect(res.pagesCrawled).toBe(2);
      // 249 available on page 1 + 2 available variants on page 2 = 251
      expect(db.countByRetailer()['asia-market']).toBe(251);

      const multi = db
        .listProducts('asia-market')
        .filter((p) => p.productUrl.includes('lee-kum-kee-soy-sauce'));
      expect(multi).toEqual([
        expect.objectContaining({
          productUrl: 'https://www.asiamarket.ie/products/lee-kum-kee-soy-sauce?variant=501',
          title: 'Lee Kum Kee Light Soy Sauce (150ml)',
          category: 'Sauces',
        }),
        expect.objectContaining({
          productUrl: 'https://www.asiamarket.ie/products/lee-kum-kee-soy-sauce?variant=502',
          title: 'Lee Kum Kee Light Soy Sauce (500ml)',
          category: 'Sauces',
        }),
      ]);
    } finally {
      db.close();
    }
  });

  it('stops immediately on HTTP 403 or 429', async () => {
    const db = new CatalogDb(':memory:');
    try {
      const mockFetch = (async () => new Response('Forbidden', { status: 403 })) as typeof fetch;
      await expect(crawlAsiaMarketCatalog({ db, fetchImpl: mockFetch, delayMs: 0 })).rejects.toThrow(/HTTP 403/);
    } finally {
      db.close();
    }
  });
});

describe('startCatalogSyncServer localhost mailbox', () => {
  it('ingests extension batches into SQLite, blocks external origins, and completes cleanly', async () => {
    const db = new CatalogDb(':memory:');
    const srv = await startCatalogSyncServer({ db, stores: ['tesco', 'dunnes'], port: 0 });
    const base = `http://127.0.0.1:${srv.port}`;

    try {
      // External website origin is rejected
      const forbidden = await fetch(`${base}/api/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://malicious.example.com' },
        body: JSON.stringify({ retailerCode: 'tesco', items: [] }),
      });
      expect(forbidden.status).toBe(403);

      // Chrome extension origin is accepted
      const ingestRes = await fetch(`${base}/api/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://abcdefghijklmnop' },
        body: JSON.stringify({
          retailerCode: 'tesco',
          category: 'Food Cupboard',
          pageUrl: 'https://www.tesco.ie/groceries/en-IE/shop/food-cupboard/all?page=1',
          items: [
            { url: 'https://www.tesco.ie/groceries/en-IE/products/300111222', title: "Hellmann's Vegan Mayo 270g" },
          ],
        }),
      });
      expect(ingestRes.status).toBe(200);
      const body = (await ingestRes.json()) as { ok: boolean; upserted: number };
      expect(body).toMatchObject({ ok: true, upserted: 1 });
      expect(db.countByRetailer().tesco).toBe(1);

      // Pause endpoint updates status
      await fetch(`${base}/api/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://abcdefghijklmnop' },
        body: JSON.stringify({ reason: 'Cookie banner needs confirmation' }),
      });
      const status = (await (await fetch(`${base}/api/status`)).json()) as { pausedReason: string | null };
      expect(status.pausedReason).toContain('Cookie banner');

      // Complete shuts down server and resolves waitForCompletion
      const doneRes = await fetch(`${base}/api/complete`, { method: 'POST' });
      expect(doneRes.status).toBe(200);
      await srv.waitForCompletion();
    } finally {
      await srv.close();
      db.close();
    }
  });
});
