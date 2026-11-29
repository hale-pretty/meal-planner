# Meal Planner Cart Helper

Standalone Chrome extension built with WXT, Manifest V3, TypeScript and a React popup. Version 0.3.3 supports user-triggered cart queues for **Dunnes, Tesco Ireland and Asia Market**. Each batch belongs to one store and contains up to 50 products with 1–50 packs each. Complete or clear an active queue before starting another store.

## Install or update

```sh
npm install
npm run build
```

In `chrome://extensions`, enable Developer mode and load `.output/chrome-mv3` as an unpacked extension. If already installed, click **Reload** and allow the new Tesco and Asia Market site permissions. Refresh Meal Planner and any open retailer tabs after updating.

The app must run at `http://localhost` or `http://127.0.0.1`. On the shopping list, select a store, choose products, adjust pack quantities if needed, and click **Add products to [store] cart**. Uncertain recipe measures default to one pack. Each store's selected products can be sent independently of unselected ingredients or other stores.

Keep the product tab open. If the helper pauses, sign in at the retailer if needed, inspect the basket, add only the missing packs, and confirm manual continuation in the product overlay or extension popup. Checkout and payment remain manual.

## Retailer behavior

- **Dunnes:** match the product SKU, allow the existing basket controls to settle, increment from the existing count and confirm each new quantity before advancing.
- **Asia Market:** resolve the product handle and available Shopify variant, read the session basket, add the requested extra packs once, and read back the basket quantity. Multi-variant products require an explicit variant in the selected URL; otherwise they pause for manual handling. The helper opens `/cart` after the batch completes so the basket reflects the confirmed quantities.
- **Tesco:** match the primary product title and URL, read the saved basket count from the primary product message or the signed-in mini-trolley’s product-ID-matched quantity output, enter the combined total (existing count plus requested packs), wait for Add or Update to appear, and confirm the saved count before advancing. Existing products at rest have no Add/Update button; editing the total reveals Update. Quantity confirmation continues even when that action disappears or the controls are disabled. A loading basket (`aria-busy="true"`) blocks confirmation because both displayed counts can update before the save finishes. Visible sign-in prompts prevent automatic cart attempts. Missing, ambiguous, weight-based or unreadable controls pause for manual handling. Sign in and expand the basket when needed.

A reload during an add attempt pauses the item instead of retrying it. Uncertain writes are never retried automatically. Clearing a queue stops subsequent actions; an already submitted store request may still finish. No credentials are collected. The extension uses the shopper's existing retailer session.

## Checks and live verification

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Playwright needs Chromium installed and a prior build. Its tests run the actual extension against mocked retailer pages and cart responses; they do not change live baskets. They cover existing quantities, multiple products, ambiguous variants, interrupted writes, reload recovery, manual continuation, active-queue protection, clear and login states. `npm run zip` creates a distributable archive.

Live Tesco verification on **27 November 2026**, using the signed-in Chrome **projects** profile:

- The revised helper functions added one test pack of eggs and updated the existing quantity from one to two. Both saved quantities were checked after product-page reloads.
- The two test packs were removed, and a reload confirmed zero test egg rows and the original other basket item unchanged.
- The installed extension received the app handoff but rejected a new batch because an earlier staged list was still in progress. Verification of the complete installed-extension queue remains pending until that list is cleared and the v0.3.3 extension is reloaded. Do not infer that the installed handoff passed from the direct helper-function checks.

The authenticated mini-trolley uses `output[data-auto="trolley-product-quantity"]` inside a product-ID-specific row. Version 0.3.3 reads those outputs, including when another product is already in the basket. It also waits for the basket to finish loading before accepting optimistic counts. Current checks pass: 42 unit tests, five Tesco browser regression tests, TypeScript and the production build. The regression suite includes a delayed save whose optimistic display must not complete the queue early.

If a previous attempt is paused, review the actual basket, then use **Clear staged list** in the helper before starting a fresh batch. Reload the extension and refresh Meal Planner and Tesco after installing a build; select only the packs still needed.

Read-only Asia Market inspection on 25 November confirmed its product form, product JSON and session cart JSON (HTTP 200), including the available variant for `hs-soya-oil-1l`. Its implementation uses Shopify’s documented [product](https://shopify.dev/docs/api/ajax/reference/product) and [cart](https://shopify.dev/docs/api/ajax/reference/cart) interfaces. No live Asia Market cart write was verified. Store markup and availability can change; review each basket before checkout.
