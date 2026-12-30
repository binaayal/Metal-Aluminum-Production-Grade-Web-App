System Overview

Metal & Aluminum Works is a full-stack, role-based business operations dashboard for a single-facility metal & aluminum fabrication shop. It tracks Production Jobs, Inventory (raw materials & finished goods), Customer Orders, Historical Trends, and User Accounts.

Key design choices implemented in the current system:

Two roles (server-side RBAC): owner (full read/write + user management) and viewer (read-only across dashboard and detail views).
Manual data entry & manual refresh: No IoT/ERP ingestion and no WebSockets/live push. React Query disables window-focus/reconnect refetching (staleTime: 30_000–60_000 ms) and provides a header Refresh Data button that calls queryClient.invalidateQueries().
Append-only inventory: Stock levels are never directly stored or edited; current stock is always computed as SUM(stock_movements.quantity).
Decoupled order & job lifecycles: Creating an order does not hold or deduct inventory, and completing a job does not auto-update a linked order's status.
Optimistic concurrency control: Job and Order updates require a version field and return 409 Conflict on mismatch.

Tech Stack & Layout
| Layer | Technologies |
| --- | --- |
| Backend (`backend/`) | Fastify v5, Prisma v6 (`multiSchema`), PostgreSQL 16, Zod, bcrypt, `@fastify/session` + `connect-pg-simple`, `pino-pretty` |
| Frontend (`src/`) | React 18, Vite 5 (proxies `/api` → `http://127.0.0.1:4000`), React Router v6, TanStack React Query v5, React Hook Form + Zod, Recharts v2, Lucide icons, custom CSS (`index.css`) |

The backend follows a modular monolith layout under backend/src/modules/<module>/ (routes.ts, service.ts, repository.ts, types.ts, index.ts). Cross-module calls go through barrel exports (production/service.ts imports recordMovement from ../inventory/index.js).

Database Schema (schema.prisma)

Split across 4 PostgreSQL schemas:

public: User (Role: owner | viewer, active flag, passwordHash) and Session (used by connect-pg-simple).
production: Job (JobStatus: Pending, In Progress, On Hold, Completed, Cancelled; version, optional orderId and finishedGoodId), ProductionRun, and ProductionRunMaterial.
inventory: InventoryItem (ItemType: raw_material | finished_good, lowStockThreshold) and StockMovement (MovementType: receipt, consumption, adjustment, shipment; signed quantity, referenceType, referenceId).
orders: Customer, Order (OrderStatus: Received, In Production, Ready for Delivery, Fulfilled, Cancelled; version), and OrderLineItem (cascade-deleted with order).

Note: There is no backend/prisma/migrations/ folder in the repo yet—only schema.prisma and seed.ts (which seeds an owner, a viewer, 6 sample inventory items with initial stock, 3 customers, 2 orders, and 3 jobs).

Backend Modules & API Endpoints

Configured in app.ts and server.ts (default port 4000). A global preHandler enforces a valid session on all /api/* routes except login/logout; a global error handler formats AppError and ZodError responses into { error: { code, message, fields? } }. Sessions expire after 8 hours (httpOnly, sameSite: 'lax').

| Module | Endpoints | What It Does |
| --- | --- | --- |
| Health | `GET /health` | Returns `{ status: 'ok', timestamp }`. |
| Auth (routes.ts) | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Bcrypt login (active users only), session creation/destruction, and current-user lookup. |
| Users (routes.ts) | `GET/POST /api/users`, `PATCH /api/users/:id` | Owner-only account listing, creation (hashes password with bcrypt cost 12, rejects duplicate email), and update (`name`, `role`, `active`). |
| Production (routes.ts) | `GET/POST /api/production/jobs`, `GET/PATCH /api/production/jobs/:id`, `POST /api/production/jobs/:id/runs` | Lists/filters jobs (`status`, `orderId`, `from`/`to`, `limit`/`offset`), creates jobs, updates with optimistic locking. `POST .../runs` runs a single `prisma.$transaction`: inserts the run + materials, calls `InventoryService.recordMovement()` for negative material consumption and (if `quantityProduced > 0` and `finishedGoodId` is set) positive finished-good receipt, and auto-transitions `Pending` → `In Progress`. Blocks runs on `Completed`/`Cancelled` jobs. |
| Inventory (routes.ts) | `GET/POST /api/inventory/items`, `GET /api/inventory/items/:id`, `GET /api/inventory/items/:id/movements`, `POST /api/inventory/movements` | Manages item catalog, computes current stock via aggregate `SUM`, returns movement audit trails, and records manual movements with Zod sign rules (`receipt` > 0; `consumption`/`shipment` < 0; `adjustment` ≠ 0). |
| Orders (routes.ts) | `GET/POST /api/orders/customers`, `GET/POST /api/orders`, `GET/PATCH /api/orders/:id` | Customer lookup/creation (with `search`), order creation with line items (no stock deduction), and optimistic-locked status updates. |
| Reporting (routes.ts) | `GET /api/reports/production`, `/api/reports/inventory`, `/api/reports/orders` | Read-only raw SQL `date_trunc` aggregations supporting `from`, `to`, `groupBy` (`day`/`week`/`month`), plus `filterBy` (`finishedGoodId`), `itemId`, or `customerId`. Defaults to last 30 days. |

Pagination helper (pagination.ts) defaults to limit=50 (max 200), offset=0.

Frontend Architecture & Features

Routing in AppRoutes.tsx wraps authenticated pages in RequireAuth.tsx and DashboardLayout.tsx (sticky header with manual refresh + user/logout, sidebar navigation, role indicator, and toast notifications). HTTP requests go through client.ts using credentials: 'include'.

| Route | Component | Capabilities |
| --- | --- | --- |
| `/login` | LoginPage.tsx | Email/password sign-in form using session cookies. |
| `/` | HomeSummaryView.tsx | KPI cards (in-progress jobs, low-stock count, active orders, fulfillment rate), low-stock alerts table, and top 4 active jobs. |
| `/production` | JobList.tsx + JobFormModal.tsx | Job table with progress bars, status filter, search input, and Owner-only job creation modal. |
| `/production/:jobId` | JobDetail.tsx + ProductionRunModal.tsx | Job details, progress bar, Owner lifecycle status buttons (`Start`, `On Hold`, `Complete`, `Resume`, `Cancel`), production run logging modal (output + dynamic raw-material rows), and run history. |
| `/inventory` | ItemList.tsx + modals | Catalog table with type filter, low-stock checkbox, client-side search, plus Owner modals to add items (InventoryFormModal.tsx) and record manual movements (MovementFormModal.tsx). |
| `/inventory/:itemId` | ItemDetail.tsx | Derived stock vs. threshold display, low-stock banner, and immutable movement audit trail. |
| `/orders` | OrderList.tsx + OrderFormModal.tsx | Order table with status filter, client-side customer search, and Owner modal with inline quick customer creation and dynamic finished-good line items. |
| `/orders/:orderId` | OrderDetail.tsx | Order metadata, Owner lifecycle status buttons (`In Production`, `Ready for Delivery`, `Fulfilled`, `Cancel`), and line-item specifications. |
| `/reports` | ReportsPage.tsx | Recharts visualizations for production, inventory, and order trends with 30 / 90 / 365-day selector. |
| `/admin/users` | UserManagement.tsx | Owner-only table to provision new accounts and activate/deactivate users. |

Notable Gaps, Bugs & Issues Found

Functional Bugs

Unselected optional fields break Job creation: In JobFormModal.tsx, leaving finishedGoodId or orderId unselected submits "". Frontend Zod allows it, but backend CreateJobBody (routes.ts) requires .uuid().nullable().optional(), causing a 400 VALIDATION_ERROR.
Job search box is a no-op: JobList.tsx passes search to productionApi.getJobs, but production.ts neither sends it to the backend nor filters client-side.
Hardcoded KPI on Dashboard: HomeSummaryView.tsx displays a static 94.5% fulfillment rate (+2.1% from last month).
Recharts mixed-chart mismatch: ReportsPage.tsx renders a <Line> inside <BarChart>, and lines 159–167 render a <Bar> inside <LineChart> instead of using <ComposedChart>. The order chart also hardcodes domain={[70, 100]} on the right Y-axis while backend onTimeRate ranges 0–100.
Low-stock threshold boundary mismatch: Backend (repository.ts) treats low stock as currentStock < lowStockThreshold, while the frontend (ItemList.tsx, ItemDetail.tsx) uses <=.
Stale caches after mutations: Several views call local refetch() instead of invalidating related React Query keys (e.g., logging a production run on JobDetail won't refresh cached ['inventory'] or ['jobs'] data until stale time passes or manual refresh is clicked).
Auth hook URL check & deactivation handling: app.ts checks request.url with strict equality (query strings on /api/auth/login or /health would fail the skip check). Deactivating a user does not revoke their existing session in Postgres (only /api/auth/me re-checks active), and Owners can deactivate themselves.
Optimistic lock gap in logProductionRun: production/service.ts transitions Pending → In Progress without incrementing version.

Data Integrity, Security & Performance

Pagination + N+1 queries: findAllItems in inventory/repository.ts filters belowThreshold after take/skip pagination (skewing results and total), and both inventory and production list queries run an N+1 aggregate query per row. The frontend also has no pagination UI.
No negative-stock guard: recordMovement (inventory/service.ts) checks item existence outside the passed tx and allows stock to go negative.
Hardcoded defaults / dev artifacts: LoginPage.tsx pre-fills owner@metalworks.com / owner123456; app.ts sets CORS origin: true in production and has an insecure SESSION_SECRET fallback string; root and backend/ contain ad-hoc scripts (test.js–test5.js, cookies.txt, backend/check_user.js, backend/delete_jobs.ts).
Reporting onTimeRate heuristic: reporting/service.ts uses o.updated_at <= o.requested_delivery_date (no dedicated fulfilledAt / completedAt timestamp on Order or Job).

Minor Inconsistencies / Unused Elements

Badge.tsx uses Tailwind utility classes (inline-block w-1.5 h-1.5 ...), though Tailwind is not installed.
README.md lists /api/reporting/*-trends, whereas actual routes are /api/reports/{production,inventory,orders}, and mentions seeding only the Owner account (though seed.ts seeds a Viewer and sample records too).
Frontend doesn't expose the backend reporting groupBy, filterBy, itemId, or customerId filters, and OrderDetail.tsx shows no linked jobs list even though findOrderById fetches jobs.
No automated test suite (test scripts, unit/integration tests) is configured in either package.json.


