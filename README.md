# Meal Planner & Grocery Shopping Assistant

A full-stack web application (and optional Chrome extension) for shoppers in Ireland. Visitors choose meal preferences without logging in, browse curated recipes or generate AI meal ideas, and turn the dish into a grocery checklist matched to verified products from **Tesco Ireland**, **Dunnes Stores**, and **Asia Market**.

## Project Structure

- `backend/` — Java 21, Spring Boot 3.5, Gradle (stateless in-memory JSON catalog & recipe engine)
- `frontend/` — React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query
- `extension/` — Optional Manifest V3 Chrome extension (WXT + React) to step through selected items in Dunnes, Tesco, or Asia Market carts
- `crawler/` — Standalone deterministic TypeScript recipe & product crawler (`Node 22 + Zod + Vitest`) targeting Gousto Cookbook and Asia Market's Shopify JSON API, plus local validation/promotion helpers for Tesco & Dunnes
- `recipes-archive/` — Archived legacy research recipe records (`legacy-records/*.json`) preserved for converting additional curated dishes

## Architecture & Unified Data Model

1. **Unified In-Memory JSON Catalog & 3 Base Units (`G`, `ML`, `EACH`):**
   - Curated recipes, canonical ingredients, retailers, and retail products all live in clean classpath JSON files validated at startup (`SampleRecipeLibrary` + `CatalogLibrary`) and strictly use the **3 canonical base units** (`G`, `ML`, `EACH`), matching retail product `PackUnit` 1-to-1 with zero unit conversion required.
   - Each canonical ingredient defines a single base `unit` (`G`, `ML`, or `EACH`), human `name`, optional `form` (`null` when self-evident), and `vegetarian` / `vegan` flags.
   - Optional `note` strings on recipe ingredients (e.g. `"about 2 tbsp"`, `"peeled and diced"`) and concise `packLabel` strings on products (e.g. `"500 g"`, `"Box of 12"`, `"Loose, sold by weight"`) preserve human context without breaking numeric scaling or pack calculation.
   - Recipes never contain retail product names, URLs, prices, or stock — only canonical ingredient `code`s.
2. **API Surface (`backend/`):**
   - `GET /api/v1/options` — supported cuisines (13 + `any`), meal types, diets, cooking times, catalog ingredients, retailers, defaults, and active `generationMode` (`sample` or `live`).
   - `POST /api/v1/meal-suggestions` — returns `MealSuggestionsResponse` (`{ generationMode, message, recipes }`) for either curated `"sample"` mode or `"live"` OpenAI/DeepSeek `/responses` mode. Failed live requests never silently fall back to samples.
   - `GET /api/v1/recipes` & `GET /api/v1/recipes/{code}` — list or load individual curated unified recipes directly by URL.
   - `POST /api/v1/product-matches` — matches needed ingredients (`G`, `ML`, or `EACH`) against verified retail products, rounding pack counts upward (`packsNeeded`) or flagging `manualCheckRequired: true` for store items sold loose without a fixed pack weight.
3. **Data Locations (`backend/src/main/resources/`):**
   - `catalog/ingredients.json` — single source of truth for **79 canonical ingredients** (`code`, `name`, nullable `form`, canonical `unit`, `vegetarian`, `vegan`).
   - `catalog/products.json` — single source of truth for **3 retailers** (`tesco`, `dunnes`, `asia-market`) and **75 verified retail products** (`ingredientCode`, `retailerCode`, exact store `name` `<= 200` chars, `productUrl`, `packQuantity`, `packUnit`, `packLabel`, `verifiedOn`).
   - `recipes/recipes.json` — unified curated recipes (seeded with **7 store-covered dishes**). On startup, `SampleRecipeLibrary` validates every recipe against `CatalogLibrary`, enriches canonical ingredient names/forms, and computes `dietLabels` (`vegetarian`, `vegan`).
4. **Client State (`frontend/`):**
   - Curated and AI recipes share the same card grid (`PreferencesForm.tsx`), detail page (`/recipes/:recipeCode` → `RecipeDetailsPage.tsx`), `1–8` serving scaler, and `/groceries` checklist (`GroceriesPage.tsx`).
   - Visitor plan state persists in `localStorage` (`meal-planner.visitor-plan`, schema version `6` in `src/visitorPlanStorage.ts`).
   - Cart transfers use `src/retailerCartBridge.ts` (`stage-retailer-cart`) to hand a single store's selected items to the Chrome extension.

## Current State & Handoff Notes

### Implemented & Automated-Verified
- **Unified JSON formats & 3 base units:** Recipes (`recipes/recipes.json`), ingredients (`catalog/ingredients.json`), and products (`catalog/products.json`) share consistent JSON conventions, strict startup validation, and direct `G`/`ML`/`EACH` pack math with zero external database dependency.
- **Archived legacy pool:** All 90 original research records remain in `recipes-archive/legacy-records/` ready to convert and add to `backend/src/main/resources/recipes/recipes.json` as retail product coverage expands.
- **Cart Helper extension (`extension/`, v0.3.3):** Unified single-store queue across **Dunnes**, **Tesco Ireland**, and **Asia Market**, pausing safely for manual review on login prompts or uncertain basket writes. Checkout is always manual.

### Remaining / Future Work
- **Convert more recipes from `recipes-archive/legacy-records/`:** Add verified Tesco/Dunnes/Asia Market entries to `catalog/ingredients.json` + `catalog/products.json` and append converted `G`/`ML`/`EACH` recipes to `recipes/recipes.json`.
- **Checklist export:** Add plain-text clipboard copy and print layout on `/groceries`.
- **Manual live verification:** Real-provider culinary/latency spot-check for AI mode; live signed-in Tesco and Asia Market cart queue checks with the unpacked extension.
- **Packaging & CI:** Optional GitHub Actions workflow.

### Guardrails for Contributors & Agents
- **Secrets:** Keep credentials in the git-ignored root `.env` only. Never log `.env` values, commit real keys, or expose secrets via `VITE_` variables. `backend/src/test/resources/application.properties` clears `spring.config.import` so tests stay isolated from `.env`.
- **Units:** Keep all recipe, ingredient, AI schema, and product-match units strictly within `G`, `ML`, and `EACH`, with every fixed-pack product's `packUnit` matching its `ingredient.unit`.
- **Product titles:** Keep `products[].name` (`1..200` chars) matching the store's `<h1>` heading so the Cart Helper extension can verify product pages on Tesco and Dunnes.

## Quick Start

**Prerequisites:** JDK 21, Node.js 22.12+ & npm.

### 1. Run the Backend (`http://localhost:8080`)

```sh
cd backend
./gradlew bootRun
```

### 2. Run the Frontend (`http://localhost:5173`)

```sh
cd frontend
npm ci
npm run dev
```

Open **http://localhost:5173** in your browser (Vite proxies `/api` to `http://localhost:8080`).

## Optional: Live AI Generation

Create a root `.env` (or copy `.env.example` to `.env`), set your provider credentials, and restart the backend:

```dotenv
LIVE_GENERATION_ENABLED=true
LIVE_GENERATION_PROVIDER=openai   # or deepseek
OPENAI_API_KEY=your-key
OPENAI_MODEL=your-model
```

For DeepSeek, set `DEEPSEEK_API_KEY` and `DEEPSEEK_MODEL` instead.

## Optional: Chrome Cart Helper Extension

```sh
cd extension
npm ci
npm run build
```

In `chrome://extensions`, enable **Developer mode** and load `extension/.output/chrome-mv3` as an unpacked extension.

## Deterministic Recipe & Retailer Product Crawler (`crawler/`)

Crawls Gousto Cookbook recipes and retail grocery products politely (`1.5s` delay + local disk cache in `crawler/.cache/`), strictly enforces `G`/`ML`/`EACH` pack math and canonical store URLs, and stages results in `crawler/output/`:

```sh
cd crawler
npm ci
npm run crawl -- --limit 36                                                  # Fetch & cache Gousto recipes, then normalize
npm run normalize                                                            # Pure offline deterministic pass over .cache/
npm run sync-catalog                                                         # Crawl full Asia Market, Tesco & Dunnes catalogs into SQLite
npm run crawl-products                                                       # Headless Shopify JSON product crawl on Asia Market
npm run list-missing                                                         # List ingredients still missing a store product
npm run match-copied                                                         # Match DevTools-copied Tesco/Dunnes items from clipboard
npm run add-product -- halloumi "https://www.tesco.ie/..." "Tesco Halloumi 225G" # Format & stage a single copied product
npm run promote                                                              # Promote covered ingredients, products & 100%-covered recipes
```

## Running Tests & Builds

**Backend:**
```sh
cd backend
./gradlew test
./gradlew build
```

**Frontend:**
```sh
cd frontend
npm test
npm run lint
npm run build
```

**Extension:**
```sh
cd extension
npm run typecheck
npm test
npm run build
npm run test:e2e
```

**Crawler:**
```sh
cd crawler
npm run typecheck
npm test
```
