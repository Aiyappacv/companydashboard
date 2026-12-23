# Deployment Checklist — HAN DIGITAL Operations Dashboard

Use this checklist for every promotion to `main` and every production schema change.

## One-time setup

- [ ] `main` branch protection requires a PR, review, and the `CI Gate` status check.
- [ ] Vercel project `companydashboard-m57g` has `main` as Production branch and `CI Gate` configured as a required check / ignore-invalid-commits rule.
- [ ] Vercel deployment queuing / overlapping production deployment protection is enabled.
- [ ] `development` branch created (if used) and configured as a preview branch in Vercel.
- [ ] Vercel Production env verified: `DATABASE_URL` (Supabase), `JWT_SECRET`, `CORS_ORIGINS`, `ENVIRONMENT=production`, `NEXT_PUBLIC_API_URL=/api/v1`, `SEED_DEMO_DATA=false`.
- [ ] Vercel Preview env has a non-production `DATABASE_URL` if preview data is required.
- [ ] GitHub repository secret `PRODUCTION_DATABASE_URL` set to the Supabase URL with `?sslmode=require`.
- [ ] GitHub Environment `production-migrations` created with required reviewers and deployment branch restricted to `main`.

## Every code release

- [ ] Changes are on `feature/*` or `bugfix/*`, PR opened into `development`, CI Gate green, preview tested.
- [ ] Promotion PR opened from `development` into `main`; CI Gate green (frontend + backend).
- [ ] No `.env`, `.env.local`, or credential appears in the diff (`ci.yml` checks this too).
- [ ] `vercel.json` services (`app`, `backend`) and `/api/(.*)` rewrite unchanged.
- [ ] Check Alembic head count before merging if migrations were added (`cd backend && alembic heads`).
- [ ] Merge to `main`; confirm Vercel creates **one** Services deployment for `git-main` and reaches Ready.
- [ ] Record the deployed commit SHA from Vercel and the `CI Gate` job summary.
- [ ] Smoke test `/health`, login, dashboard, import, grading, and exited-employee views on `https://companydashboard-m57g.vercel.app`.

## Every production migration (separate, approved step)

- [ ] Verify a recent Supabase backup/recovery point.
- [ ] Ensure application deployment is not concurrently modifying the schema.
- [ ] Run **Actions → Production Database Migration (Manual Approval) → Run workflow** on `main` with:
  - `target=supabase-production`
  - `backup_verified=yes`
  - `expected_head=<single Alembic head>`
- [ ] Wait for required reviewers in the `production-migrations` environment to approve.
- [ ] Confirm workflow logs show the expected Supabase host, single head, current revision, `alembic upgrade head`, and final revision. Confirm no seed scripts ran.
- [ ] Never run `alembic downgrade`, `TRUNCATE`, `DROP TABLE`, or `seed_if_empty` against production.

## Rollback

- [ ] Restore the last known-good Vercel production deployment (app + backend together).
- [ ] Remember: application rollback **does not** reverse database migrations; handle schema reversal separately with a verified backup or reviewed downgrade.
