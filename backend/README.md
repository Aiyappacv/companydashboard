# Backend (FastAPI + PostgreSQL)

## Prerequisites
- Python 3.11+
- PostgreSQL 18 (local) with a database named `company_db` created in pgAdmin

## Setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `.env` with your local PostgreSQL credentials:

```env
DATABASE_URL=postgresql+psycopg://<user>:<password>@localhost:5432/company_db
JWT_SECRET=<long-random-secret>
CORS_ORIGINS=http://localhost:3000
SEED_DEMO_DATA=true
SEED_SUPERUSER_EMAIL=ananya.rao@fallkm.tech
SEED_SUPERUSER_PASSWORD=ChangeMe!2026
```

## Run

```bash
cd backend
source .venv/bin/activate
uvicorn app.main:app --reload --port 8000
```

On first startup with `SEED_DEMO_DATA=true`, the API creates tables and seeds the current dashboard demo snapshot, reference data, notification settings, capacity assumptions, report definitions, and the initial superuser.

## API

- `GET /health`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`
- `GET /api/v1/dashboard`
- `POST /api/v1/alerts/{id}/acknowledge|assign|resolve|reopen`
- `GET/PUT /api/v1/notification-settings`
- `GET/PUT /api/v1/capacity/assumptions`
- `GET/POST/PATCH/DELETE /api/v1/employees`
- `GET/POST/PATCH/DELETE /api/v1/projects`

## Production notes

- Set `ENVIRONMENT=production`
- Use a hosted PostgreSQL `DATABASE_URL` with SSL
- Set a strong `JWT_SECRET`
- Set `CORS_ORIGINS` to the deployed frontend URL
- Run Alembic migrations before deploy (Alembic scaffold can be added; `create_all` is used for local bootstrap)
- Never commit `.env` or secrets
