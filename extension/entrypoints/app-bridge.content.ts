import { defineContentScript } from 'wxt/utils/define-content-script';
import type { CartItem } from '../src/types';

const APP_SOURCE = 'meal-planner';
const EXTENSION_SOURCE = 'dunnes-cart-helper';

export default defineContentScript({
  matches: ['http://localhost/*', 'http://127.0.0.1/*'],
  runAt: 'document_start',
  main() {
    window.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const message = event.data as { source?: string; type?: string; requestId?: string; retailerCode?: string; items?: CartItem[] } | null;
      if (!message || message.source !== APP_SOURCE || !['stage-dunnes-cart', 'stage-retailer-cart'].includes(message.type ?? '')) return;
      const respond = (ok: boolean, reason?: string) => window.postMessage({
        source: message.type === 'stage-dunnes-cart' ? EXTENSION_SOURCE : 'meal-planner-cart-helper', retailerCode: message.retailerCode, type: 'stage-result', requestId: message.requestId, ok, reason,
      }, window.location.origin);
      try {
        chrome.runtime.sendMessage({ type: message.type, retailerCode: message.retailerCode, items: message.items }, (response: { ok?: boolean; reason?: string } | undefined) => {
          const ok = !chrome.runtime.lastError && response?.ok === true;
          respond(ok, ok ? undefined : response?.reason ?? 'Chrome could not reach the extension worker.');
        });
      } catch {
        respond(false, 'The extension connection is stale. Reload the extension and this page.');
      }
    });
  },
});
