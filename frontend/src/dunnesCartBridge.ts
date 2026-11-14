export type DunnesCartItem = {
  ingredientName: string
  productName: string
  productUrl: string
  packs: number
}

type BridgeResult = { status: 'started' } | { status: 'not-connected' } | { status: 'rejected'; reason?: string }

export function stageDunnesCart(items: DunnesCartItem[]): Promise<BridgeResult> {
  if (items.length === 0) return Promise.resolve({ status: 'rejected', reason: 'Choose a Dunnes product with a confirmed pack quantity before adding it to your cart.' })
  const requestId = crypto.randomUUID()
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => finish({ status: 'not-connected' }), 5000)
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== window.location.origin || typeof event.data !== 'object' || event.data === null) return
      const message = event.data as Record<string, unknown>
      if (message.source !== 'dunnes-cart-helper' || message.type !== 'stage-result' || message.requestId !== requestId) return
      finish(message.ok === true
        ? { status: 'started' }
        : { status: 'rejected', reason: typeof message.reason === 'string' ? message.reason : undefined })
    }
    const finish = (result: BridgeResult) => {
      window.clearTimeout(timeout)
      window.removeEventListener('message', onMessage)
      resolve(result)
    }
    window.addEventListener('message', onMessage)
    window.postMessage({ source: 'meal-planner', type: 'stage-dunnes-cart', requestId, items }, window.location.origin)
  })
}
