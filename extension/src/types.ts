export interface CartItem {
  ingredientName: string;
  productName: string;
  productUrl: string;
  packs: number;
}

export type ItemState = 'pending' | 'adding' | 'manual' | 'attempted' | 'manually-reviewed';

export interface CartQueue {
  items: CartItem[];
  states: ItemState[];
  index: number;
  tabId: number | null;
  started: boolean;
}

export const EMPTY_QUEUE: CartQueue = {
  items: [], states: [], index: 0, tabId: null, started: false,
};

export type ExtensionMessage =
  | { type: 'stage-dunnes-cart'; items: unknown }
  | { type: 'get-queue' }
  | { type: 'focus-queue' }
  | { type: 'claim-current-item' }
  | { type: 'check-current-item' }
  | { type: 'finish-current-item'; result: 'manual' | 'attempted' }
  | { type: 'continue-after-manual' }
  | { type: 'clear-queue' };
