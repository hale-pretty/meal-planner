export type ProductMatchRecipeContext = {
  code: string
  name: string
  cuisine: string
  servings: number
  diet?: string | null
  mealCount?: number
  planDays?: number
}

export type ProductMatchRequest = {
  items: { key: string; ingredientCode: string; quantity: number; unit: string; note?: string | null }[]
  retailerCode: string | null
  recipe?: ProductMatchRecipeContext | null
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
  recommended?: boolean
}

export type IngredientMatches = {
  key: string
  ingredientCode: string
  products: ProductMatch[]
  assistantReason?: string | null
}

export type ProductMatchesResponse = {
  items: IngredientMatches[]
  assistantNote?: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalNullableString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string'
}

export function isProductMatchesResponse(value: unknown): value is ProductMatchesResponse {
  return isRecord(value)
    && isOptionalNullableString(value.assistantNote)
    && Array.isArray(value.items)
    && value.items.every((item) => isRecord(item)
      && typeof item.key === 'string' && typeof item.ingredientCode === 'string'
      && isOptionalNullableString(item.assistantReason)
      && Array.isArray(item.products) && item.products.every((product) => isRecord(product)
        && typeof product.retailerCode === 'string' && typeof product.retailerName === 'string'
        && typeof product.name === 'string' && typeof product.productUrl === 'string'
        && product.productUrl.startsWith('https://') && typeof product.packLabel === 'string'
        && (product.packsNeeded === null || (typeof product.packsNeeded === 'number' && Number.isInteger(product.packsNeeded) && product.packsNeeded > 0))
        && typeof product.manualCheckRequired === 'boolean' && typeof product.verifiedOn === 'string'
        && (product.recommended === undefined || typeof product.recommended === 'boolean')))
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
