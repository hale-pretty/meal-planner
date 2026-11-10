# Dunnes Cart Helper

Standalone Chrome extension project built with WXT, Manifest V3, strict TypeScript, and a React popup. It stages the selected Meal Planner products in `chrome.storage.session`, matches Dunnes product-page controls by the product SKU and title, and confirms each requested quantity in the page before advancing. It pauses for manual review when the item cannot be matched or the quantity does not update.

## Development

```sh
npm install
npm run dev
```

Load `.output/chrome-mv3` as an unpacked extension in Chrome. The local Meal Planner must be served from `http://localhost` or `http://127.0.0.1`; the retailer host is `https://www.dunnesstoresgrocery.com`.

## Build and checks

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The Playwright integration test expects a prior `npm run build` and a Chromium browser installed for Playwright. `npm run zip` creates a distributable archive.

The helper does not read credentials or submit checkout or payment. Quantity confirmation uses the retailer's page controls. Dunnes can change its page structure, so check the basket before checkout.
