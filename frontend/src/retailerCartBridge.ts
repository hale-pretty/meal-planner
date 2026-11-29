export type CartItem = {
  ingredientName: string
  productName: string
  productUrl: string
  packs: number
}

export type CartRetailerCode = 'dunnes' | 'tesco' | 'asia-market'
export const cartRetailers: Record<CartRetailerCode, string> = { dunnes: 'Dunnes', tesco: 'Tesco', 'asia-market': 'Asia Market' }
export const isCartRetailer = (code: string): code is CartRetailerCode => Object.hasOwn(cartRetailers, code)
type BridgeResult = { status: 'started' } | { status: 'not-connected' } | { status: 'rejected'; reason?: string }

export function stageRetailerCart(retailerCode: CartRetailerCode, items: CartItem[]): Promise<BridgeResult> {
  if (!items.length) return Promise.resolve({ status: 'rejected', reason: 'Choose a product and pack quantity first.' })
  const requestId = crypto.randomUUID()
  return new Promise(resolve => {
    const finish = (result: BridgeResult) => { window.clearTimeout(timeout); window.removeEventListener('message', onMessage); resolve(result) }
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== window.location.origin || !event.data || typeof event.data !== 'object') return
      const message = event.data as Record<string, unknown>
      if (message.source !== 'meal-planner-cart-helper' || message.type !== 'stage-result' || message.requestId !== requestId || message.retailerCode !== retailerCode) return
      finish(message.ok === true ? { status: 'started' } : { status: 'rejected', reason: typeof message.reason === 'string' ? message.reason : undefined })
    }
    const timeout = window.setTimeout(() => finish({ status: 'not-connected' }), 5000)
    window.addEventListener('message', onMessage)
    window.postMessage({ source: 'meal-planner', type: 'stage-retailer-cart', requestId, retailerCode, items }, window.location.origin)
  })
}
