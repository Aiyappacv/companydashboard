# FALLKM Operations Command

A premium, fully connected operations, workforce and delivery dashboard for **FALLKM TECH LLP**, built with Next.js App Router, TypeScript, Tailwind CSS v4 and Base UI.

The application is a deterministic demonstration environment: every number is computed from one seeded snapshot, clearly labelled **DEMO**, with no live customer or employee data.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Quality checks:

```bash
npm run lint
npx tsc --noEmit
npm run build
```

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Overview cockpit: 10 derived KPIs, health mix, planned vs actual progress, workforce, capacity, productivity, signal field, attention list |
| `/projects` | Searchable / sortable / paginated project register, portfolio timeline, ETA forecast and project detail drawer |
| `/workforce` | Headcount, FTE vs contract mix, designation capacity, movement timeline |
| `/employees` | Employee directory with designation/status/location filters and profile drawer |
| `/capacity` | Demand vs supply, project capacity plan, explainable recommendations and a what-if simulator |
| `/productivity` | Planned vs actual AHT, project and employee variance, trends, heatmap and interpretation |
| `/alerts` | Signal centre with severity/status workflow, assignment, history, email settings and preview |
| `/reports` | Operating report catalogue, real CSV exports, printable board pack |
| `/settings` | Appearance, notification preferences, operating assumptions and demo controls |
| `/fernly` | Integrated standalone Fernly workspace component demo |

## Architecture

```text
src/
  app/                    App Router pages, loading/error/404 states
  components/
    charts/               Recharts + lazy R3F signal scene
    dashboard/            Shell, filters, drawers, tables, status system
    providers/            Theme, dashboard state, toaster composition
    ui/                   Base UI component library and Fernly workspace
  lib/
    calculations/         All KPIs, RAG, capacity, alerts and chart series
    data/demo.ts          Seeded snapshot (104 people, 10 projects, movements)
    services/             DashboardService contract + mock implementation
    utils/                Date and formatting helpers
  types/index.ts          Shared domain contracts
```

### Single data source

`src/lib/services/types.ts` defines the service contract:

```ts
getProjects(), getEmployees(), getProjectMetrics(), getCapacityPlan(),
getAlerts(), getEmployeeMovements(), getDashboardSummary()
```

`src/lib/services/mock.ts` currently builds a complete `DashboardModel` synchronously from the seeded snapshot. The dashboard provider consumes that model, so filters, alert overrides, notification settings and drawers all stay consistent across routes.

### Replace the demo with an API

1. Implement `DashboardService` in a new file, for example `src/lib/services/http.ts`.
2. Map each method to your backend endpoints, passing active filters through.
3. Return data matching the types in `src/types/index.ts`; keep calculations on the server where possible.
4. Swap the exported service in `src/lib/services/index.ts` and, when the data becomes asynchronous, load the model through the provider with an explicit loading/error state.
5. Remove or gate the **DEMO** labels and freshness copy once live data is connected.

No front-end route needs to change: pages only consume the typed model and provider, never the seed data directly.

## Interaction notes

- Global search, date range, project, designation, manager and employment filters affect every view.
- Alert workflow state and notification preferences live in the client provider for the session. No email is sent and no credentials are stored.
- CSV exports are generated from the currently filtered data. Reports can also be printed to PDF using the browser print dialog.
- Charts animate with Recharts and the interface respects `prefers-reduced-motion`.
- The R3F signal field is lazy-loaded and falls back to an SVG field when WebGL is unavailable.

## Demo data

The snapshot is fixed at **02 Dec 2026, 09:30 IST** (`2026-12-02T09:30:00+05:30`) for deterministic rendering. The expected portfolio mix is 7 projects on track, 2 at risk and 1 delayed, with 104 people (74 FTE, 30 contract).
