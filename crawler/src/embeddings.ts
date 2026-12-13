import { resolve } from 'node:path';
import type { CatalogDb } from './catalog-db.js';

export interface Embedder {
  embedBatch(texts: string[]): Promise<Float32Array[]>;
}

export function formatProductEmbeddingText(title: string, category: string | null): string {
  return category ? `${title} (${category})` : title;
}

function l2Normalize(vec: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) sumSq += vec[i] * vec[i];
  if (sumSq > 0) {
    const inv = 1 / Math.sqrt(sumSq);
    for (let i = 0; i < vec.length; i += 1) vec[i] *= inv;
  }
  return vec;
}

export class LocalBgeEmbedder implements Embedder {
  private extractorPromise: Promise<
    (texts: string[], opts: Record<string, unknown>) => Promise<{ data: Float32Array | number[]; dims: number[] }>
  > | null = null;

  constructor(private readonly cacheDir?: string) {}

  private async getExtractor() {
    if (!this.extractorPromise) {
      this.extractorPromise = (async () => {
        const hf = await import('@huggingface/transformers');
        if (this.cacheDir) {
          hf.env.cacheDir = resolve(this.cacheDir, 'models');
        }
        const pipe = await hf.pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', {
          dtype: 'fp32',
        });
        return pipe as unknown as (
          texts: string[],
          opts: Record<string, unknown>,
        ) => Promise<{ data: Float32Array | number[]; dims: number[] }>;
      })();
    }
    return this.extractorPromise;
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const extractor = await this.getExtractor();
    const out = await extractor(texts, { pooling: 'mean', normalize: true });
    const dim = out.dims[out.dims.length - 1];
    const raw = out.data instanceof Float32Array ? out.data : Float32Array.from(out.data);
    const vectors: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 1) {
      const slice = new Float32Array(dim);
      slice.set(raw.subarray(i * dim, (i + 1) * dim));
      vectors.push(l2Normalize(slice));
    }
    return vectors;
  }
}

export async function indexUnembeddedProducts(options: {
  db: CatalogDb;
  embedder: Embedder;
  batchSize?: number;
  onProgress?: (embedded: number, total: number) => void;
}): Promise<number> {
  const pending = options.db.listUnembeddedProducts();
  if (pending.length === 0) return 0;

  const batchSize = options.batchSize ?? 64;
  let completed = 0;

  for (let offset = 0; offset < pending.length; offset += batchSize) {
    const slice = pending.slice(offset, offset + batchSize);
    const texts = slice.map((item) => formatProductEmbeddingText(item.title, item.category));
    const vectors = await options.embedder.embedBatch(texts);
    options.db.saveEmbeddings(
      slice.map((item, idx) => ({
        retailerCode: item.retailerCode,
        productUrl: item.productUrl,
        embeddedTitle: item.title,
        vector: vectors[idx],
      })),
    );
    completed += slice.length;
    options.onProgress?.(completed, pending.length);
  }

  return completed;
}
