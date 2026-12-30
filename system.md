System Overview

Metal & Aluminum Works is a full-stack, role-based business operations dashboard for a single-facility metal & aluminum fabrication shop. It tracks Production Jobs, Inventory (raw materials & finished goods), Customer Orders, Historical Trends, and User Accounts.

Where we are: the design phase is closed (design docs), implementation is complete against requirements-spec-v1.0, the issues found in the first review have all been fixed (see Status), and the deployment phase is prepared (render.yaml, docs/operations.md, CI smoke test). What remains is the actual production launch — see Next Steps.

Key design choices implemented in the current system:

Two roles (server-side RBAC): owner (full read/write + user management) and viewer (read-only). Every route requires a session unless explicitly marked public (login, logout, /health, the built UI); the account is re-checked on every request, so deactivation and role changes apply immediately.
Manual data entry & manual refresh: No IoT/ERP ingestion and no WebSockets/live push. React Query disables window-focus/reconnect refetching (staleTime: 30_000–60_000 ms), the header Refresh Data button calls queryClient.invalidateQueries(), and mutations invalidate every affected view through src/api/invalidation.ts.
Append-only inventory: current stock is always SUM(stock_movements.quantity), can never go below zero (checked under a row lock), and movement signs are enforced by a database CHECK constraint.
Append-only status audit trail: every job and order status change is written to job_status_events / order_status_events (from, to, actor, time) in the same transaction as the change.
Decoupled order & job lifecycles: creating an order does not hold or deduct inventory, and completing a job does not change a linked order's status.
Optimistic concurrency control: job and order updates require a version and return 409 Conflict on mismatch; logging the first production run bumps the job's version.

Tech Stack & Layout
| Layer | Technologies |
| --- | --- |
| Backend (`backend/`) | Fastify v5, Prisma v6 (`multiSchema`, `prisma.config.ts`), PostgreSQL 16, Zod, bcrypt, `@fastify/session` + `connect-pg-simple`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/static`, pino |
| Frontend (`src/`) | React 18, Vite 5 (dev proxy `/api` → `http://127.0.0.1:4000`), React Router v6, TanStack React Query v5, React Hook Form + Zod, Recharts v2, Lucide icons, custom CSS (`index.css`) |
| Tests | Vitest: backend integration tests via `app.inject()` against a real `_test` Postgres rebuilt from migrations; frontend unit tests |
| CI / Deploy | GitHub Actions (typecheck, tests, production smoke test); Render Blueprint (`render.yaml`) |

The backend follows a modular monolith layout under backend/src/modules/<module>/ (routes.ts, service.ts, repository.ts, types.ts, index.ts). Cross-module calls go through barrel exports (production → inventory.recordMovement, reporting → inventory.getItemsBelowThreshold). In production the same Fastify process serves the built UI from dist/ (src/frontend.ts), so UI and API share one origin.

Database Schema (schema.prisma, versioned in prisma/migrations/)

Split across 4 PostgreSQL schemas:

public: User (Role: owner | viewer, active flag, passwordHash) and Session (connect-pg-simple).
production: Job (JobStatus: Pending, In Progress, On Hold, Completed, Cancelled; version, optional orderId and finishedGoodId), ProductionRun, ProductionRunMaterial, JobStatusEvent.
inventory: InventoryItem (ItemType: raw_material | finished_good, lowStockThreshold — 0 turns alerts off) and StockMovement (MovementType: receipt, consumption, adjustment, shipment; signed quantity with a CHECK constraint, referenceType, referenceId).
orders: Customer, Order (OrderStatus: Received, In Production, Ready for Delivery, Fulfilled, Cancelled; version), OrderLineItem (cascade-deleted with order), OrderStatusEvent.

Migrations: 0_init (baseline matching the original db-push schema), stock_movement_sign_checks, status_event_audit_log (creates the event tables and backfills existing rows; pre-log changes have an unknown actor). Fresh databases use `npm run db:deploy`; a database created earlier with db push must be baselined once (README → Getting Started). The development database metal_aluminum_db was baselined on 2026-12-30 and is at the latest migration; its data was rebuilt the same day (see Incident). seed.ts is development sample data; seed-owner.ts is the production bootstrap (first Owner only).

Backend Modules & API Endpoints

Configured in app.ts and server.ts (default port 4000). A global preHandler enforces a valid, active session on every route not marked `config.public`, keyed on the matched route (not request.url); a global error handler formats AppError and ZodError responses into { error: { code, message, fields? } }. Sessions expire after 8 hours (httpOnly, sameSite: 'lax', Secure in production) and the session ID is regenerated on login.

| Module | Endpoints | What It Does |
| --- | --- | --- |
| Health | `GET /health` | `SELECT 1` against the database; 200 `{ status, database: 'ok' }` or 503. Used by the load balancer. |
| Auth | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Bcrypt login (active users only), rate-limited to 10 attempts / 15 min per client IP + email; session regeneration on login. |
| Users | `GET/POST /api/users`, `PATCH /api/users/:id` | Owner-only listing, creation (8+ char passwords, bcrypt cost 12, duplicate email rejected), and update; owners cannot deactivate or re-role themselves. |
| Production | `GET/POST /api/production/jobs`, `GET/PATCH /api/production/jobs/:id`, `POST /api/production/jobs/:id/runs` | Lists jobs (`status`, `orderId`, `search`, `from`/`to`, paging), creates jobs, optimistic-locked updates that log status events. `POST .../runs` runs one transaction: locks the job row, rejects Completed/Cancelled, inserts the run + materials, records consumption (stock guard, itemId order to avoid deadlocks) and finished-good receipt, and moves Pending → In Progress with a version bump and status event. Job detail includes run and status history. |
| Inventory | `GET/POST /api/inventory/items`, `GET /api/inventory/items/:id`, `GET /api/inventory/items/:id/movements`, `POST /api/inventory/movements` | Item catalog with derived stock (one grouped query per page), `search`, low-stock filter applied before paging and sorted most critical first; manual movements with Zod + DB sign rules and the negative-stock guard. |
| Orders | `GET/POST /api/orders/customers`, `GET/POST /api/orders`, `GET/PATCH /api/orders/:id` | Customers, orders with line items (no stock deduction), `search` by customer, `from`/`to`, optimistic-locked status updates that log status events; detail includes status history. |
| Reporting | `GET /api/reports/summary`, `/production`, `/inventory`, `/orders` | Summary: dashboard counts across all records plus overdue / due-within-7-days orders. Trends: `date_trunc` aggregations with `from`, `to`, `groupBy`, and `filterBy` (finished good) / `itemId` / `customerId`. Completion time and on-time delivery come from the status event log; production includes On Hold frequency. |

Pagination helper (pagination.ts) defaults to limit=50 (max 200), offset=0.

Frontend Architecture & Features

Routing in AppRoutes.tsx wraps authenticated pages in RequireAuth.tsx and DashboardLayout.tsx (sticky header with manual refresh + user/logout, sidebar navigation, role indicator, and toast notifications). HTTP requests go through client.ts using credentials: 'include'.

| Route | Component | Capabilities |
| --- | --- | --- |
| `/login` | LoginPage.tsx | Email/password sign-in (no pre-filled credentials). |
| `/` | HomeSummaryView.tsx | KPI cards from `/api/reports/summary` (jobs by status, low-stock count, active orders with overdue/due-soon counts, fulfillment rate), overdue & due-soon orders panel, 10 most critical low-stock items with a "view all" link, active jobs. |
| `/production` | JobList.tsx + JobFormModal.tsx | Server-side debounced search, status and created-date filters, pagination, Owner-only job creation. |
| `/production/:jobId` | JobDetail.tsx + ProductionRunModal.tsx | Progress, Owner lifecycle buttons, production run logging (insufficient-stock errors shown inline), run history, status timeline. |
| `/inventory` | ItemList.tsx + modals | Type filter, low-stock filter (also via `?lowStock=1`), server-side search, pagination, Owner item and movement modals. |
| `/inventory/:itemId` | ItemDetail.tsx | Derived stock vs. threshold, low-stock banner, immutable movement audit trail. |
| `/orders` | OrderList.tsx + OrderFormModal.tsx | Status and created-date filters, server-side customer search, pagination, Owner order creation with inline customer creation. |
| `/orders/:orderId` | OrderDetail.tsx | Order metadata, Owner lifecycle buttons, line items, linked production jobs, status timeline. |
| `/reports` | ReportsPage.tsx | Production, inventory, and order trend charts; 30 / 90 / 365-day or custom range; day/week/month grouping; per-chart product / material / customer filters. |
| `/admin/users` | UserManagement.tsx | Owner-only account provisioning and activate/deactivate (not for your own account). |

Status — first-review issues (all resolved)

| Area | Issue | Resolution (commit) |
| --- | --- | --- |
| Functional | Unselected optional fields broke job creation; job search was a no-op; hardcoded 94.5% KPI; mixed Recharts charts and fixed 70–100 axis; low-stock `<` vs `<=` mismatch | 63ad5b9 |
| Data integrity | Stale caches after mutations; Pending → In Progress without version bump; negative stock allowed; low-stock filter after pagination; N+1 aggregates; 50-row caps on search and dashboard | 593eae9 |
| Security | Auth hook URL check — was an actual bypass (`/%61pi/...` served data unauthenticated); deactivated users kept sessions; demoted owners kept write access; owners could deactivate themselves; CORS reflected any origin; fallback session secret; pre-filled credentials; no session regeneration | c81f8fe |
| Groundwork | No migrations folder; no automated tests; README listed wrong report routes | 560033f |
| Cleanup | Committed build output (a stale build still had the auth bypass); Tailwind classes in Badge.tsx and missing badge styles; deprecated Prisma config; threshold-0 always alerting; uncapped dashboard low-stock list; 6-char passwords; ad-hoc scripts and cookies.txt in the repo root (moved to gitignored .scratch/) | 4c0eab9 |
| Requirements gaps | onTimeRate used updated_at (FR-6.3); no order/job status audit log (NFR-2.3); no linked jobs on order detail (FR-4.3); no due/overdue orders on dashboard (FR-5.1); report filters/grouping/custom range not in UI (FR-6.1, FR-6.4); no list date filters (FR-5.2); no On Hold frequency (FR-6.1) | e05afd6 |
| Deployment readiness | UI not servable in production; /health didn't check the DB; no graceful shutdown; no security headers or login rate limiting; client IPs lost behind the proxy; no production owner bootstrap; no deploy config, runbook, or production smoke test | b3520a2 |

Verification: 63 backend integration tests and 12 frontend tests run in CI along with a production smoke test (build → migrate fresh DB → seed:owner → NODE_ENV=production → health, UI/assets, headers, auth, proxied login). The status-log migration was rehearsed on a copy of the development database (which by then held only test fixtures — see Incident below).

Next Steps

1. Launch on Render (docs/operations.md §1): create the Blueprint from render.yaml after confirming plan names/prices, let the first deploy run migrations, then bootstrap the first Owner with `npm run seed:owner` from the Render Shell.
2. Decide and record the operational items the requirements assign to people, not code (docs/operations.md §5–6): the off-platform store and scheduler for daily backups with 90-day retention (Render's built-in retention is shorter), the named on-call person, and the external uptime monitor on /health.
3. Run the first restore drill before real data goes in, then quarterly.
4. Confirm the placeholder performance target NFR-1.1 (< 2 s dashboard load at 20–100 concurrent viewers) with users and measure it against the deployed system.

Incident — 2026-12-30, development data loss

Running `vitest run` from the project root (before its config was limited to src/) also executed backend/tests without backend/vitest.config.ts, so the test-database redirect didn't apply and the suite's TRUNCATE ran against metal_aluminum_db. No backup or WAL archive existed. The database was rebuilt from `npm run db:seed` (owner@metalworks.com / owner123456, viewer@metalworks.com / viewer123456, sample data) plus the 8 user-created items and 2 jobs at their last known values (movements noted "Restored after data loss on 2026-12-30"; restore script in .scratch/). Lost for good: movement history, the original orders and customers, and non-seed user accounts. Fixes: resetDatabase() now refuses any database whose name doesn't end in "_test" regardless of how tests are launched, and the seed records status history. Lesson for production: backups (docs/operations.md §5) before real data.

Known limitations (accepted, documented)

Login rate-limit counters are per instance (with N instances, up to N× the limit). Reporting `::date` comparisons and "today" for due orders use the database server's timezone. The week label in trend reports is a simple day-of-year week, not ISO-8601.
