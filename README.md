# Meal Planner & Grocery Shopping Assistant

A full-stack web application (and optional Chrome extension) for shoppers in Ireland. Visitors choose meal preferences without logging in, browse curated recipes or generate AI meal ideas, and turn the dish into a grocery checklist matched to verified products from **Tesco Ireland**, **Dunnes Stores**, and **Asia Market**.

## Project Structure

- `backend/` — Java 21, Spring Boot 3.5, Gradle (stateless in-memory JSON catalog & recipe engine)
- `frontend/` — React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query
- `extension/` — Optional Manifest V3 Chrome extension (WXT + React) to step through selected items in Dunnes, Tesco, or Asia Market carts
- `crawler/` — Standalone deterministic TypeScript recipe & store catalog crawler (`Node 22 + Zod + Vitest + local ONNX embeddings`) populating `crawler/data/retailer-catalog.sqlite` for the Java backend's RAG product matcher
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
   - `POST /api/v1/meal-plan` — builds a curated multi-day meal plan (`MealPlanRequest` -> `MealPlanResponse`) with ingredient-overlap scoring, scheduled `slots`, and swap `alternatives`.
   - `GET /api/v1/recipes` & `GET /api/v1/recipes/{code}` — list or load individual curated unified recipes directly by URL.
   - `POST /api/v1/product-matches` — single-call Holistic RAG Shopping Assistant over the `16,542` store products in `crawler/data/retailer-catalog.sqlite`, sending 1 whole-basket LLM request with recipe/servings context, pre-computed pack/leftover math, and natural-language shopper preferences (`Asia Market` first for Asian specialty items; `Dunnes Stores Simply Better` → `Dunnes` → `Tesco` for everyday groceries; biggest pack `<=` recipe quantity), and returning a `#1` `recommended: true` pick (auto-preselected on `/groceries`) plus ranked alternatives.
3. **Data Locations (`backend/src/main/resources/` & `crawler/data/`):**
   - `catalog/ingredients.json` — single source of truth for **257 canonical ingredients** (`code`, `name`, nullable `form`, canonical `unit`, `vegetarian`, `vegan`).
   - `catalog/retailers.json` — single source of truth for the **3 supported retailers** (`tesco`, `dunnes`, `asia-market`).
   - `recipes/recipes.json` — **120 unified curated recipes**. On startup, `SampleRecipeLibrary` validates every recipe against `CatalogLibrary`, enriches canonical ingredient names/forms, and computes `dietLabels` (`vegetarian`, `vegan`).
   - `crawler/data/retailer-catalog.sqlite` — **16,542** crawled edible store products (`asia-market`: 1,883 embedded, `tesco`: 4,202 embedded, `dunnes`: 10,457 — currently unembedded; run `npm run index-catalog` in `crawler/`) with 384-dim `bge-small-en-v1.5` float32 embeddings and `rag_basket_cache`.
4. **Client State (`frontend/`):**
   - Curated and AI recipes share the same card grid (`PreferencesForm.tsx`), detail page (`/recipes/:recipeCode` → `RecipeDetailsPage.tsx`), `1–8` serving scaler, multi-day meal plan flow, and `/groceries` merged checklist (`GroceriesPage.tsx`).
   - Visitor plan state persists in `localStorage` (`meal-planner.visitor-plan`, schema version `7` in `src/visitorPlanStorage.ts`).
   - Cart transfers use `src/retailerCartBridge.ts` (`stage-multi-retailer-cart` and `stage-retailer-cart`) so visitors can shop across multiple stores sequentially in 1 click (or 1 store individually).

## Current State & Handoff Notes

### Implemented & Automated-Verified
- **Unified JSON formats & 3 base units:** Recipes (`recipes/recipes.json`) and canonical ingredients (`catalog/ingredients.json`) share strict startup validation and direct `G`/`ML`/`EACH` pack math. Product matching runs over `crawler/data/retailer-catalog.sqlite` via the RAG matcher (no static `catalog/products.json`).
- **Multi-day meal planning:** Curated multi-day schedule generation (`POST /api/v1/meal-plan`) with overlap scoring, swap alternatives, and merged grocery lists.
- **Archived legacy pool:** All 90 original research records remain in `recipes-archive/legacy-records/` ready to convert and add to `backend/src/main/resources/recipes/recipes.json` as retail product coverage expands.
- **Cart Helper extension (`extension/`, v0.3.3):** Unified multi-store sequential queue across **Dunnes**, **Tesco Ireland**, and **Asia Market**, pausing safely for manual review on login prompts or uncertain basket writes. Checkout is always manual.

### Remaining / Future Work
- **Index pending Dunnes rows:** Run `npm --prefix crawler run index-catalog` to compute embeddings for the 10,457 unembedded `dunnes` rows in `crawler/data/retailer-catalog.sqlite`.
- **Convert more recipes from `recipes-archive/legacy-records/`:** Add new canonical entries to `catalog/ingredients.json` and append converted `G`/`ML`/`EACH` recipes to `recipes/recipes.json`.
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
npm run crawl -- --limit 36     # Fetch & cache Gousto recipes, then normalize
npm run normalize               # Pure offline deterministic pass over .cache/
npm run sync-catalog            # Crawl full Asia Market, Tesco & Dunnes catalogs + embed into SQLite (--clean to wipe first)
npm run index-catalog           # Re-embed any unindexed rows in retailer-catalog.sqlite locally
npm run delete-catalog -- --stores dunnes   # Delete rows for specified store(s) or --all
npm run promote                 # Promote covered recipes to backend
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
