export type ProductMatchRequest = {
  items: { key: string; ingredientCode: string; quantity: number | null; unit: string | null }[]
  retailerCode: string | null
}

export type ProductMatch = {
  retailerCode: string
  retailerName: string
  name: string
  productUrl: string
  packLabel: string
  packsNeeded: number | null
  manualCheckRequired: boolean
  verifiedOn: string
}

export type IngredientMatches = { key: string; ingredientCode: string; products: ProductMatch[] }
export type ProductMatchesResponse = { items: IngredientMatches[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isProductMatchesResponse(value: unknown): value is ProductMatchesResponse {
  return isRecord(value) && Array.isArray(value.items) && value.items.every((item) => isRecord(item)
    && typeof item.key === 'string' && typeof item.ingredientCode === 'string'
    && Array.isArray(item.products) && item.products.every((product) => isRecord(product)
      && typeof product.retailerCode === 'string' && typeof product.retailerName === 'string'
      && typeof product.name === 'string' && typeof product.productUrl === 'string'
      && product.productUrl.startsWith('https://') && typeof product.packLabel === 'string'
      && (product.packsNeeded === null || (typeof product.packsNeeded === 'number' && Number.isInteger(product.packsNeeded) && product.packsNeeded > 0))
      && typeof product.manualCheckRequired === 'boolean' && typeof product.verifiedOn === 'string'))
}

export async function fetchProductMatches(request: ProductMatchRequest, signal?: AbortSignal): Promise<ProductMatchesResponse> {
  const response = await fetch('/api/v1/product-matches', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
  })
  if (!response.ok) throw new Error('Product matches request failed')
  const data: unknown = await response.json()
  if (!isProductMatchesResponse(data)) throw new Error('Unexpected product matches response')
  return data
}
