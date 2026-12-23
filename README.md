# FALLKM Operations Command

FALLKM Operations Command is a full-stack dashboard for workforce, project, and operations management. It includes a Next.js frontend and a FastAPI + PostgreSQL backend.

The app covers employee directory management, workforce/headcount views, project allocation insights, imports/exports, and role-based access control.

## Tech Stack

- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS v4, Base UI/shadcn-style components, Recharts, `xlsx`
- **Backend:** FastAPI, SQLAlchemy, Alembic, PostgreSQL (psycopg)
- **Auth:** JWT access/refresh token flow (backend) with protected API routes

## Project Structure

```text
.
├── src/                     # Next.js frontend (App Router)
│   ├── app/                 # Routes/pages (dashboard, employees, workforce, projects, etc.)
│   ├── components/          # UI, charts, providers, dashboard components
│   ├── lib/                 # API client, calculations, utilities, services
│   └── types/               # Shared frontend types
├── backend/                 # FastAPI backend
│   ├── app/
│   │   ├── api/routes/      # API endpoints (auth, employees, workforce, imports, dashboard, etc.)
│   │   ├── models/          # SQLAlchemy models
│   │   ├── services/        # Business/import logic
│   │   ├── db/              # DB session/base
│   │   └── core/            # Config/settings
│   ├── alembic/             # Database migrations
│   ├── tests/               # Backend tests
│   └── requirements.txt
└── README.md
```

## Prerequisites

- Node.js 20+ (recommended) and npm
- Python 3.11+
- PostgreSQL (local or hosted)

## Local Setup

### 1) Backend (FastAPI)

#### macOS / Linux

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

#### Windows (PowerShell)

```powershell
cd backend
py -3 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

#### Windows (Command Prompt)

```cmd
cd backend
py -3 -m venv venv
venv\Scripts\activate.bat
pip install -r requirements.txt
copy .env.example .env
```

> If `py` is not available, use `python` instead (e.g. `python -m venv venv`). If PowerShell blocks script execution, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` in that terminal session, then activate again.

Update `backend/.env` with your local values (database URL, JWT secret, CORS origin, seed settings).

Run migrations (recommended):

#### macOS / Linux

```bash
cd backend
source venv/bin/activate
alembic upgrade head
```

#### Windows (PowerShell / Command Prompt)

```powershell
cd backend
.\venv\Scripts\Activate.ps1   # PowerShell
# venv\Scripts\activate.bat   # Command Prompt
alembic upgrade head
```

Start the API:

#### macOS / Linux

```bash
cd backend
source venv/bin/activate
uvicorn app.main:app --reload --port 8000
```

#### Windows (PowerShell / Command Prompt)

```powershell
cd backend
.\venv\Scripts\Activate.ps1   # PowerShell
# venv\Scripts\activate.bat   # Command Prompt
uvicorn app.main:app --reload --port 8000
```

Backend default URL: `http://localhost:8000`  
API base: `http://localhost:8000/api/v1`

### 2) Frontend (Next.js)

In a new terminal (same commands on macOS, Linux, and Windows):

```bash
npm install
npm run dev
```

Frontend URL: `http://localhost:3000`

## Environment Variables

### Frontend

Create `.env.local` in the project root if needed:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
```

Notes:
- In local development, the app falls back to `http://localhost:8000/api/v1` if not set.
- When deployed as the Vercel Services project in this repository, set `NEXT_PUBLIC_API_URL=/api/v1`. The `vercel.json` rewrite sends `/api/*` to the FastAPI service, so the browser stays same-origin.
- If the backend is deployed as a separate Vercel project/domain, set the full `https://<backend-domain>/api/v1` URL and add the frontend origin to `CORS_ORIGINS`.
- Never point `NEXT_PUBLIC_API_URL` at localhost in a production build; the client now falls back to same-origin `/api/v1` instead of breaking the login page.

### Backend (`backend/.env`)

Example:

```env
ENVIRONMENT=local
DATABASE_URL=postgresql+psycopg://<user>:<password>@localhost:5432/<db_name>
JWT_SECRET=<long-random-secret>
CORS_ORIGINS=http://localhost:3000
SEED_DEMO_DATA=true
SEED_SUPERUSER_EMAIL=ananya.rao@fallkm.tech
SEED_SUPERUSER_PASSWORD=ChangeMe!2026
```

Production notes:
- Set `ENVIRONMENT=production`
- Use a strong `JWT_SECRET`
- Use a hosted PostgreSQL `DATABASE_URL` (SSL as required); plain `postgresql://` URLs are normalized to the installed `psycopg` v3 driver
- Set `CORS_ORIGINS` to the deployed frontend URL (comma-separated). The defaults also allow `https://companydashboard-m57g.vercel.app` and `https://companydashboard-*.vercel.app` previews via `CORS_ORIGIN_REGEX`
- Set `SEED_DEMO_DATA=false` so production never seeds demo users
- Run `alembic upgrade head` against the production database before deploying

### Deployed architecture (Vercel Services)

This repository deploys as one Vercel Services project with two services:

- `app`: Next.js frontend
- `backend`: FastAPI (`app.main:app`)

`vercel.json` rewrites `/api` and `/api/*` to the `backend` service and everything else to `app`. The frontend therefore uses the same-origin `/api/v1` base in production.

## Common Commands

### Frontend

```bash
npm run dev      # start dev server
npm run lint     # lint
npx tsc --noEmit # type check
npm run build    # production build
npm run start    # run production build
```

### Backend

#### macOS / Linux

```bash
cd backend
source venv/bin/activate
uvicorn app.main:app --reload --port 8000
python -m pytest -q
alembic upgrade head
```

#### Windows (PowerShell)

```powershell
cd backend
.\venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8000
python -m pytest -q
alembic upgrade head
```

#### Windows (Command Prompt)

```cmd
cd backend
venv\Scripts\activate.bat
uvicorn app.main:app --reload --port 8000
python -m pytest -q
alembic upgrade head
```

## Main Modules (High Level)

- **Dashboard / Workforce:** workforce KPIs, employment mix, designation mix, project headcount overview, filters and drill-down views.
- **Employee Directory:** employee registry table, search/filter/sort, add/edit/delete flows (permission-based), custom columns, Excel export.
- **Imports:** employee directory workbook import (preview + validation + conflict handling) and project headcount workbook import (preview/commit, idempotent updates).
- **Auth & Permissions:** login/session handling and role-based access for protected actions (e.g., admin-only destructive operations).

## Data & Import Notes

- Employee Directory is backed by the `employees` database records (not frontend-only mock data).
- Employee directory import expects the workbook format used by the project (including `Dashboard_Template`; `Mark_HC_Split` is used for project/headcount reconciliation where applicable).
- Project Headcount import supports `.xlsx/.xls` workbooks with matching columns (sheet name does not need to be hardcoded), validates data before commit, and updates existing rows without creating duplicates.
- Missing/unmatched values are handled safely (no fabricated project/date values). Unmatched records may be flagged for review.

## Troubleshooting

- **Frontend cannot reach backend:** confirm backend is running on port `8000` and `NEXT_PUBLIC_API_URL` is correct.
- **401 Unauthorized in UI:** sign in again (expired session). The frontend uses the centralized API client/refresh flow for protected requests.
- **Import/export fails:** check backend logs, file format/columns, and user permissions.
- **Schema errors after pulling changes:** run `cd backend && source venv/bin/activate && alembic upgrade head`.
- **CORS errors:** ensure `CORS_ORIGINS` in `backend/.env` includes the frontend URL.

## Security / Git Notes

- Do not commit `.env` files or secrets.
- Use environment variables for API URLs, DB credentials, and JWT secrets.
- Review admin/destructive actions (delete/remove data) before use in shared environments.

## CI/CD Pipeline and Deployment Guide

### Observed architecture (do not duplicate deployments)

This repository (`Aiyappacv/companydashboard`) deploys through an existing **single Vercel Services project** (`companydashboard-m57g`, framework preset `Services`, root `.`, Node.js `26.x`) connected to GitHub:

| Service | Root | Entrypoint | Framework |
| --- | --- | --- | --- |
| `app` | `.` | Next.js app router | Next.js |
| `backend` | `backend` | `app.main:app` | FastAPI |

`vercel.json` rewrites `/api` and `/api/(.*)` to the `backend` service and everything else to `app`, so the frontend uses the same-origin `/api/v1` base in production. The GitHub Actions workflows below **do not run `vercel deploy`**; Vercel's existing GitHub integration remains the sole deployment mechanism for both services.

- Production URL: `https://companydashboard-m57g.vercel.app`
- Production database: Supabase PostgreSQL (`*.pooler.supabase.com`), configured as Vercel's `DATABASE_URL`
- Production branch: `main` (the only remote branch at the time of setup)
- Migrations: Alembic under `backend/alembic/versions/` (single linear head)

### Pipeline architecture

```mermaid
flowchart TD
  DEV[Developer push / PR] --> GH[GitHub Actions: CI]
  GH --> FE[frontend-ci<br/>npm ci · ESLint · tsc · next build · npm audit]
  GH --> BE[backend-ci<br/>Python 3.11 · pytest on ephemeral Postgres<br/>Alembic heads + offline SQL · config/secret checks]
  FE --> GATE[CI Gate required check]
  BE --> GATE
  GATE -- success + Vercel Required Checks --> VERCEL[Vercel Services Git integration]
  VERCEL --> PREVIEW[PR / development preview deployments]
  VERCEL --> PROD[main -> Production: app + backend services]
  GATE -- approval required --> MIG[Manual workflow: Production Database Migration<br/>production-migrations environment]
  MIG --> SUPA[(Supabase PostgreSQL<br/>alembic upgrade head)]
```

### Branch strategy

| Branch | Purpose |
| --- | --- |
| `main` | Production-ready code; Vercel production deployments |
| `development` | Integration/staging; Vercel preview deployments (create manually; does not exist yet) |
| `feature/*` | New features; PR into `development` |
| `bugfix/*` | Bug fixes; PR into `development` |

Promotion flow: `feature/*` / `bugfix/*` → PR to `development` → CI Gate → preview validation → PR `development` → `main` → CI Gate → Vercel production deployment. Branch creation and promotion are manual; no workflow creates branches or pushes commits.

### GitHub Actions workflows

| File | Trigger | What it does |
| --- | --- | --- |
| `.github/workflows/ci.yml` | PRs to `main`/`development`; pushes to `main`, `development`, `feature/**`, `bugfix/**`; manual dispatch | `frontend-ci` (Node 26, `npm ci`, ESLint, `npx tsc --noEmit`, `npm run build`, non-blocking `npm audit`), `backend-ci` (Python 3.11, compile/import check, full `pytest` against a disposable `postgres:16-alpine` service with Alembic migrations + test fixture, `pip check`, non-blocking `pip-audit`, Alembic head/history/offline SQL/destructive-statement checks, YAML + `vercel.json` + secret hygiene checks), and `ci-gate` (fails unless both jobs pass; print commit SHA). |
| `.github/workflows/production-migration.yml` | Manual `workflow_dispatch` only | Protected `production-migrations` environment; requires typing `supabase-production` and confirming backup/recovery; verifies single expected Alembic head and non-destructive offline SQL; validates Supabase host + TLS; runs `alembic current` then `alembic upgrade head` once (concurrency locked, no parallel runs); no seed scripts and no downgrades. |

`CI Gate` is the single required status check to configure in GitHub branch protection and Vercel Required Checks. Vulnerability audits are reported in the job summary without blocking deployment on pre-existing advisories; all lint, type, build, syntax, import, pytest, Alembic, and configuration checks are blocking.

### Required GitHub Secrets and Environment configuration

| Location | Name | Value / purpose |
| --- | --- | --- |
| Repository secret | `PRODUCTION_DATABASE_URL` | Supabase PostgreSQL URL for the controlled migration workflow **only**, including `?sslmode=require` (append `?sslmode=require` or `&sslmode=require` if copying from Vercel). Never printed in logs. |
| GitHub Environment `production-migrations` | Required reviewers | Assign 1–2 maintainers; restrict deployment branches to `main`. This enforces manual approval before `alembic upgrade head`. |

CI does not need production secrets: `backend-ci` uses a disposable service-container database with CI-only dummy credentials.

### Required Vercel environment variables (`companydashboard-m57g`)

Already present for **Production** (verified by name only, values never exposed here):

| Variable | Scope | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Production (required) | Supabase URL; plain `postgres://` / `postgresql://` is normalized by the backend to psycopg v3. Add a dedicated preview database URL for **Preview** if preview deployments need data. |
| `JWT_SECRET` | Production, Preview | Strong production secret; separate value for preview. |
| `CORS_ORIGINS` | Production | Include `https://companydashboard-m57g.vercel.app` (plus any custom domain). |
| `ENVIRONMENT` | Production | `production` (disables local DB fallback and local bootstrap DDL). |
| `NEXT_PUBLIC_API_URL` | Production | `/api/v1` (same-origin via Vercel Services rewrites; no private credentials). |
| `SEED_DEMO_DATA` | Production, Preview | `false` in production; never seed demo users in production. |

### Exact GitHub setup instructions (one-time manual steps)

1. **Branch protection for `main`:** GitHub → Settings → Branches → Add rule for `main` → require a pull request before merging (block direct pushes) → require status checks to pass → select `CI Gate` → optionally require review approval.
2. **Prevent failed CI from deploying:** Vercel → `companydashboard-m57g` → Settings → Git → enable required checks / ignore invalid commits for `CI Gate`, and keep `main` as the Production branch. Also enable deployment queuing / prevent overlapping production deployments.
3. **Preview branch:** Create `development` from `main` and set it as the preview branch in Vercel Git settings if you want branch previews in addition to PR previews.
4. **Migration secret:** Add repository secret `PRODUCTION_DATABASE_URL` pointing to the Supabase production database with `?sslmode=require`.
5. **Protected environment:** GitHub → Settings → Environments → New environment `production-migrations` → add required reviewers and restrict deployments to `main`.
6. **Confirm Preview env:** Add a separate `DATABASE_URL` for Vercel Preview (a non-production Supabase or preview database) if preview deployments must render live data.

### Preview and production deployment instructions

- **Preview:** Open a PR against `development` or `main`, or push to `development`/`feature/*`/`bugfix/*`. CI runs; Vercel automatically creates a preview deployment for the PR/branch with Preview environment variables.
- **Production:** Merge an approved PR into `main` after `CI Gate` passes. Vercel's GitHub integration builds one Services deployment containing `app` and `backend`. Identify the deployed commit via the Vercel deployment's `git-main` alias, `VERCEL_GIT_COMMIT_SHA`, and the `CI Gate` job summary (`Commit: <sha>`).
- **Schema changes:** Deploy code and migrations separately. If a release adds an Alembic migration, take a Supabase backup, then run **Actions → Production Database Migration (Manual Approval) → Run workflow** with `target=supabase-production`, `backup_verified=yes`, and the current single head as `expected_head`. Approve in the `production-migrations` environment. Never run `alembic downgrade`, seed scripts, or `create_all` against production.

### Troubleshooting failed workflows

| Symptom | Check |
| --- | --- |
| `Frontend CI` fails | Read ESLint / `tsc --noEmit` / `next build` step logs; fix code (do not disable rules or skip checks). |
| `Backend CI` fails on pytest | Reproduce with `cd backend && python -m pytest -q -rs` against a local/ephemeral Postgres after `alembic upgrade head` and `python -m tests.ci_bootstrap`. |
| Alembic "Expected one migration head" | Multiple `down_revision` chains: merge branches into one linear head; never edit existing revisions. |
| Destructive SQL check fails | Review the newly added migration; avoid `DROP TABLE`, `TRUNCATE`, or `DELETE FROM` in upgrades. |
| Migration workflow refuses target DB | `PRODUCTION_DATABASE_URL` must point to `*.supabase.com` and include `sslmode=require`; do not print or paste credentials into logs. |
| Vercel deploys despite failed CI | Enable Vercel Required Checks / Ignore Invalid Commits for `CI Gate` and enforce branch protection on `main`. |

### Rollback

1. **Application:** In Vercel → Deployments → select the last known-good production deployment → **Rollback / Promote to Production**. This restores the previously built `app` + `backend` services together.
2. **Database:** Application rollback **does not reverse Alembic migrations**. If a migration must be undone, restore from a verified Supabase backup or perform a separately reviewed `alembic downgrade` under the `production-migrations` approval process.

See [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md) for the operational release checklist.
