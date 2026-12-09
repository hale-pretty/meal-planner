// @ts-check
/**
 * Concise Chrome DevTools Snippet for Tesco Ireland & Dunnes Stores (zero network requests).
 * Save in DevTools -> Sources -> Snippets, press Cmd+Enter on any search or product page,
 * then run `npm --prefix crawler run match-copied` in terminal.
 */
(() => {
  const KEY = 'mp_captured_products';
  const slug = (/** @type {string} */ s) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const clean = (/** @type {string | null | undefined} */ s) =>
    (s || '')
      .replace(/\u00a0/g, ' ')
      .replace(/^(?:open product description|add(?:\s+\d+)?\s+to\s+(?:cart|basket|trolley))\s+/i, '')
      .replace(/\s+(?:in\s+your\s+cart|-\s+Dunnes Stores)$/i, '')
      .replace(/\s*(?:€|EUR\s*)\d+(?:[.,]\d+)?(?:\s*(?:each|per\b.*|\/.*))?$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

  const toUrl = (/** @type {string} */ raw) => {
    try {
      const u = new URL(raw, location.origin);
      if (u.hostname === 'www.tesco.ie') {
        const m = u.pathname.match(/^\/(shop|groceries)\/en-IE\/products\/(\d+)\/?$/);
        return m ? `https://www.tesco.ie/${m[1]}/en-IE/products/${m[2]}` : null;
      }
      if (u.hostname === 'www.dunnesstoresgrocery.com') {
        const m = u.pathname.match(/\/product\/([^/?#]+)\/?$/);
        return m ? `https://www.dunnesstoresgrocery.com/product/${m[1]}` : null;
      }
      if (u.hostname.endsWith('asiamarket.ie')) {
        const m = u.pathname.match(/^\/(?:[a-z]{2}\/)?products\/([a-z0-9][a-z0-9-]*)\/?$/);
        const v = u.searchParams.get('variant');
        return m ? `https://www.asiamarket.ie/products/${m[1]}${v && /^\d+$/.test(v) ? `?variant=${v}` : ''}` : null;
      }
    } catch {}
    return null;
  };

  /** @type {Map<string, string>} */
  const byUrl = new Map();
  try {
    for (const x of JSON.parse(sessionStorage.getItem(KEY) || '[]')) {
      const u = typeof x?.url === 'string' ? toUrl(x.url) : null;
      const t = typeof x?.title === 'string' ? clean(x.title) : '';
      if (u && t.length > 2 && (byUrl.get(u) || '').length < t.length) byUrl.set(u, t);
    }
  } catch {}
  const before = byUrl.size;
  let scanned = 0;
  const add = (/** @type {string | null} */ url, /** @type {string} */ title) => {
    if (!url || title.length <= 2) return;
    if ((byUrl.get(url) || '').length < title.length) byUrl.set(url, title);
    scanned += 1;
  };

  add(toUrl(location.href), clean(document.querySelector('h1')?.textContent));

  for (const a of document.querySelectorAll('a[href*="/product"]')) {
    if (!(a instanceof HTMLAnchorElement)) continue;
    const card = a.closest('article, li, [data-testid*="Product"], [data-testid*="product-tile"], [class*="Product"]');
    const heading = clean(card?.querySelector('[data-testid*="ProductName"], [data-auto*="title"], h2, h3')?.textContent);
    const direct = clean(a.textContent);
    add(toUrl(a.href), heading || (/^(?:add|view|offer|sponsored)$/i.test(direct) ? '' : direct) || clean(a.ariaLabel) || clean(a.querySelector('img')?.alt));
  }

  if (location.hostname === 'www.dunnesstoresgrocery.com') {
    for (const btn of document.querySelectorAll('button[data-testid^="addToCart_"]')) {
      const sku = (btn.getAttribute('data-testid') || '').match(/^addToCart_(\d+)-button-testId$/i)?.[1];
      const title = clean(btn.closest('article, li, [class*="Product"]')?.querySelector('[data-testid*="ProductName"], h2, h3')?.textContent) || clean(btn.getAttribute('aria-label'));
      if (sku && slug(title)) add(`https://www.dunnesstoresgrocery.com/product/${slug(title)}-id-${sku}`, title);
    }
    for (const inp of document.querySelectorAll('input[data-testid^="QuantityStepperInputField"]')) {
      const m = (inp.id || '').match(/^(.+)-(\d{6,})$/);
      const title = clean(inp.getAttribute('aria-label') || m?.[1]);
      if (m && slug(title)) add(`https://www.dunnesstoresgrocery.com/product/${slug(title)}-id-${m[2]}`, title);
    }
  }

  const items = [...byUrl].map(([url, title]) => ({ url, title }));
  sessionStorage.setItem(KEY, JSON.stringify(items));
  const json = JSON.stringify({ items });
  // @ts-ignore
  window.mpCapturedJson = json;
  // @ts-ignore
  window.mpClearCaptured = () => sessionStorage.removeItem(KEY);

  let copiedSync = false;
  // 1. DevTools Command Line API copy() (when available & not shadowed by a DOM node)
  // @ts-ignore
  if (typeof copy === 'function' && !(copy instanceof Element)) {
    try {
      // @ts-ignore
      copy(json);
      copiedSync = true;
    } catch {}
  }
  // 2. Fallback: hidden <textarea> + execCommand('copy') works under DevTools Snippet userGesture even without page focus
  if (!copiedSync) {
    try {
      const ta = Object.assign(document.createElement('textarea'), { value: json });
      Object.assign(ta.style, { position: 'fixed', top: '-9999px', opacity: '0' });
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      copiedSync = document.execCommand('copy');
      ta.remove();
    } catch {}
  }

  const showToast = (/** @type {string} */ text, /** @type {string} */ bg, /** @type {boolean} */ clickToCopy) => {
    document.getElementById('mp-toast')?.remove();
    const toast = Object.assign(document.createElement('div'), { id: 'mp-toast', textContent: text });
    Object.assign(toast.style, {
      position: 'fixed',
      top: '16px',
      right: '16px',
      zIndex: '2147483647',
      background: bg,
      color: '#fff',
      padding: '12px 18px',
      borderRadius: '10px',
      font: '600 14px system-ui, sans-serif',
      boxShadow: '0 8px 24px rgba(0,0,0,.28)',
      cursor: clickToCopy ? 'pointer' : 'default',
    });
    if (clickToCopy) {
      toast.onclick = () => {
        navigator.clipboard?.writeText(json).then(() => showToast(`Copied ${items.length} unique items to clipboard!`, '#14532d', false));
      };
    } else {
      setTimeout(() => toast.remove(), 4000);
    }
    document.body.appendChild(toast);
  };

  const okMsg = `Meal Planner: Scanned ${scanned} tile(s) -> ${items.length} unique on clipboard (+${items.length - before} new)`;
  if (copiedSync) {
    showToast(okMsg, '#14532d', false);
    console.warn(`[${okMsg}]`);
    return okMsg;
  }

  // 3. Last resort: async Clipboard API; if unfocused, prompt a single click on the page toast
  navigator.clipboard?.writeText(json).then(
    () => showToast(okMsg, '#14532d', false),
    () => showToast(`Meal Planner: ${items.length} items ready — CLICK HERE on page to copy to clipboard`, '#b45309', true),
  );
  const fallbackMsg = `Meal Planner: ${items.length} items saved in sessionStorage (if clipboard blocked, click amber banner on page or run copy(mpCapturedJson) in Console)`;
  console.warn(`[${fallbackMsg}]`);
  return fallbackMsg;
})();
