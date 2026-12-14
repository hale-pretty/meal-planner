import { useCallback, useEffect, useState } from 'react';
import type { CartQueue } from '../../src/types';
import { EMPTY_QUEUE } from '../../src/types';
import { RETAILER_NAMES } from '../../src/retailers';

function send(message: object): Promise<{ queue?: CartQueue; ok?: boolean; done?: boolean; tabOpen?: boolean; pageMatches?: boolean } | undefined> {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, (response) => {
    if (chrome.runtime.lastError) resolve(undefined);
    else resolve(response);
  }));
}

export default function Popup() {
  const [queue, setQueue] = useState<CartQueue>(EMPTY_QUEUE);
  const [targetTabOpen, setTargetTabOpen] = useState(false);
  const [targetPageMatches, setTargetPageMatches] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    const response = await send({ type: 'get-queue' });
    setQueue(response?.queue ?? EMPTY_QUEUE);
    setTargetTabOpen(response?.tabOpen ?? false);
    setTargetPageMatches(response?.pageMatches ?? false);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const store = queue.retailerCode ? RETAILER_NAMES[queue.retailerCode] : 'store';
  const current = queue.items[queue.index];
  const currentState = queue.states[queue.index];
  const summary = queue.items.length
    ? queue.started
      ? currentState === 'manual' ? `Product ${queue.index + 1} of ${queue.items.length} needs your check. Check the basket, add it on ${store} if missing, then click “I checked and added it manually — continue”.`
        : !targetTabOpen ? `The ${store} tab was closed. Clear this staged list, then return to Meal Planner to start it again.`
          : currentState === 'adding' ? `Adding product ${queue.index + 1} of ${queue.items.length}. Leave the ${store} tab open; it should continue automatically.`
            : !targetPageMatches ? `Product ${queue.index + 1} of ${queue.items.length} is ready. Open it in ${store} to continue.`
              : `Product ${queue.index + 1} of ${queue.items.length} is ready. The helper should start automatically; if it does not, reopen this product.`
      : queue.index >= queue.items.length ? 'Finished sending the selected products. Check the basket quantities before checkout.'
        : 'Products are ready. Return to Meal Planner to start the list.'
    : `No products are in progress. In Meal Planner, choose products from Dunnes, Tesco or Asia Market and use that store’s cart button.`;

  const openLabel = currentState === 'manual' ? `Open ${store} to check this item`
    : currentState === 'adding' ? `Show current ${store} product`
      : !targetPageMatches ? `Open ${current?.ingredientName ?? 'current product'} in ${store}`
        : 'Reopen current product';

  async function focusQueue() {
    const response = await send({ type: 'focus-queue' });
    if (!response?.ok) setError(`The ${store} tab is no longer open.`);
    else window.close();
  }
  async function continueManual() {
    setError('');
    const response = await send({ type: 'continue-after-manual' });
    if (!response?.ok) setError('Could not continue. Check the current product page and try again.');
    else if (response.done) setError(`All add actions have been sent. Check your ${store} basket.`);
    await refresh();
  }
  async function clearQueue() { await send({ type: 'clear-queue' }); await refresh(); }

  return <main>
    <h1>Meal Planner Cart Helper</h1>
    <p className="intro">After you start the list in Meal Planner, the helper opens each product and adds the requested packs automatically. Keep the {store} tab open. Check each quantity in the basket before checkout.</p>
    <p role="status">{summary}</p>
    {(queue.pendingStores?.length ?? 0) > 0 && (
      <p className="note">Up next: {queue.pendingStores!.map((b) => `${RETAILER_NAMES[b.retailerCode]} (${b.items.length})`).join(' → ')}</p>
    )}
    {current && <p className="current">Current: {current.ingredientName} — {current.productName} ({current.packs} pack{current.packs === 1 ? '' : 's'})</p>}
    <ol>{queue.items.map((item, index) => {
      const state = queue.states[index];
      const label = state === 'attempted' ? ' · added; moving on' : state === 'manual' ? ' · needs your check' : state === 'manually-reviewed' ? ' · you confirmed it' : state === 'adding' ? ' · adding now' : state === 'pending' && queue.started && index === queue.index ? ' · ready next' : '';
      return <li key={`${item.productUrl}-${index}`}>{item.ingredientName}: {item.productName}<span>{item.packs} pack{item.packs === 1 ? '' : 's'}{label}{queue.started && index === queue.index ? ' · current' : ''}</span></li>;
    })}</ol>
    <div className="actions">
      <button type="button" disabled={queue.tabId === null || !queue.started || !targetTabOpen} onClick={() => void focusQueue()}>{openLabel}</button>
      <button type="button" className="secondary" disabled={!queue.started || currentState !== 'manual'} onClick={() => void continueManual()}>I checked and added it manually — continue</button>
      <button type="button" className="secondary" disabled={!queue.items.length} onClick={() => void clearQueue()}>Clear staged list</button>
    </div>
    <p className="note">If a product stops, check whether {store} added it. Add it on {store} if it is missing, then confirm to continue. Checkout and payment stay with you.</p>
    <p className="error" role="alert">{error}</p>
  </main>;
}
