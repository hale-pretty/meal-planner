import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const USER_AGENT = 'MealPlannerRecipeCrawler/1.0 (+educational-portfolio)';
export const REQUEST_DELAY_MS = 1500;

export const GOUSTO_CATEGORIES = [
  'italian-recipes',
  'indian-recipes',
  'thai-recipes',
  'chinese-recipes',
  'japanese-recipes',
  'korean-recipes',
  'vietnamese-recipes',
  'greek-recipes',
  'french-recipes',
  'spanish-recipes',
  'american-recipes',
  'british-recipes',
] as const;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface CrawlOptions {
  cacheDir: string;
  categories?: readonly string[];
  limit: number;
  refresh?: boolean;
}

export async function crawlGousto(options: CrawlOptions): Promise<string[]> {
  const cacheDir = resolve(options.cacheDir, 'gousto');
  await mkdir(cacheDir, { recursive: true });

  let lastRequestAt = 0;
  async function politeJsonFetch(url: string): Promise<unknown> {
    const elapsed = Date.now() - lastRequestAt;
    if (lastRequestAt > 0 && elapsed < REQUEST_DELAY_MS) {
      await sleep(REQUEST_DELAY_MS - elapsed);
    }
    lastRequestAt = Date.now();
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
    if (res.status === 403 || res.status === 429) {
      throw new Error(`HTTP ${res.status} on ${url}. Stopping.`);
    }
    if (!res.ok) {
      throw new Error(`Unexpected HTTP ${res.status} on ${url}`);
    }
    return res.json();
  }

  const categories = options.categories?.length ? options.categories : GOUSTO_CATEGORIES;
  const targetPerCategory = Math.max(16, Math.ceil(options.limit / categories.length) + 4);
  const slugsByCategory: string[][] = [];
  for (const category of categories) {
    const catSlugs: string[] = [];
    for (let offset = 0; catSlugs.length < targetPerCategory; offset += 16) {
      const listUrl = `https://production-api.gousto.co.uk/cmsreadbroker/v1/recipes?category=${encodeURIComponent(category)}&limit=16&offset=${offset}`;
      const payload = (await politeJsonFetch(listUrl)) as { data?: { count?: number; entries?: { url?: string }[] } };
      const entries = payload.data?.entries ?? [];
      if (entries.length === 0) break;
      for (const item of entries) {
        const slug = item.url?.replace(/^\//, '').split('/').pop();
        if (slug) catSlugs.push(slug);
      }
      if (entries.length < 16 || (payload.data?.count !== undefined && offset + 16 >= payload.data.count)) break;
    }
    slugsByCategory.push(catSlugs);
  }

  // Round-robin across categories so --limit samples evenly across cuisines
  const discoveredSlugs: string[] = [];
  const seen = new Set<string>();
  let depth = 0;
  while (discoveredSlugs.length < options.limit) {
    let anyAtDepth = false;
    for (const list of slugsByCategory) {
      if (depth < list.length) {
        anyAtDepth = true;
        const slug = list[depth];
        if (!seen.has(slug)) {
          seen.add(slug);
          discoveredSlugs.push(slug);
          if (discoveredSlugs.length >= options.limit) break;
        }
      }
    }
    if (!anyAtDepth) break;
    depth++;
  }

  const savedPaths: string[] = [];
  for (const slug of discoveredSlugs) {
    const targetPath = resolve(cacheDir, `${slug}.json`);
    if (!options.refresh && existsSync(targetPath)) {
      savedPaths.push(targetPath);
      continue;
    }
    const detailUrl = `https://production-api.gousto.co.uk/cmsreadbroker/v1/recipe/${encodeURIComponent(slug)}`;
    const detail = await politeJsonFetch(detailUrl);
    await writeFile(targetPath, JSON.stringify(detail, null, 2) + '\n', 'utf8');
    savedPaths.push(targetPath);
  }

  return savedPaths;
}

export async function readCachedGoustoEntries(cacheDir: string): Promise<{ slug: string; raw: unknown }[]> {
  const dir = resolve(cacheDir, 'gousto');
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  const entries: { slug: string; raw: unknown }[] = [];
  for (const file of files) {
    const raw = JSON.parse(await readFile(resolve(dir, file), 'utf8'));
    entries.push({ slug: file.replace(/\.json$/, ''), raw });
  }
  return entries;
}
