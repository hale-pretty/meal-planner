import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogDb } from '../src/catalog-db.js';

describe('CatalogDb.deleteByRetailer', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deletes only the specified retailer rows and preserves others', () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalog-db-test-'));
    tempDirs.push(dir);
    const db = new CatalogDb(join(dir, 'test.sqlite'));
    try {
      db.upsertProducts([
        { url: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/milk-id-1', title: 'Dunnes Milk' },
        { url: 'https://www.tesco.ie/groceries/en-IE/products/100', title: 'Tesco Butter' },
        { url: 'https://www.asiamarket.ie/products/soy-sauce', title: 'Asia Soy Sauce' },
      ]);
      expect(db.countByRetailer()).toEqual({ 'asia-market': 1, tesco: 1, dunnes: 1 });

      const deleted = db.deleteByRetailer(['dunnes']);
      expect(deleted).toBe(1);
      expect(db.countByRetailer()).toEqual({ 'asia-market': 1, tesco: 1, dunnes: 0 });

      const deletedAll = db.deleteByRetailer();
      expect(deletedAll).toBe(2);
      expect(db.countByRetailer()).toEqual({ 'asia-market': 0, tesco: 0, dunnes: 0 });
    } finally {
      db.close();
    }
  });
});
