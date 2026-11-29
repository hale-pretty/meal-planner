# Meal Planner & Grocery Shopping Assistant

A full-stack web application (and optional Chrome extension) for shoppers in Ireland. Choose meal preferences, browse curated recipes or generate AI meal ideas, and turn the dish into a grocery checklist matched to verified products from **Tesco Ireland**, **Dunnes Stores**, and **Asia Market**.

## Project Structure

- `backend/` — Java 21, Spring Boot 3.5, Gradle, JPA, Flyway, PostgreSQL 17
- `frontend/` — React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query
- `extension/` — Optional Manifest V3 Chrome extension (WXT + React) to step through selected items in Dunnes, Tesco, or Asia Market carts
- `compose.yaml` — Local PostgreSQL 17 container

## Prerequisites

- **Docker** (with Docker Compose)
- **JDK 21**
- **Node.js 22.12+** & **npm**

## Quick Start

### 1. Start PostgreSQL

Copy `.env.example` to `.env` (git-ignored) and set `POSTGRES_PASSWORD`:

```sh
cp .env.example .env
docker compose up -d --wait
```

> If upgrading from an older multi-migration database volume, reset the volume once with `docker compose down -v && docker compose up -d --wait`.

### 2. Run the Backend (`http://localhost:8080`)

Spring Boot automatically loads `.env` from the repository root and runs Flyway migrations on startup:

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

Open **http://localhost:5173** in your browser. Without AI credentials, the app runs in **sample mode** using the 7 shopping-covered recipes from the 90-recipe collection in `backend/src/main/resources/recipes/records/`.

## Optional: Live AI Generation

To enable live AI meal generation (OpenAI or DeepSeek Responses API), set these in your root `.env` and restart the backend:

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

In `chrome://extensions`, enable **Developer mode** and load `extension/.output/chrome-mv3` as an unpacked extension. Select products on the `/groceries` page and click **Add products to [Store] cart**. Checkout and payment are always completed manually.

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
```

**Backend** *(requires Docker running for Testcontainers PostgreSQL)*:
```sh
cd backend
./gradlew test
./gradlew build
```
