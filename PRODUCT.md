# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary audience: reviewers, hiring managers, engineers, and product peers evaluating Meal Planner as a portfolio and live demo project showcasing end-to-end AI meal planning and grocery shopping automation, alongside real Irish grocery shoppers testing the end-to-end flow locally.

## Product Purpose

Meal Planner turns meal preferences into practical recipes and an actionable supermarket shopping list in seconds. Visitors pick cuisine, meal type, cooking time, diet, servings (1–8), and ingredient exclusions, explore 120 curated recipes or generate live AI dishes, automatically match every needed ingredient to real Irish supermarket products via a single-call RAG Shopping Assistant, and stage selected items into store carts in one click.

## Positioning

Unlike generic recipe generators that stop at an ingredient list, Meal Planner bridges cooking and real local retail fulfillment: it combines deterministic metric recipe scaling (`G`, `ML`, `EACH`), multi-day meal planning with overlap scoring, local ONNX vector retrieval over 16,542 crawled products from Dunnes Stores, Tesco Ireland, and Asia Market, a single-call preference-aware LLM Shopping Assistant, and a Chrome Manifest V3 Cart Helper extension that steps through multiple store carts sequentially.

## Operating Context

- **Web application (`frontend/` + `backend/`):** React 19, TypeScript, Vite, and Tailwind CSS v4 frontend served at `http://localhost:5173`, backed by a Java 21 Spring Boot 3.5 API (`http://localhost:8080`) with three primary routes: `/` (meal discovery & preferences), `/recipes/:recipeCode` (recipe details & 1–8 serving scaler), and `/groceries` (shopping checklist, `#1` recommended product auto-selection, and 1-click multi-store cart staging).
- **Browser automation (`extension/`):** Unpacked Chrome extension (*Meal Planner Cart Helper*) communicating with the local web app to add selected products and pack counts across Dunnes Stores, Tesco Ireland, and Asia Market one store tab at a time, pausing safely for sign-in or manual verification while leaving final checkout with the user.
- **Offline catalog & recipe pipeline (`crawler/`):** Node.js + TypeScript crawler and local `Xenova/bge-small-en-v1.5` embedding indexer maintaining `crawler/data/retailer-catalog.sqlite` and promoted classpath recipes/ingredients.

## Capabilities and Constraints

- Instant browser access with visitor plan state persisted in `localStorage` (`meal-planner.visitor-plan`, no account wall in the current app).
- Dual recipe modes: 120 curated unified recipes (`sample`) and on-demand OpenAI/DeepSeek recipe generation (`live`), never silently falling back to sample recipes when an explicit live request fails.
- Canonical three-unit metric system (`G`, `ML`, `EACH`) across recipes, 257 canonical ingredients, pack calculations (`packsNeeded`), and loose-item manual pack confirmations (`1–50` packs).
- Single-call whole-basket RAG Shopping Assistant returning `#1` `recommended` picks (`assistantNote`, `assistantReason`) with unselected alternatives collapsed behind a toggle, plus 1-click sequential multi-store cart staging.
- Open decisions: whether future iterations keep login-free local-only persistence, manual-only checkout, and the current three-store Irish scope as permanent boundaries or expand them for broader demo scenarios (left open during setup).

## Brand Commitments

- Name: **Meal Planner** (subtitle in app shell: *Meal ideas & grocery helper*; Chrome extension: *Meal Planner Cart Helper*).
- Voice: clear, practical, plain-spoken kitchen and shopping guidance without hype or jargon.

## Evidence on Hand

- Curated dataset of **120** normalized recipes (`backend/src/main/resources/recipes/recipes.json`) and **257** canonical ingredients (`backend/src/main/resources/catalog/ingredients.json`).
- Crawled SQLite catalog of **16,542** real edible grocery products across **Dunnes Stores** (10,457 — currently unembedded), **Tesco Ireland** (4,202 embedded), and **Asia Market** (1,883 embedded) (`crawler/data/retailer-catalog.sqlite`).
- Local illustrative hero asset at `frontend/public/images/kitchen-inspiration.jpg` plus recipe photography URLs in `recipes.json`.
- No customer testimonials, pricing tiers, or public cloud deployment claims exist; do not fabricate them.

## Product Principles

1. **Demonstrate real end-to-end utility:** Every screen should make the jump from meal idea to scaled ingredients to real Irish store baskets feel tangible, fast, and trustworthy.
2. **Automate the tedious, keep the user in control:** Pre-select smart `#1` product recommendations and stage multi-store carts in one click, while keeping alternatives, pack counts, and final checkout transparent and controllable.
3. **Clarity over clutter:** Hide secondary product alternatives until asked, surface clear loading and extension status right where the user acts, and keep copy scannable during real cooking and shopping tasks.
4. **Honest data & failure states:** Use real store product titles, verified URLs, and exact metric math; surface clear recovery actions when live AI generation or browser cart helpers pause or fail.
