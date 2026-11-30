# Meal Planner & Grocery Shopping Assistant

A full-stack web application (and optional Chrome extension) for shoppers in Ireland. Visitors choose meal preferences without logging in, browse curated recipes or generate AI meal ideas, and turn the dish into a grocery checklist matched to verified products from **Tesco Ireland**, **Dunnes Stores**, and **Asia Market**.

## Project Structure

- `backend/` — Java 21, Spring Boot 3.5, Gradle, Spring Data JPA, Flyway, PostgreSQL 17
- `frontend/` — React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query
- `extension/` — Optional Manifest V3 Chrome extension (WXT + React) to step through selected items in Dunnes, Tesco, or Asia Market carts
- `recipes-archive/` — Archived legacy research recipe records (`legacy-records/*.json`) preserved for converting additional curated dishes
- `compose.yaml` — Local PostgreSQL 17.11 container (`127.0.0.1:5432`)

## Architecture & Unified Data Model

1. **Single Unified `Recipe` Format & 3 Base Units (`G`, `ML`, `EACH`):**
   - Both curated sample recipes and AI-generated recipes share one structure (`MealSuggestionsResponse.Recipe` / `MealRecipe`) and strictly use the **3 canonical base units** (`G`, `ML`, `EACH`), matching retail product `PackUnit` 1-to-1 with zero unit conversion required.
   - Optional `note` strings on ingredients (e.g. `"about 2 tbsp"`, `"peeled and diced"`) preserve human-friendly cooking guidance without breaking numeric scaling or pack calculation.
   - Recipes never contain retail product names, URLs, prices, or stock — only canonical ingredient `code`s.
2. **API Surface (`backend/`):**
   - `GET /api/v1/options` — supported cuisines (13 + `any`), meal types, diets, cooking times, catalog ingredients, retailers, defaults, and active `generationMode` (`sample` or `live`).
   - `POST /api/v1/meal-suggestions` — returns `MealSuggestionsResponse` (`{ generationMode, message, recipes }`) for either curated `"sample"` mode or `"live"` OpenAI/DeepSeek `/responses` mode. Failed live requests never silently fall back to samples.
   - `GET /api/v1/recipes` & `GET /api/v1/recipes/{code}` — list or load individual curated unified recipes directly by URL.
   - `POST /api/v1/product-matches` — matches needed ingredients (`G`, `ML`, or `EACH`) against PostgreSQL retail products, rounding pack counts upward (`packsNeeded`) or flagging `manualCheckRequired: true` for store items sold loose without a fixed pack weight.
3. **Data Locations (`backend/src/main/resources/`):**
   - `db/migration/V1__init_catalog.sql` — schema and seed data for **79 canonical ingredients**, **3 retailers** (`tesco`, `dunnes`, `asia-market`), and **75 verified retail products**.
   - `shopping/ingredients.json` — single source of truth for `IngredientPolicy` (`name`, `form`, `vegetarian`, `vegan`, and allowed `units` in `G`/`ML`/`EACH`). Every DB ingredient must have an entry here.
   - `recipes/recipes.json` — unified curated recipes (seeded with **7 store-covered dishes**). On startup, `SampleRecipeLibrary` validates every recipe against `IngredientPolicy`, enriches canonical ingredient names/forms, and computes `dietLabels` (`vegetarian`, `vegan`).
4. **Client State (`frontend/`):**
   - Curated and AI recipes share the same card grid (`PreferencesForm.tsx`), detail page (`/recipes/:recipeCode` → `RecipeDetailsPage.tsx`), `1–8` serving scaler, and `/groceries` checklist (`GroceriesPage.tsx`).
   - Visitor plan state persists in `localStorage` (`meal-planner.visitor-plan`, schema version `5` in `src/visitorPlanStorage.ts`).
   - Cart transfers use `src/retailerCartBridge.ts` (`stage-retailer-cart`) to hand a single store's selected items to the Chrome extension.

## Current State & Handoff Notes

### Implemented & Automated-Verified
- **Unified recipe format & 3 base units:** Curated and AI recipes share a single DTO, single detail route (`/recipes/:code`), proportional serving scaling, and direct `G`/`ML`/`EACH` pack math.
- **Archived legacy pool:** All 90 original research records remain in `recipes-archive/legacy-records/` ready to convert and add to `backend/src/main/resources/recipes/recipes.json` as retail product coverage expands.
- **Cart Helper extension (`extension/`, v0.3.3):** Unified single-store queue across **Dunnes**, **Tesco Ireland**, and **Asia Market**, pausing safely for manual review on login prompts or uncertain basket writes. Checkout is always manual.

### Remaining / Future Work
- **Convert more recipes from `recipes-archive/legacy-records/`:** Add verified Tesco/Dunnes/Asia Market products (via a new `V2__*.sql` Flyway migration + `shopping/ingredients.json` entries) and append converted `G`/`ML`/`EACH` recipes to `backend/src/main/resources/recipes/recipes.json`.
- **Checklist export:** Add plain-text clipboard copy and print layout on `/groceries`.
- **Manual live verification:** Real-provider culinary/latency spot-check for AI mode; live signed-in Tesco and Asia Market cart queue checks with the unpacked extension.
- **Packaging & CI:** Optional full-stack `compose.yaml` and GitHub Actions workflow.

### Guardrails for Contributors & Agents
- **Secrets:** Keep credentials in the git-ignored root `.env` only. Never log `.env` values, commit real keys, or expose secrets via `VITE_` variables. `backend/src/test/resources/application.properties` clears `spring.config.import` so tests stay isolated from `.env`.
- **Units:** Keep all recipe, policy, AI schema, and product-match units strictly within `G`, `ML`, and `EACH`.
- **Migrations:** Add new `V2__*.sql` migrations when evolving an existing database; if editing `V1__init_catalog.sql` during local development, reset the local Postgres `public` schema (`docker compose down -v && docker compose up -d --wait`).

## Quick Start

**Prerequisites:** Docker (with Compose), JDK 21, Node.js 22.12+ & npm.

### 1. Start PostgreSQL

Copy `.env.example` to `.env` (git-ignored) and set `POSTGRES_PASSWORD`:

```sh
cp .env.example .env
docker compose up -d --wait
```

### 2. Run the Backend (`http://localhost:8080`)

Spring Boot automatically imports `../.env` (or `.env`) and applies Flyway migrations on startup:

```sh
cd backend
./gradlew bootRun
```

### 3. Run the Frontend (`http://localhost:5173`)

```sh
cd frontend
npm ci
npm run dev
```

Open **http://localhost:5173** in your browser (Vite proxies `/api` to `http://localhost:8080`).

## Optional: Live AI Generation

Set these in your root `.env` and restart the backend:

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

## Running Tests & Builds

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

**Backend** *(requires Docker running for Testcontainers PostgreSQL)*:
```sh
cd backend
./gradlew test
./gradlew build
```
