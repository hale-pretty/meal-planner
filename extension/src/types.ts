import type { RetailerCode } from './retailers';
import type { CatalogSyncStore, DiscoveredDepartment, ScrapedCatalogProduct } from './catalog-scraper';
export interface CartItem {
  ingredientName: string;
  productName: string;
  productUrl: string;
  packs: number;
}

export type ItemState = 'pending' | 'adding' | 'manual' | 'attempted' | 'manually-reviewed';

export interface PendingStoreBatch {
  retailerCode: RetailerCode;
  items: CartItem[];
}

export interface CartQueue {
  retailerCode: RetailerCode | null;
  items: CartItem[];
  states: ItemState[];
  index: number;
  tabId: number | null;
  started: boolean;
  pendingStores?: PendingStoreBatch[];
}

export const EMPTY_QUEUE: CartQueue = {
  retailerCode: null, items: [], states: [], index: 0, tabId: null, started: false, pendingStores: [],
};

export type ExtensionMessage =
  | { type: 'stage-retailer-cart'; retailerCode: RetailerCode; items: unknown }
  | { type: 'stage-multi-retailer-cart'; batches: unknown }
  | { type: 'get-queue' }
  | { type: 'focus-queue' }
  | { type: 'claim-current-item' }
  | { type: 'check-current-item' }
  | { type: 'finish-current-item'; result: 'manual' | 'attempted' }
  | { type: 'continue-after-manual' }
  | { type: 'clear-queue' }
  | { type: 'start-catalog-sync'; stores: CatalogSyncStore[]; endpoint: string; skipTescoCategories?: string[] }
  | { type: 'resume-catalog-sync'; stores?: CatalogSyncStore[]; endpoint?: string; skipTescoCategories?: string[] }
  | { type: 'skip-catalog-sync-aisle' }
  | { type: 'stop-catalog-sync' }
  | { type: 'claim-catalog-sync-page' }
  | {
      type: 'ingest-catalog-sync-batch';
      pageUrl: string;
      items: ScrapedCatalogProduct[];
    }
  | {
      type: 'report-catalog-sync-page';
      pageUrl: string;
      items: ScrapedCatalogProduct[];
      nextPageUrl: string | null;
      discoveredDepartments: DiscoveredDepartment[];
    };
