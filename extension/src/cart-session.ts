import type { CartItem } from './types';

const PANEL_ID = 'meal-planner-dunnes-cart-helper';
type QueueResponse = { valid?: boolean; ok?: boolean; done?: boolean; item?: CartItem; index?: number; total?: number; state?: string } | null;
type StatusMessage = { title: string; detail: string; warning?: boolean; progress?: boolean };

export function send(message: object): Promise<QueueResponse> {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, (response: QueueResponse) => {
    if (chrome.runtime.lastError) resolve(null);
    else resolve(response);
  }));
}

export function showStatus(item: CartItem | undefined, index: number, total: number, message: StatusMessage, manualAction = false, store = 'Dunnes'): void {
  document.getElementById(PANEL_ID)?.remove();
  const host = document.createElement('div');
  host.id = PANEL_ID;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `:host{all:initial;position:fixed;z-index:2147483647;right:18px;bottom:18px;width:min(370px,calc(100vw - 36px));color:#17231d;font:14px/1.45 system-ui,sans-serif}*{box-sizing:border-box}section{padding:16px;border:1px solid #bbd5c4;border-radius:13px;background:#fff;box-shadow:0 8px 34px #0f172a38}h2{margin:0 0 7px;color:#14532d;font-size:17px}p{margin:6px 0}.muted{color:#475569;font-size:12px}.warning{color:#854d0e}button{margin-top:10px;border:0;border-radius:7px;padding:9px 11px;background:#166534;color:white;font:inherit;font-weight:650;cursor:pointer}button:disabled{opacity:.5;cursor:wait}`;
  const section = document.createElement('section');
  const title = document.createElement('h2'); title.textContent = message.title;
  const ingredient = document.createElement('p'); ingredient.textContent = item?.ingredientName ? `${item.ingredientName}: ${item.productName}` : '';
  const detail = document.createElement('p'); detail.className = message.warning ? 'warning' : 'muted'; detail.textContent = message.detail;
  section.append(title, ingredient, detail);
  if (manualAction) {
    const next = document.createElement('button'); next.type = 'button'; next.textContent = 'I added it manually — continue';
    next.addEventListener('click', async () => {
      next.disabled = true;
      const response = await send({ type: 'continue-after-manual' });
      if (!response?.ok) { next.disabled = false; detail.textContent = 'Could not continue. Reopen the extension popup and check the current item.'; }
      else if (response.done) showStatus(item, total, total, { title: 'Cart action complete', detail: `Check your ${store} basket before checkout.` }, false, store);
    });
    section.append(next);
  }
  if (message.progress) { const progress = document.createElement('p'); progress.className = 'muted'; progress.textContent = `Product ${index + 1} of ${total}`; section.append(progress); }
  shadow.append(style, section); document.documentElement.append(host);
}

