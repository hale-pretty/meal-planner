import { defineContentScript } from 'wxt/utils/define-content-script';
import type { CartItem } from '../src/types';

const APP_SOURCE = 'meal-planner';
const EXTENSION_SOURCE = 'meal-planner-cart-helper';

export default defineContentScript({
  matches: ['http://localhost/*', 'http://127.0.0.1/*'],
  runAt: 'document_start',
  main() {
    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const message = event.data as {
        source?: string;
        type?: string;
        requestId?: string;
        retailerCode?: string;
        items?: CartItem[];
        batches?: { retailerCode?: string; items?: CartItem[] }[];
        stores?: ('tesco' | 'dunnes')[];
        endpoint?: string;
        skipTescoCategories?: string[];
      } | null;
      if (!message || message.source !== APP_SOURCE) return;

      if (
        message.type === 'start-catalog-sync' ||
        message.type === 'resume-catalog-sync' ||
        message.type === 'skip-catalog-sync-aisle' ||
        message.type === 'stop-catalog-sync'
      ) {
        try {
          chrome.runtime.sendMessage(
            {
              type: message.type,
              stores: message.stores,
              endpoint: message.endpoint,
              skipTescoCategories: message.skipTescoCategories,
            },
            (response: { ok?: boolean; reason?: string } | undefined) => {
              const ok = !chrome.runtime.lastError && response?.ok === true;
              window.postMessage(
                {
                  source: EXTENSION_SOURCE,
                  type: 'catalog-sync-ack',
                  ok,
                  reason: ok ? undefined : response?.reason ?? 'Chrome could not reach the extension worker.',
                },
                window.location.origin,
              );
            },
          );
        } catch {
          window.postMessage(
            { source: EXTENSION_SOURCE, type: 'catalog-sync-ack', ok: false, reason: 'Reload extension and page.' },
            window.location.origin,
          );
        }
        return;
      }

      if (message.type === 'stage-multi-retailer-cart') {
        const respondMulti = (ok: boolean, reason?: string) => window.postMessage({
          source: EXTENSION_SOURCE, type: 'stage-multi-result', requestId: message.requestId, ok, reason,
        }, window.location.origin);
        try {
          chrome.runtime.sendMessage({ type: 'stage-multi-retailer-cart', batches: message.batches }, (response: { ok?: boolean; reason?: string } | undefined) => {
            const ok = !chrome.runtime.lastError && response?.ok === true;
            respondMulti(ok, ok ? undefined : response?.reason ?? 'Chrome could not reach the extension worker.');
          });
        } catch {
          respondMulti(false, 'The extension connection is stale. Reload the extension and this page.');
        }
        return;
      }

      if (message.type !== 'stage-retailer-cart') return;
      const respond = (ok: boolean, reason?: string) => window.postMessage({
        source: EXTENSION_SOURCE, retailerCode: message.retailerCode, type: 'stage-result', requestId: message.requestId, ok, reason,
      }, window.location.origin);
      try {
        chrome.runtime.sendMessage({ type: 'stage-retailer-cart', retailerCode: message.retailerCode, items: message.items }, (response: { ok?: boolean; reason?: string } | undefined) => {
          const ok = !chrome.runtime.lastError && response?.ok === true;
          respond(ok, ok ? undefined : response?.reason ?? 'Chrome could not reach the extension worker.');
        });
      } catch {
        respond(false, 'The extension connection is stale. Reload the extension and this page.');
      }
    });
  },
});
