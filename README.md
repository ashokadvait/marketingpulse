# MarketingPulse

Automated multi-tenant marketing reporting SaaS for **Google Analytics 4**, **Google Search Console**, **Google Ads**, and **Google Business Profile**.

## Architecture

- `apps/web` — Next.js App Router dashboard, API route handlers (`/api/v1`), and hosted report portal
- `apps/worker` — Standalone Node.js BullMQ worker for data collection, normalization, report rendering, and email delivery
- `packages/config` — Zod environment validation, AES-256-GCM secret encryption (`SecretCipher`), and structured JSON logging with redaction
- `packages/database` — Prisma schema and PostgreSQL client
- `packages/queue` — Redis connection and BullMQ queue definitions
- `packages/shared` — Shared domain types and API contracts

> **No GCP API keys in `.env`:** Google OAuth Client ID/Secret and the Google Ads Developer Token are stored encrypted in PostgreSQL (`PlatformSetting`) via the Platform Settings UI, allowing a single agency Google account to manage all client websites.

## Local Setup

### 1. Prerequisites

- Node.js `>= 22`
- pnpm `>= 10`
- Docker (for local PostgreSQL 16 and Redis 7)

### 2. Configure environment

```bash
cp .env.example .env
```

Generate a 32-byte hex `ENCRYPTION_MASTER_KEY` and `AUTH_SECRET` if running outside local dev:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Start PostgreSQL and Redis

```bash
docker compose up -d
```

_(If your Docker installation doesn't include the Compose plugin, you can start `postgres:16-alpine` and `redis:7-alpine` directly with `docker run` using the credentials in `docker-compose.yml`.)_

### 4. Install dependencies & initialize database

```bash
pnpm install
pnpm db:generate
pnpm db:migrate
```

### 5. Run web & worker

In two terminals:

```bash
pnpm dev:web
pnpm dev:worker
```

Verify connectivity at `http://localhost:3000/api/health`.

## Scripts

| Command             | Description                       |
| ------------------- | --------------------------------- |
| `pnpm dev:web`      | Start Next.js dev server          |
| `pnpm dev:worker`   | Start BullMQ worker in watch mode |
| `pnpm lint`         | Run ESLint across workspace       |
| `pnpm format:check` | Check Prettier formatting         |
| `pnpm typecheck`    | Typecheck all apps and packages   |
| `pnpm test`         | Run Vitest suite                  |
| `pnpm db:generate`  | Generate Prisma client            |
| `pnpm db:migrate`   | Run Prisma migrations             |
