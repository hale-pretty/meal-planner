import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { canonicalizeRetailerProductUrl } from './retailers.js';
import type { RetailerCode } from './schema.js';

export interface CatalogDbInput {
  retailerCode?: RetailerCode;
  url: string;
  title: string;
  category?: string | null;
}

export interface CatalogDbRecord {
  retailerCode: RetailerCode;
  productUrl: string;
  title: string;
  category: string | null;
  updatedAt: string;
}

export class CatalogDb {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec(`
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS retailer_products (
        retailer_code  TEXT NOT NULL,
        product_url    TEXT NOT NULL,
        title          TEXT NOT NULL,
        category       TEXT,
        updated_at     TEXT NOT NULL,
        embedding      BLOB,
        embedded_title TEXT,
        PRIMARY KEY (retailer_code, product_url)
      );
      CREATE INDEX IF NOT EXISTS idx_retailer_products_retailer
        ON retailer_products (retailer_code);
      CREATE TABLE IF NOT EXISTS rag_cache (
        ingredient_code TEXT NOT NULL,
        retailer_code   TEXT NOT NULL,
        candidates_hash TEXT NOT NULL,
        valid_indices   TEXT NOT NULL,
        reason          TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        PRIMARY KEY (ingredient_code, retailer_code, candidates_hash)
      );
    `);

    const cols = new Set(
      (this.db.prepare('PRAGMA table_info(retailer_products)').all() as { name: string }[]).map((c) => c.name),
    );
    if (!cols.has('embedding')) {
      this.db.exec('ALTER TABLE retailer_products ADD COLUMN embedding BLOB;');
    }
    if (!cols.has('embedded_title')) {
      this.db.exec('ALTER TABLE retailer_products ADD COLUMN embedded_title TEXT;');
    }
  }

  upsertProducts(items: CatalogDbInput[], updatedAt = new Date().toISOString()): number {
    const deduped = new Map<string, CatalogDbRecord>();
    for (const item of items) {
      if (!item || typeof item.url !== 'string' || typeof item.title !== 'string') continue;
      let canonical: { retailerCode: RetailerCode; productUrl: string };
      try {
        canonical = canonicalizeRetailerProductUrl(item.url);
      } catch {
        continue;
      }
      if (item.retailerCode && item.retailerCode !== canonical.retailerCode) continue;

      const cleanTitle = item.title
        .replace(/\u00a0/g, ' ')
        .replace(/\s+-\s+Dunnes Stores$/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200);
      if (cleanTitle.length < 2) continue;

      const cleanCategory =
        typeof item.category === 'string' && item.category.trim().length > 0
          ? item.category.trim().slice(0, 120)
          : null;

      const key = `${canonical.retailerCode}\u0000${canonical.productUrl}`;
      const prev = deduped.get(key);
      if (!prev || cleanTitle.length >= prev.title.length) {
        deduped.set(key, {
          retailerCode: canonical.retailerCode,
          productUrl: canonical.productUrl,
          title: cleanTitle,
          category: cleanCategory ?? prev?.category ?? null,
          updatedAt,
        });
      }
    }

    if (deduped.size === 0) return 0;

    const stmt = this.db.prepare(`
      INSERT INTO retailer_products (retailer_code, product_url, title, category, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (retailer_code, product_url) DO UPDATE SET
        title      = excluded.title,
        category   = COALESCE(excluded.category, retailer_products.category),
        updated_at = excluded.updated_at
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of deduped.values()) {
        stmt.run(row.retailerCode, row.productUrl, row.title, row.category, row.updatedAt);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return deduped.size;
  }

  listUnembeddedProducts(): CatalogDbRecord[] {
    const rows = this.db
      .prepare(
        `SELECT retailer_code, product_url, title, category, updated_at
         FROM retailer_products
         WHERE embedding IS NULL OR embedded_title IS NOT title
         ORDER BY retailer_code, product_url`,
      )
      .all() as {
      retailer_code: RetailerCode;
      product_url: string;
      title: string;
      category: string | null;
      updated_at: string;
    }[];
    return rows.map((r) => ({
      retailerCode: r.retailer_code,
      productUrl: r.product_url,
      title: r.title,
      category: r.category,
      updatedAt: r.updated_at,
    }));
  }

  saveEmbeddings(
    entries: { retailerCode: RetailerCode; productUrl: string; embeddedTitle: string; vector: Float32Array }[],
  ): void {
    if (entries.length === 0) return;
    const stmt = this.db.prepare(
      `UPDATE retailer_products
       SET embedding = ?, embedded_title = ?
       WHERE retailer_code = ? AND product_url = ?`,
    );
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const e of entries) {
        const bytes = new Uint8Array(e.vector.buffer, e.vector.byteOffset, e.vector.byteLength);
        stmt.run(bytes, e.embeddedTitle, e.retailerCode, e.productUrl);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  countByRetailer(): Record<RetailerCode, number> {
    const counts: Record<RetailerCode, number> = { 'asia-market': 0, tesco: 0, dunnes: 0 };
    const rows = this.db
      .prepare('SELECT retailer_code, COUNT(*) AS cnt FROM retailer_products GROUP BY retailer_code')
      .all() as { retailer_code: string; cnt: number | bigint }[];
    for (const row of rows) {
      if (row.retailer_code in counts) {
        counts[row.retailer_code as RetailerCode] = Number(row.cnt);
      }
    }
    return counts;
  }

  deleteByRetailer(retailerCodes?: RetailerCode[]): number {
    if (!retailerCodes || retailerCodes.length === 0) {
      const result = this.db.prepare('DELETE FROM retailer_products').run();
      return Number(result.changes);
    }
    const stmt = this.db.prepare('DELETE FROM retailer_products WHERE retailer_code = ?');
    let deleted = 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const code of retailerCodes) {
        const result = stmt.run(code);
        deleted += Number(result.changes);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return deleted;
  }

  listProducts(retailerCode?: RetailerCode): CatalogDbRecord[] {
    const sql = retailerCode
      ? 'SELECT retailer_code, product_url, title, category, updated_at FROM retailer_products WHERE retailer_code = ? ORDER BY product_url'
      : 'SELECT retailer_code, product_url, title, category, updated_at FROM retailer_products ORDER BY retailer_code, product_url';
    const rows = (retailerCode ? this.db.prepare(sql).all(retailerCode) : this.db.prepare(sql).all()) as {
      retailer_code: RetailerCode;
      product_url: string;
      title: string;
      category: string | null;
      updated_at: string;
    }[];
    return rows.map((r) => ({
      retailerCode: r.retailer_code,
      productUrl: r.product_url,
      title: r.title,
      category: r.category,
      updatedAt: r.updated_at,
    }));
  }

  close(): void {
    this.db.close();
  }
}
