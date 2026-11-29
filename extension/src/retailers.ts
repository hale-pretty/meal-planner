export type RetailerCode = 'dunnes' | 'tesco' | 'asia-market';
export const RETAILER_NAMES: Record<RetailerCode, string> = { dunnes: 'Dunnes', tesco: 'Tesco', 'asia-market': 'Asia Market' };
export function retailerForUrl(value: string): RetailerCode | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (url.hostname === 'www.dunnesstoresgrocery.com' && /(?:^|\/)product\/[^/]+\/?$/.test(url.pathname)) return 'dunnes';
    if (url.hostname === 'www.tesco.ie' && /^\/(?:shop|groceries)\/en-IE\/products\/\d+\/?$/.test(url.pathname)) return 'tesco';
    if (['www.asiamarket.ie', 'asiamarket.ie'].includes(url.hostname) && /^\/(?:[a-z]{2}\/)?products\/[a-z0-9][a-z0-9-]*\/?$/.test(url.pathname)
      && (!url.searchParams.has('variant') || /^\d+$/.test(url.searchParams.get('variant')!))) return 'asia-market';
    return null;
  } catch { return null; }
}
