# Meal Planner — Agent & Contributor Guide

This file is automatically loaded by coding agents working in this repository. Keep it accurate whenever architecture, commands, or invariants change.

## 1. System Architecture

Meal Planner is a full-stack recipe discovery and Irish grocery shopping assistant (`Dunnes Stores`, `Tesco Ireland`, `Asia Market`).

```text
frontend/ (React 19 + Vite, :5173)
  ├── /                       Meal discovery & preferences (PreferencesForm.tsx, 6/page pagination)
  ├── /recipes/:recipeCode    Recipe details & 1–8 serving scaler (RecipeDetailsPage.tsx)
  └── /groceries              Shopping list, #1 auto-selection, Switch(N) tray, 1-click Shop All (GroceriesPage.tsx)
        │  POST /api/v1/product-matches (Vite proxy -> :8080)
        ▼
backend/ (Java 21 + Spring Boot 3.5, :8080)
  ├── CatalogLibrary          Loads catalog/ingredients.json (257) & catalog/retailers.json (3)
  ├── SampleRecipeLibrary     Loads recipes/recipes.json (120 curated recipes, G/ML/EACH validated)
  ├── MealPlanService         Multi-day meal plan generator (POST /api/v1/meal-plan, overlap scoring & swap alternatives)
  ├── LiveSuggestionProvider  Optional OpenAI/DeepSeek /responses recipe generator
  └── RagProductMatcher       Local ONNX bge-small-en-v1.5 + SQLite cosine Top-15/store
                              + 1-call whole-basket LLM Shopping Assistant (rag_basket_cache)
        ▲
        │  crawler/data/retailer-catalog.sqlite (16,542 products; 6,085 embedded, 10,457 dunnes pending index-catalog)
crawler/ (Node 22 + TypeScript + Zod + @huggingface/transformers)
  ├── Gousto pipeline         crawl -> normalize -> promote into backend/src/main/resources/
  └── Store catalog pipeline  Asia Market (/products.json) + Tesco/Dunnes (sync-server :4319) -> SQLite + ONNX vectors
        ▲
        │  window.postMessage <-> chrome.runtime.sendMessage
extension/ (Chrome Manifest V3, WXT + React, v0.3.3)
  ├── Cart Helper             Sequential multi-store cart staging (stage-multi-retailer-cart / stage-retailer-cart)
  └── Catalog Sync            Headed browser pagination & ingestion into crawler sync server
```

### Core Data & Unit Invariants
- **Three canonical units only:** `G`, `ML`, and `EACH` across recipes, `CatalogLibrary`, `ProductMatchesRequest`, `ProductPackParser`, and `GroceriesPage`.
- **Single sources of truth:**
  - `backend/src/main/resources/catalog/ingredients.json` — **257** canonical ingredients (`code`, `name`, `form`, `unit`, `vegetarian`, `vegan`).
  - `backend/src/main/resources/catalog/retailers.json` — **3** supported retailers (`dunnes`, `tesco`, `asia-market`).
  - `backend/src/main/resources/recipes/recipes.json` — **120** curated unified recipes.
  - `crawler/data/retailer-catalog.sqlite` — **16,542** edible retail products (`asia-market`: 1,883 embedded, `tesco`: 4,202 embedded, `dunnes`: 10,457 — currently unembedded with `embedding IS NULL`, run `npm --prefix crawler run index-catalog` before relying on Dunnes RAG matches). Each embedded row stores a 384-dim `Xenova/bge-small-en-v1.5` little-endian `float32` embedding BLOB.

### Multi-Day Meal Planning (`POST /api/v1/meal-plan`)
- `MealPlanController` / `MealPlanService` (`backend/src/main/java/ie/mealplanner/suggestions/`) builds a multi-day curated schedule (`days`, `mealsPerDay`, `cuisine`/`cuisines`, `servings`, `maxCookingTimeMinutes`, `diet`, `excludedIngredientCodes`) with ingredient-overlap scoring and returns `{ generationMode, message, days, mealsPerDay, slots, alternatives }`.
- `frontend/` supports multi-meal selection, slot swapping, and merged groceries (`visitorPlanStorage.ts` `VISITOR_PLAN_VERSION = 7`; covered by `MultiMealFlow.test.tsx`).

### Holistic RAG Shopping Assistant (`backend/.../productmatches/rag/`)
- **Stage 1 (~10 ms):** `OnnxQueryEmbedder` embeds each ingredient locally via `crawler/.cache/models/Xenova/bge-small-en-v1.5/onnx/model.onnx`. `ProductPackParser` converts `kg -> G` and `L/ltr/litre -> ML`, rejects `G <-> ML` mismatches and `> 5000` catering packs, and `RagProductMatcher` retrieves Top-15 candidates per store with pre-computed `packsNeeded`, `fitsUnderNeeded` (`packQty <= neededQty`), and `leftoverQuantity`.
- **Stage 2 (~1.7 s, cached in `rag_basket_cache`):** `ChatCompletionsCulinarySelector` sends **1 single `/chat/completions` JSON call** over HTTP/1.1 (`deepseek-chat` or `gpt-4o-mini`, `temperature: 0`, `response_format: json_object`) with `RecipeContext`, item notes, pre-computed pack math, and `RagCulinarySelector.DEFAULT_SHOPPER_PREFERENCE` (overrideable via `RAG_SHOPPER_PREFERENCE` or `request.shopperPreference`):
  1. Asian specialty ingredients -> `asia-market` first.
  2. Everyday groceries -> `dunnes` (`Dunnes Stores Simply Better` preferred when suitable) first, then `tesco`.
  3. Pack size -> biggest `packQty <= neededQuantity`, else smallest `> neededQuantity`.
- **Stage 3:** `RagProductMatcher` preserves the LLM's exact preference-ranked order (`recommended = true` first, followed by alternatives).

---

## 2. Crawler (`crawler/`)

Key files in `crawler/src/`:
- `cli.ts`: Entrypoint for `crawl`, `normalize`, `sync-catalog` (supports `--clean` to clear target stores first), `index-catalog`, `delete-catalog`, `promote`.
- `gousto.ts` & `normalize.ts` & `units.ts`: Fetches/caches Gousto recipes in `crawler/.cache/`, converts measurements into `G` / `ML` / `EACH`, and outputs `crawler/output/recipes.json` + `crawler/output/unmapped-ingredients.json`.
- `promote.ts`: Validates and promotes normalized recipes + new canonical ingredients into `backend/src/main/resources/` (without requiring a static `products.json`).
- `retailers.ts`: Crawls Asia Market's Shopify `/products.json` feed and canonicalizes product URLs across all 3 stores (stripping Dunnes `/sm/delivery/rsid/...` route prefixes).
- `sync-server.ts` & `catalog-db.ts`: Local HTTP server (default port `4319`) receiving paginated edible-aisle batches from the Chrome extension for Tesco & Dunnes and upserting into `retailer-catalog.sqlite`.
- `embeddings.ts`: Computes 384-dim `Xenova/bge-small-en-v1.5` vectors locally with `@huggingface/transformers` (no embedding API key needed).

Commands (run from repo root):
```sh
npm --prefix crawler run normalize      # Re-normalize cached Gousto pages
npm --prefix crawler run promote        # Promote recipes & new ingredients to backend/
npm --prefix crawler run sync-catalog   # Sync Asia Market + Tesco/Dunnes via extension -> SQLite + embed (--clean to wipe first)
npm --prefix crawler run index-catalog  # Embed any unindexed rows in retailer-catalog.sqlite
npm --prefix crawler run delete-catalog -- --stores dunnes   # Delete rows for specified store(s) or --all
npm --prefix crawler run typecheck
npm --prefix crawler test
```

---

## 3. Chrome Extension (`extension/`)

Built with **WXT + React** (`extension/.output/chrome-mv3`). Key files:
- `entrypoints/app-bridge.content.ts`: Bridges `http://localhost/*` and `http://127.0.0.1/*` `window.postMessage` events (`stage-retailer-cart`, `stage-multi-retailer-cart`, and catalog-sync commands) to `chrome.runtime.sendMessage`.
- `entrypoints/background.ts`:
  - Manages `CartQueue` in `chrome.storage.session` (`mealPlannerDunnesQueue`).
  - Supports **sequential multi-store shopping**: `stage-multi-retailer-cart` validates all store batches via `validateStoreBatches()` (`src/validation.ts`), starts the first store in a new tab, stores remaining stores in `pendingStores`, and automatically opens the next store tab when the current store completes its final item.
  - `hasActiveQueueTab()` checks if the previous queue tab is still open so closed-tab sessions never lock out new runs.
- `entrypoints/dunnes-content.content.ts` (`src/dunnes-cart.ts`, `src/product-controls.ts`), `entrypoints/tesco-content.content.ts` (`src/tesco-controls.ts`), `entrypoints/asia-market-content.content.ts` (`src/asia-market-cart.ts`): Store-specific DOM/cart automation that verifies saved basket quantities before advancing and pauses for manual user confirmation on login prompts or ambiguous variants. Checkout is always manual.
- `src/catalog-sync-worker.ts` & `src/catalog-sync-content.ts`: Drives automatic aisle traversal and pagination for `npm --prefix crawler run sync-catalog`.
- `entrypoints/popup/Popup.tsx`: Shows live queue progress, `Up next: ...` pending stores, manual continuation, and clear controls.

Commands:
```sh
npm --prefix extension run typecheck
npm --prefix extension test
npm --prefix extension run build        # Outputs unpacked MV3 build to extension/.output/chrome-mv3
npm --prefix extension run test:e2e     # Playwright extension E2E tests
```
After `extension run build`, reload **Meal Planner Cart Helper** in `chrome://extensions` **and** refresh (`Cmd+R`) any open `http://localhost:5173` tab so Chrome injects the updated `app-bridge.js`.

---

## 4. Operations & Verification

### Local Development
1. **Backend (`http://127.0.0.1:8080`):**
   ```sh
   ./backend/gradlew -p backend bootRun
   ```
   Reads optional credentials from git-ignored root `.env` (`DEEPSEEK_API_KEY` or `OPENAI_API_KEY`, `LIVE_GENERATION_ENABLED`, `RAG_MATCHING_ENABLED`, `RAG_CHAT_MODEL`, `RAG_SHOPPER_PREFERENCE`).
   *Never log or commit `.env` values.* `backend/src/test/resources/application.properties` clears `spring.config.import` and sets `meal-planner.rag.enabled=false` so unit/integration tests stay isolated.
2. **Frontend (`http://localhost:5173`):**
   ```sh
   npm --prefix frontend run dev
   ```
   Proxies `/api/*` to `http://127.0.0.1:8080`.
3. **Full Test & Build Checks:**
   ```sh
   ./backend/gradlew -p backend test
   npm --prefix frontend test && npm --prefix frontend run lint && npm --prefix frontend run build
   npm --prefix extension run typecheck && npm --prefix extension test && npm --prefix extension run build
   npm --prefix crawler run typecheck && npm --prefix crawler test
   ```

---

## 5. Important Gotchas for Follow-Up Agents
- **Gradle & Spring:** Return `@Nullable RagProductMatcher` directly from `@Bean` and inject `ObjectProvider<RagProductMatcher>` in `ProductMatchesService` (returning `Optional<Bean>` breaks Spring autowiring).
- **LLM HTTP Client:** `RagProductMatchingConfiguration` pins `HttpClient.Version.HTTP_1_1` and defaults to non-reasoning chat models (`deepseek-chat` / `gpt-4o-mini`) to avoid HTTP/2 POST stalls and slow reasoning-token timeouts.
- **SQLite Vectors:** Node writes `Float32Array` in little-endian order; `SqliteRetailerCatalog` decodes with `ByteOrder.LITTLE_ENDIAN`.
- **Frontend `Have it` State:** `GroceriesPage.tsx` keys `useQuery(['product-matches', allRequestItems, recipeContext])` on **all** recipe groceries with `staleTime: Infinity` so toggling `Have it` never triggers redundant backend `/api/v1/product-matches` calls.
- **Frontend Existing Tests:** `SampleShoppingFlow.test.tsx` and the first match test in `GroceryFlow.test.tsx` return products without `recommended: true`; `GroceriesPage.tsx` must only auto-preselect products where `recommended === true` and `isProductMatchesResponse` must keep `recommended`, `assistantReason`, and `assistantNote` optional.
