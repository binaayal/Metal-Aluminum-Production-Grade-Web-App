# Metal & Aluminum Works — Business Dashboard

A production-grade, full-stack business dashboard for a single-facility metal & aluminum fabrication shop. Manages **Production Jobs**, **Inventory** (raw materials & finished goods), and **Customer Orders** through a role-based interface with historical trend reporting.

---

## Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
- [Available Scripts](#available-scripts)
- [Environment Variables](#environment-variables)
- [Database](#database)
- [Module Boundaries](#module-boundaries)
- [Roles & Permissions](#roles--permissions)
- [API Overview](#api-overview)
- [Finance (Phase 1)](#finance-phase-1)
- [Expenses and accounts (Phase 2)](#expenses-and-accounts-phase-2)
- [Procure to pay (Phase 2)](#procure-to-pay-phase-2)
- [Bill of materials and costing (Phase 2)](#bill-of-materials-and-costing-phase-2)
- [Order to production (Phase 2)](#order-to-production-phase-2)
- [Order to cash (Phase 2)](#order-to-cash-phase-2)
- [Testing](#testing)
- [Deployment](#deployment)
- [Handover: what only the owner can do](#handover-what-only-the-owner-can-do)
- [Design Documents](#design-documents)
- [License](#license)

---

## Overview

This application is a **CRUD dashboard with RBAC** — not a real-time system. It serves 20–100 users in four roles (see [Roles & Permissions](#roles--permissions)): **Owner**, **Finance**, **Staff** and **Viewer**.

It covers operations (production jobs, inventory, customer orders, trends) and, since Phase 1, **finance** in Ethiopian birr: cash/bank/mobile-money accounts, money in and out, approvals, budgets, supplier bills, what is owed, and weekly/monthly reports.

Key design decisions:

- **Manual data entry only** — no IoT/sensor/ERP ingestion.
- **No live push** — viewers see updates on manual page refresh (standard HTTP request/response).
- **Modular monolith** — Production, Inventory, Orders, Finance, Purchasing and Reporting (plus Auth and Users), deployed as one application; modules call each other only through their `index.ts` barrels.
- **Append-only inventory** — stock levels are derived from the sum of `StockMovement` records, never directly edited.
- **Money you can trust** — amounts are integer santim (`BIGINT`), posted records are immutable (enforced by database triggers) and corrected only by linked reversals, every submission is retry-safe, and balances are computed, never stored.

---

## Tech Stack

| Layer              | Technology                                                              |
| ------------------ | ----------------------------------------------------------------------- |
| **Language**        | TypeScript (end-to-end)                                                |
| **Backend**         | [Fastify](https://fastify.dev/) v5                                     |
| **ORM**             | [Prisma](https://www.prisma.io/) v6 with PostgreSQL multi-schema       |
| **Database**        | PostgreSQL 16                                                          |
| **Session Storage** | Postgres-backed sessions (`connect-pg-simple`)                         |
| **Frontend**        | [React](https://react.dev/) 18 + [Vite](https://vitejs.dev/) 5        |
| **Routing**         | React Router v6                                                        |
| **State/Data**      | TanStack React Query v5                                                |
| **Forms**           | React Hook Form + Zod validation                                       |
| **Charts**          | [Recharts](https://recharts.org/) v2                                   |
| **Icons**           | [Lucide React](https://lucide.dev/)                                    |
| **Deployment**      | Render (managed PaaS) — see [Deployment](#deployment)                  |

---

## Architecture

The application follows a **layered modular monolith** pattern. Each backend module mirrors the same internal structure:

```
modules/<module>/
  ├── routes.ts        ← HTTP layer (Fastify route handlers, schema validation)
  ├── service.ts       ← Business logic; the ONLY file other modules may import
  ├── repository.ts    ← Prisma queries, scoped to this module's tables
  ├── types.ts         ← Domain types/interfaces, exported for cross-module use
  └── index.ts         ← Barrel export (service functions + types only)
```

**Cross-module rule:** No module may directly import another module's `repository.ts` or Prisma models. All inter-module communication goes through the public `service.ts` interface re-exported via `index.ts`.

### Request Flow Example

```
POST /api/production/jobs/:id/runs (Owner logs a production run)

  routes.ts (production)
    → validates request body (Zod)
    → calls ProductionService.logProductionRun(...)

  service.ts (production)
    → opens Prisma $transaction
    → locks the job row; rejects Completed/Cancelled jobs
    → INSERT production_run + production_run_materials
    → for each material (in itemId order): InventoryService.recordMovement(...)
        → locks the item row; rejects the run if stock would go below zero
    → if quantityProduced > 0: InventoryService.recordMovement(..., 'receipt')
    → if Pending: UPDATE jobs SET status = 'In Progress', version = version + 1
    → commit, or roll back everything on any error
```

---

## Project Structure

```
.
├── backend/                        # Fastify API server
│   ├── prisma/
│   │   ├── schema.prisma           # Database schema (6 Postgres schemas)
│   │   ├── migrations/             # Versioned SQL migrations (0_init = baseline)
│   │   └── seed.ts                 # Owner + Viewer accounts and sample data
│   ├── tests/                      # Vitest integration tests (run against a _test DB)
│   ├── src/
│   │   ├── app.ts                  # Fastify app setup (plugins, routes)
│   │   ├── server.ts               # Server entry point
│   │   ├── lib/                    # Shared: money, dates, pricing, CSV, permissions, errors
│   │   └── modules/                # each: routes, service, repository, types, index (barrel)
│   │       ├── auth/               # Authentication (login/logout/session)
│   │       ├── production/         # Jobs, runs, recipes (BOM), material costing
│   │       ├── inventory/          # Items, stock movements, reservations, standard cost
│   │       ├── orders/             # Customers, quotes, orders, deliveries, stock check
│   │       ├── finance/            # Accounts, money in/out, approvals, claims, bills, budgets, reports
│   │       ├── purchasing/         # Purchase orders, goods received, bill from order
│   │       ├── reporting/          # Trends, dashboard summary, margin per order (read-only)
│   │       └── users/              # User management (Owner-only)
│   ├── docker-compose.yml          # Local PostgreSQL container
│   ├── .env.example                # Environment variable template
│   ├── vitest.config.ts            # Backend test configuration
│   └── package.json
│
├── .github/workflows/ci.yml        # CI: typecheck, tests, and a production smoke test on every push/PR
├── render.yaml                     # Render Blueprint (web service ×2 + managed Postgres)
├── docs/operations.md              # Runbook: deploy, owner bootstrap, backups, monitoring
├── scripts/smoke-test.sh           # End-to-end check of a production build
├── scripts/backup-db.sh            # Daily backup (incl. receipt photos), checksum, 90-day retention
├── scripts/restore-check.sh        # Restores a backup into a scratch DB and verifies it
│
├── src/                            # React frontend (Vite)
│   ├── main.tsx                    # App entry point
│   ├── index.css                   # Global styles
│   ├── api/                        # API client functions
│   ├── components/                 # Shared UI components
│   ├── context/                    # React context providers
│   ├── features/                   # Feature modules
│   │   ├── admin/                  # User management UI
│   │   ├── auth/                   # Login/session UI
│   │   ├── dashboard/              # Home summary dashboard
│   │   ├── inventory/              # Items, stock, reservations
│   │   ├── orders/                 # Orders, payments, stock & production, delivery
│   │   ├── quotes/                 # Quotes and the printable quotation
│   │   ├── production/             # Jobs, runs, planned against actual
│   │   ├── recipes/                # Bills of materials
│   │   ├── purchasing/             # Purchase orders, receiving, bills
│   │   ├── finance/                # Money in/out, approvals, bills, budgets, statements, reports
│   │   ├── costing/                # Cost and margin panels (owner, finance)
│   │   └── reports/                # Trend charts & reporting UI
│   ├── layouts/                    # Page layout wrappers
│   ├── routes/                     # Route definitions
│   ├── schemas/                    # Zod validation schemas
│   └── types/                      # Shared TypeScript types
│
├── architecture-design-v1.0.md     # Architecture & tech stack decisions
├── requirements-spec-v1.0.md       # Full requirements specification
├── module-interfaces.md            # Cross-module interface contracts
├── dashboard_erd.html              # Entity-Relationship Diagram
├── vite.config.ts                  # Vite configuration (proxy → :4000)
├── tsconfig.json                   # Frontend TypeScript config
└── package.json                    # Frontend dependencies & scripts
```

---

## Prerequisites

- **Node.js** ≥ 20.12 (22 recommended; CI uses 22)
- **npm** ≥ 9
- **Docker** & **Docker Compose** (for local PostgreSQL)

---

## Getting Started

### 1. Clone the repository

```bash
git clone <repository-url>
cd Metal-Aluminum-Production-Grade-Web-App
```

### 2. Start the database

```bash
cd backend
docker compose up -d
```

This starts a PostgreSQL 16 instance on `localhost:5432`.

### 3. Set up the backend

```bash
# Still in backend/
cp .env.example .env            # Then set SESSION_SECRET (see below)
npm install
npm run db:deploy               # Apply all migrations to a fresh database
npm run db:seed                 # Create Owner + Viewer accounts and sample data
npm run dev                     # Start backend on http://localhost:4000
```

Generate a session secret with `openssl rand -hex 32`. The server refuses to start without one of at least 32 characters.

> **Already have a database created with `db:push`?** It has the tables but no migration history, so `prisma migrate dev` would see drift and offer to **reset it (deleting all data)**. Baseline it once instead:
>
> ```bash
> npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script  # should print "This is an empty migration."
> npx prisma migrate resolve --applied 0_init   # record the baseline as already applied
> npm run db:deploy                              # apply the migrations that come after it
> ```

### 4. Set up the frontend

```bash
# From the project root
npm install
npm run dev                     # Start frontend on http://localhost:3000
```

The Vite dev server proxies all `/api` requests to `http://localhost:4000`.

### 5. Log in

The seed script creates two accounts (the Owner's can be set in `.env`):

| Role   | Email                   | Password       |
| ------ | ----------------------- | -------------- |
| Owner  | `owner@metalworks.com`  | `owner123456`  |
| Viewer | `viewer@metalworks.com` | `viewer123456` |

It also adds sample inventory items with stock, customers, orders, and production jobs. Change these passwords before using the app with real data.

---

## Available Scripts

### Frontend (project root)

| Script          | Description                          |
| --------------- | ------------------------------------ |
| `npm run dev`   | Start Vite dev server on port 3000   |
| `npm run build` | Type-check & build for production    |
| `npm run preview` | Preview production build locally   |
| `npm test`      | Run frontend unit tests (Vitest)     |

### Backend (`backend/`)

| Script              | Description                              |
| ------------------- | ---------------------------------------- |
| `npm run dev`       | Start Fastify with hot-reload (tsx watch) |
| `npm run build`     | Compile TypeScript to `dist/`            |
| `npm start`         | Run compiled production server           |
| `npm run db:migrate`| Create a new migration from schema changes (dev only) |
| `npm run db:deploy` | Apply pending migrations (use for fresh DBs and production) |
| `npm run db:push`   | Push schema without a migration file (prototyping only) |
| `npm run db:seed`   | Seed Owner/Viewer accounts and sample data (**development only**) |
| `npm run seed:owner`| Create the first Owner only, from `SEED_OWNER_*` env (production bootstrap) |
| `npm run db:studio` | Open Prisma Studio (GUI database browser) |
| `npm test`          | Run integration tests against the test database |
| `npm run typecheck` | Type-check `src/` and `tests/`           |

---

## Environment Variables

All backend environment variables are defined in `backend/.env`. See `backend/.env.example` for the template:

| Variable               | Description                                  | Default                                                    |
| ---------------------- | -------------------------------------------- | ---------------------------------------------------------- |
| `DATABASE_URL`         | PostgreSQL connection string                 | `postgresql://postgres:postgres@localhost:5432/metal_aluminum_db?schema=public` |
| `SESSION_SECRET`       | Secret for signing session cookies — **required**, ≥ 32 chars; the `.env.example` placeholder is rejected when `NODE_ENV=production` | — |
| `CORS_ORIGINS`         | Comma-separated origins allowed to call the API with cookies | Dev: `http://localhost:3000`; production: none (same-origin only) |
| `SEED_OWNER_EMAIL`     | Email for the initial Owner account          | `owner@metalworks.com`                                     |
| `SEED_OWNER_PASSWORD`  | Password for the initial Owner account       | `owner123456`                                              |
| `PORT`                 | Backend server port                          | `4000`                                                     |
| `NODE_ENV`             | Environment mode                             | `development`                                              |
| `TRUST_PROXY`          | Trust `X-Forwarded-*` from a load balancer (`true` or a hop count); set `true` on Render | `false` |
| `LOG_LEVEL`            | Pino log level                               | `info` (`warn` under tests)                                |
| `STATIC_DIR`           | Directory of the built UI to serve           | `../dist` when `NODE_ENV=production`, otherwise not served |
| `TEST_DATABASE_URL`    | Database for `npm test` — **wiped on every run**, name must end in `_test` | `DATABASE_URL` with `_test` appended to the database name |

> **⚠️ Security:** Never commit `.env` files. Change `SESSION_SECRET` and seed credentials before deploying.

---

## Database

The application uses **PostgreSQL with six schemas**, one per module, to keep module boundaries visible at the database level:

| Schema       | Contents                                            |
| ------------ | --------------------------------------------------- |
| `public`     | `users`, `session` tables, `Role` enum              |
| `production` | `jobs`, `production_runs`, `production_run_materials` (with cost snapshot), `recipes`, `recipe_lines`, `job_status_events`, `JobStatus` enum |
| `inventory`  | `inventory_items` (with standard cost), `stock_movements`, `stock_reservations`, `ItemType`/`MovementType`/`ReservationStatus` enums |
| `finance`    | `accounts`, `entries`, `receipts`, `entry_receipts`, `expense_categories`, `expense_subcategories`, `budgets`, `suppliers`, `supplier_bills`, `recurring_bills` |
| `orders`     | `customers`, `orders`, `order_line_items`, `order_status_events`, `quotes`, `quote_line_items`, `deliveries`, `OrderStatus` enum |
| `purchasing` | `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `goods_receipt_lines`, `PurchaseOrderStatus` enum |

Key design choices:

- **Optimistic concurrency control** via `version` columns on jobs, orders, quotes and purchase orders.
- **Write-once records enforced by triggers** — posted money entries, voided bills, receipts, goods received notes, recipe versions and closed reservations can't be changed or deleted.
- **Append-only inventory** — `stock_movements` is an immutable audit trail; current stock = `SUM(movements)`, and it can never go below zero (checked under a row lock).
- **Status audit trail (NFR-2.3)** — every job and order status change is appended to `production.job_status_events` / `orders.order_status_events` (from, to, actor, time) in the same transaction as the change, and shown as a timeline on the detail pages. Reports use these timestamps: on-time delivery compares the actual Fulfilled time to the requested date, and completion time uses the actual Completed time. Rows that existed before the log were backfilled with their creation event and, if they had moved on, their current status with an unknown actor.
- **Sign rules enforced by the database** — a `CHECK` constraint requires receipts > 0, consumption/shipments < 0, adjustments ≠ 0.
- **Versioned migrations** — schema changes go through `prisma/migrations/`; `0_init` is the baseline matching the original `db push` schema.
- **Soft-referenced cross-module FKs** — e.g., `jobs.order_id → orders.id` for display, not for automatic status propagation.

---

## Module Boundaries

Modules interact **only through each other's `index.ts` barrel**; repositories never query another module's tables.

| Caller | Calls | For |
| --- | --- | --- |
| Production | Inventory | stock movements for runs, reservations, standard cost |
| Production | Purchasing | average purchase price (costing) |
| Production | Orders | the order a job makes goods for (output is held for it) |
| Orders | Inventory | stock check, reservations, shipping on delivery |
| Orders | Production *(lazy)* | jobs for an order, creating a job for a shortfall |
| Orders | Finance *(lazy)* | deposit paid before production |
| Finance | Orders | validating an order on income, order totals for balances |
| Finance | Purchasing *(lazy)* | purchase orders committed against budgets |
| Purchasing | Finance, Inventory | suppliers, categories, bills; receiving into stock |
| Reporting | Inventory, Orders, Production | dashboard, trends, margin per order |

*Lazy* means the barrel is imported inside the function (`await import(...)`), because the other module imports this one. Cross-module work that must be atomic passes the transaction client along (e.g. receiving goods writes the stock movement in Purchasing's transaction).

[`module-interfaces.md`](module-interfaces.md) documents the original three-module contracts (v1.0); this table reflects the current code.

---

## Roles & Permissions

| Action | Owner | Finance | Staff | Viewer |
| --- | :---: | :---: | :---: | :---: |
| Manage users | ✅ | ❌ | ❌ | ❌ |
| Manage orders, jobs, customers, catalog | ✅ | ❌ | ❌ | ❌ |
| Log production runs and stock movements | ✅ | ❌ | ✅ | ❌ |
| Read operations screens | ✅ | ✅ | ✅ | ✅ |
| See finance data and reports | ✅ | ✅ | own submissions only | ❌ |
| Add income, payments, transfers, bills | ✅ | ✅ | ❌ | ❌ |
| Add expenses | ✅ | ✅ | ✅ (pending approval) | ❌ |
| Approve, reject or reverse | ✅ | ✅ (never their own entry) | ❌ | ❌ |
| Categories and budgets | ✅ | ❌ | ❌ | ❌ |
| Approve over-budget spending | ✅ (written reason) | ❌ | ❌ | ❌ |

- One permission matrix (`backend/src/lib/permissions.ts`) is enforced **server-side** on every route; the UI mirrors it (`src/api/permissions.ts`) only to decide what to show.
- Every route requires a session unless explicitly marked public (login, logout, `/health`, the built UI).
- The account is re-checked on every request, so deactivation and role changes take effect immediately; deactivating a user also deletes their sessions.
- The first Owner is created with `npm run seed:owner`, not a public registration form. Owners cannot deactivate or change the role of their own account.

---

## Finance (Phase 1)

| Area | What it does |
| --- | --- |
| **Accounts** | Cash, bank and mobile money with an opening balance and date; balances are computed. Transfers move money between accounts and are neither income nor expense. |
| **Money in / out** | Income (customer, order, payment method, receiving account) and expenses (one category + subcategory, supplier, paid by, paying account), each with receipt photos. Staff expenses wait for approval and affect nothing until approved. |
| **Corrections** | Posted entries are never edited or deleted (database triggers). A reversal copies the entry with the amount negated on the **original business date**, so that period is corrected and marked *revised*. |
| **Expense control** | Owner-managed categories (deactivated, never deleted), monthly budgets with spent / committed / remaining and an 80% warning. Over-budget spending needs the owner and a written reason. |
| **Bills and owed** | Supplier bills (paying one creates exactly one expense, so purchases are counted once), recurring bills listed when due and entered by a person, customer balances (order total incl. VAT − payments) and supplier balances. |
| **Saturday settlement** | For the partners (owners mark them in User Management): each Sunday–Saturday week, what each partner collected and spent in the accounts they hold, the net profit split equally, and who sends whom how much so everyone ends even. Accounts without a holder are shared; their result stays in them. Transfers (including the settlement payment itself) don't count. **Close the week** from its Saturday, once no expense dated in it waits for approval: its figures are saved and the database refuses any money dated in it (added, changed or reversed) until an owner reopens it with a recorded reason. Settled weeks are listed as an archive. |
| **Order source** | Each order can record where it came from: TikTok, Telegram, Facebook, Instagram, a phone call, a walk-in, a referral or other. Set on the new-order form; the owner can change it on the order page. |
| **Payroll and advances** | Workshop workers (no login) with a weekly or monthly rate. An advance is a salary expense from the account it was paid from; the next pay deducts outstanding advances (all by default, or less), so only the net leaves an account and advance + net always equals the pay. Everything is an ordinary "Salaries and wages" expense, so it counts in balances, budgets (over budget: the owner approves with a reason) and the Saturday settlement, and a settled week locks it. Payroll history is never edited: reversing or rejecting the expense stops a record counting; a pay covered entirely by advances (no money moved) can be cancelled. |
| **Reports** | Weekly report (Sunday–Saturday, Africa/Addis_Ababa) and monthly profit on a **cash basis**, on screen and as CSV. |
| **Receipts** | Photos (JPEG/PNG/WebP) are shrunk in the browser to a JPEG of at most 1600 px (about 10× smaller, so photos of any size can be added); PDFs up to 5 MB. Identified by content, stored in Postgres (shared by all instances, included in backups), served only to authorized users. |

## Expenses and accounts (Phase 2)

| Area | What it does |
| --- | --- |
| **Record → approve → pay** | An expense paid with someone's own money is a *claim*: no account until it's paid back. Once approved it waits as *approved, to pay back* (counted as committed in the budget, moving no balance). Paying it back, one claim or all of one person's at once, posts it on the payment date (cash basis) and keeps the spend date. Finance can't approve or pay back their own. |
| **Approval queue** | To approve (oldest first, days waiting, budget impact, filters by person, category and over budget), To pay back (grouped by person) and Rejected (with reasons). Staff filter My Expenses by status. The weekly report lists claims awaiting payment. |
| **Account statements** | Per account and period: opening balance, every posted movement with a running balance, and closing balance, checked against the independently computed balance. On screen, CSV and print. |

## Procure to pay (Phase 2)

Supplier → purchase order → goods received → bill → payment.

| Step | What happens |
| --- | --- |
| **Purchase order** | PO-0001…: supplier, category (what its bills and budget count against), expected date, VAT (15% default), lines with 4-decimal quantities and prices excluding VAT. Draft (editable) → sent. Cancel while nothing has arrived; close short once something has. Sent orders not yet billed count as *committed* in the budget. Print view for the supplier. |
| **Goods received** | One note (GRN-0001…) per delivery, recorded by owner or staff. Each line adds stock in the same transaction, keeping its unit price. Partial deliveries; more than is outstanding is refused, even under concurrent submissions. |
| **Bill and pay** | *Bill from order* creates an ordinary supplier bill linked to the order: amount defaults to received but not yet billed; all bills can't exceed the order's value. Payment is the usual bill payment, partial or full. Each order shows ordered, received, billed, paid and still to pay, and warns when billed exceeds received. |

## Bill of materials and costing (Phase 2)

Product recipe → job → actual use, with cost and margin.

| Area | What it does |
| --- | --- |
| **Recipes** | Materials for one unit of a finished product, each with a scrap allowance. Saving makes a new version; versions never change. A job records the version current when it was created and is always compared against it. Owner edits; everyone reads. |
| **Planned against actual** | Runs record good and rejected units (only good units go into stock). The run form fills materials from the recipe. Each job shows the plan for its target and for the good units made, actual use, the difference (flagged beyond 10%), and the scrap rate. |
| **Cost and margin** | Material cost = weighted-average purchase price excl. VAT from goods received, else the item's standard cost, recorded on each run line when logged (later prices never rewrite it); otherwise *not costed*. Jobs show material cost and cost per good unit; orders show revenue excl. VAT minus material cost of their jobs; *Margin per order* report with CSV. Material cost only. Owner and finance only. |

## Order to production (Phase 2)

Order → stock check → reservation → job → ready → delivery.

| Step | What happens |
| --- | --- |
| **Reservations** | Stock is held for an order line (finished goods) or a job (materials). *Available = on hand − reserved.* Reserving takes the item's row lock and only uses available stock, so two orders can't hold the same stock. Stock-outs can't take stock held for someone else. The owner can release a reservation with a reason. |
| **Stock check and jobs** | *Check stock* shows, per line, what's held, what free stock could be held, and the shortfall. *Reserve available stock* holds it (an explicit step: creating an order still reserves nothing, per FR-4.4). *Make N* creates a job for the shortfall, following the product's recipe, and holds its materials where stock allows (shortages are listed). Runs use the job's materials; good units on an order's job are held for that order. |
| **Ready and delivery** | An order is *ready* when every line is held. Recording the delivery ships the goods (shipment movements); it is refused if the goods aren't in stock. Cancelling an order releases what it holds; completing or cancelling a job releases its unused materials; undoing a delivery puts the shipped stock back and holds it again. |

## Order to cash (Phase 2)

Quote → order → deposit → production → delivery → balance paid.

| Step | What happens |
| --- | --- |
| **Quote** | Numbered (Q-0001), priced lines excluding VAT, VAT shown separately (15% by default, adjustable, 0 for exempt), a deposit percentage (50% by default) and a valid-until date (14 days by default). Drafts can be edited; sent quotes are fixed. Print / Save as PDF shows only the quotation. Open quotes past their date show as *expired* and can't be accepted. |
| **Order** | Accepting a quote creates the order with the same lines, prices, VAT and deposit in one transaction; a quote can become only one order. Orders can also be created directly, and priced later. Amounts are integer santim; VAT and deposits round half up to the santim. |
| **Deposit** | The order can't go into production until the deposit is received (net of reversals). 0% waives it. Payments against an order are labelled deposit, then balance. |
| **Delivery** | *Record delivery* stores the date, who delivered it and who received it, ships the goods out of stock (refused if they aren't there), and fulfils the order in the same step; there is no separate "mark fulfilled". Delivery is allowed before full payment; the balance stays on Money Owed. |

---

## Languages (English / Amharic)

- Everyone chooses English or አማርኛ from the switcher in the header, or on the sign-in page. The choice is saved on their account (`users.locale`, `PUT /api/auth/locale`), so it follows them to any device.
- Screen text lives in `src/i18n/en/*.ts`, with the Amharic version of each file in `src/i18n/am/`. Screens call `t('key')`, or `tc('key', count)` when the text depends on a number.
- Adding a key to an English file without its Amharic text fails the type check.
- `src/i18n/untranslated.test.ts` fails if English is written straight into a screen: visible text, labels, placeholders, toasts or errors. `src/i18n/dictionary.test.ts` checks that every Amharic text exists and keeps the same `{placeholders}`.
- Text the server writes also follows the language: error and validation messages, account statement lines, and CSV reports (headings, titles, statuses). It lives in `backend/src/i18n/en.ts` and `am.ts`. Server code calls `t('key')`, and validation schemas give keys (`'v.sayWhy'`) as their messages.
- The server picks the language per request: the `X-Locale` header the app sends, then the signed-in user's saved language (CSV download links send no header), then the browser's `Accept-Language`, then English.
- CSV files start with a byte order mark, so Excel opens Amharic correctly. Dates and amounts in them stay `YYYY-MM-DD` and `1234.56`.
- Text the server stores when it creates a record (a job made from an order, a stock movement note, a bill payment description) is written in the language of the person who created it, like text that is typed in. Reasons the system gives for closing a stock reservation ("Delivered", "Job completed") are stored in English and translated on screen, like statuses.
- `backend/tests/server-dictionary.test.ts` checks that every Amharic text exists and keeps the same `{placeholders}`. It also fails if English is written straight into an error, a validation schema or a CSV heading.
- **Calendar.** In Amharic, dates are shown in the Ethiopian calendar (ታኅሣሥ 23፣ 2019); in English they stay Gregorian (2027-01-01).
  - Dates are always sent and stored as Gregorian `YYYY-MM-DD`. Only what people see and type changes. The conversion is `src/i18n/calendar.ts`; the backend has an identical copy that a test keeps in sync.
  - Screens show dates through `formatDate()`, `formatDateTime()` and `formatMonth()` (`src/i18n/format.ts`). `src/i18n/rawDates.test.ts` fails if a screen shows a date without them.
  - Date fields use `<DateInput>`. In Amharic it offers day, month (መስከረም … ጳጉሜ) and year in the Ethiopian calendar, with the Gregorian date beside it. A button switches to the Gregorian date picker, for copying from bank statements and the like; the choice is remembered on that device.
  - Printed quotes and purchase orders show both calendars in Amharic: "ታኅሣሥ 23፣ 2019 ዓ.ም (2027-01-01)".
  - Accounting periods stay Gregorian: monthly reports, budgets, recurring bills and the Sunday–Saturday week. In Amharic a period shows its Gregorian month name, marked እ.ኤ.አ (ጃንዩዌሪ 2027 እ.ኤ.አ). An account statement's "this month", "last month" and "this year" buttons follow the Ethiopian calendar in Amharic.
  - Times use the international 24-hour clock in both languages.
  - CSV files keep Gregorian `YYYY-MM-DD`, so spreadsheets can sort and calculate with them. Server messages that mention a date use the Ethiopian calendar in Amharic.
- The Amharic text has not yet been reviewed by a native speaker. Corrections only need edits to `src/i18n/am/` and `backend/src/i18n/am.ts`.
- Names entered by people (customers, items, expense categories) are shown as typed.

## API Overview

All API routes are prefixed with `/api`. The backend runs on port `4000` by default; the Vite dev server proxies `/api` requests automatically. "Session" means any logged-in user (Owner or Viewer).

| Method | Endpoint                              | Module     | Auth    |
| ------ | ------------------------------------- | ---------- | ------- |
| GET    | `/health`                             | —          | Public  |
| POST   | `/api/auth/login`                     | Auth       | Public  |
| POST   | `/api/auth/logout`                    | Auth       | Public  |
| GET    | `/api/auth/me`                        | Auth       | Session |
| GET    | `/api/production/jobs`                | Production | Session |
| POST   | `/api/production/jobs`                | Production | Owner   |
| GET    | `/api/production/jobs/:id`            | Production | Session |
| PATCH  | `/api/production/jobs/:id`            | Production | Owner   |
| POST   | `/api/production/jobs/:id/runs`       | Production | Owner   |
| GET    | `/api/inventory/items`                | Inventory  | Session |
| POST   | `/api/inventory/items`                | Inventory  | Owner   |
| GET    | `/api/inventory/items/:id`            | Inventory  | Session |
| GET    | `/api/inventory/items/:id/movements`  | Inventory  | Session |
| POST   | `/api/inventory/movements`            | Inventory  | Owner   |
| GET    | `/api/orders/customers`               | Orders     | Session |
| POST   | `/api/orders/customers`               | Orders     | Owner   |
| GET    | `/api/orders`                         | Orders     | Session |
| POST   | `/api/orders`                         | Orders     | Owner   |
| GET    | `/api/orders/:id`                     | Orders     | Session |
| PATCH  | `/api/orders/:id`                     | Orders     | Owner (not to Fulfilled; In Production needs the deposit) |
| PATCH  | `/api/orders/:id/pricing`             | Orders     | Owner   |
| POST   | `/api/orders/:id/delivery`            | Orders     | Owner   |
| GET    | `/api/orders/quotes[/:id]`            | Orders     | Session |
| POST/PATCH | `/api/orders/quotes[/:id]`, `POST /api/orders/quotes/:id/send`, `/reject`, `/accept` | Orders | Owner |
| GET    | `/api/purchasing/orders[/:id]`        | Purchasing | Session |
| POST/PATCH | `/api/purchasing/orders[/:id]`, `POST …/:id/send`, `/cancel`, `/close` | Purchasing | Owner |
| POST   | `/api/purchasing/orders/:id/receipts` | Purchasing | Owner, Staff |
| POST   | `/api/purchasing/orders/:id/bills`    | Purchasing | Owner, Finance |
| GET    | `/api/production/recipes`, `/recipes/product/:id` | Production | Session |
| POST   | `/api/production/recipes`, `/recipes/product/:id/retire` | Production | Owner |
| GET    | `/api/production/jobs/:id/costs`, `/api/production/costs/items/:id` | Production | Owner, Finance |
| PUT    | `/api/production/costs/items/:id/standard` | Production | Owner |
| GET    | `/api/reports/order-margins[?from&to&format=csv]`, `/order-margins/:orderId` | Reporting | Owner, Finance |
| GET    | `/api/orders/:id/stock`, `/api/production/jobs/:id/materials`, `/api/inventory/items/:id/reservations` | Orders, Production, Inventory | Session |
| POST   | `/api/orders/:id/reserve`, `/api/orders/:id/jobs`, `/api/production/jobs/:id/reserve-materials` | Orders, Production | Owner |
| POST   | `/api/inventory/reservations/:id/release` | Inventory | Owner |
| GET    | `/api/reports/today`                  | Reporting  | Session (money sections: Owner, Finance) |
| GET    | `/api/reports/summary`                | Reporting  | Session |
| GET    | `/api/reports/production`             | Reporting  | Session |
| GET    | `/api/reports/inventory`              | Reporting  | Session |
| GET    | `/api/reports/orders`                 | Reporting  | Session |
| GET/POST/PATCH | `/api/finance/accounts[/:id]`, `GET /api/finance/accounts/options` | Finance | Finance viewers / money adders |
| POST   | `/api/finance/income`, `/expenses`, `/transfers`  | Finance    | Owner, Finance (expenses: also Staff) |
| GET    | `/api/finance/entries[/:id]`          | Finance    | Owner, Finance; Staff see their own |
| POST   | `/api/finance/entries/:id/approve`, `/reject`, `/reverse`, `/receipts` | Finance | Owner, Finance (not their own) |
| POST/GET | `/api/finance/receipts[/:id]`        | Finance    | Uploader, entry author, Owner, Finance |
| GET/PUT | `/api/finance/budgets`, `/api/finance/categories` (+ management) | Finance | Owner manages; Finance reads |
| GET/POST | `/api/finance/suppliers`, `/bills`, `/bills/due`, `/bills/:id/payments`, `/bills/:id/void`, `/recurring-bills` | Finance | Owner, Finance |
| GET    | `/api/finance/owed/customers`, `/owed/suppliers` | Finance | Owner, Finance |
| GET    | `/api/finance/orders/:id/payments`    | Finance    | Owner, Finance |
| GET    | `/api/finance/approvals?tab=pending\|to-pay\|rejected` | Finance | Owner, Finance |
| POST   | `/api/finance/claims/pay`             | Finance    | Owner, Finance (not their own claim) |
| GET    | `/api/finance/accounts/:id/statement[?from&to&format=csv]` | Finance | Owner, Finance |
| GET    | `/api/finance/reports/weekly`, `/reports/monthly` (`?format=csv`) | Finance | Owner, Finance |
| GET    | `/api/users`                          | Users      | Owner   |
| POST   | `/api/users`                          | Users      | Owner   |
| PATCH  | `/api/users/:id`                      | Users      | Owner   |

**List endpoints** (`jobs`, `items`, `orders`) accept `limit` (default 50, max 200) and `offset`, return `{ items, total }`, and take a case-insensitive `search` parameter: jobs match description, customer, or finished good; items match name; orders match customer name. Jobs and orders also accept `from`/`to` (created-at range) and `status`; jobs accept `orderId`. Low-stock items (`belowThreshold=true`) are sorted most critical first; a threshold of `0` turns alerts off for that item.

**Report endpoints** accept `from`, `to` (default: last 30 days), and `groupBy` (`day` | `week` | `month`), plus `filterBy` (finished good ID) for production, `itemId` for inventory, and `customerId` for orders. `/api/reports/summary` returns the dashboard KPI counts across all records plus the active orders that are overdue or due within 7 days. Job and order detail responses include `statusHistory`.

Errors use one envelope: `{ "error": { "code", "message", "fields"? } }`. Updates to jobs and orders require the current `version` and return `409 CONFLICT` if someone else changed the record first.

---

## Testing

```bash
cd backend && npm test   # integration tests: real Postgres, full HTTP stack via app.inject()
npm test                 # (project root) frontend unit tests
```

The backend suite needs a running PostgreSQL. Before each run it creates the test database if missing and rebuilds it from `prisma/migrations` — so every run also proves the migrations apply cleanly. **That database is wiped each time**: it defaults to your `DATABASE_URL` with `_test` appended (e.g. `metal_aluminum_db_test`), can be overridden with `TEST_DATABASE_URL`, and the suite refuses to run against any database whose name doesn't end in `_test`.

Coverage includes an **authorization sweep over every API route** (`tests/authorization-sweep.test.ts`: each route's rule is listed, every non-public route refuses anonymous requests, each role gets 403 exactly where it lacks the permission, and adding a route without a rule fails the suite), route protection (including percent-encoded path bypass attempts), session handling, deactivation and role changes, the negative-stock guard under concurrent requests, production-run rollback and version bumps, deadlock-free concurrent runs, money immutability and retry safety, concurrent reservations, receipts, bills and quote acceptance, cost and margin arithmetic, pagination and search, and dashboard summary counts.

GitHub Actions (`.github/workflows/ci.yml`) runs typechecks, builds, and both suites on every push to `main` and every pull request, using a Postgres 16 service container. A third job builds and starts the app exactly as `render.yaml` does — fresh database, `migrate deploy`, `seed:owner`, `NODE_ENV=production` — and runs `scripts/smoke-test.sh` against it: health check, UI and asset serving, security headers, auth, and a login through a simulated TLS proxy. It then backs up that database with `scripts/backup-db.sh` and proves the backup restores with `scripts/restore-check.sh`.

---

## Deployment

Production runs on **Render** as one web service that serves both the API and the built UI from the same origin (no CORS), with one instance to start (scale to 2+ for the 99.9% availability target) behind Render's load balancer and managed PostgreSQL — see [`render.yaml`](render.yaml).

- **Build:** frontend `vite build` → `dist/`, backend `tsc` → `backend/dist/`. Build output is not committed.
- **Release:** `prisma migrate deploy` runs once per deploy, before instances switch over.
- **Run:** `node dist/server.js` with `NODE_ENV=production` and `TRUST_PROXY=true`; `/health` checks the database; `SIGTERM` drains and exits cleanly.
- **Hardening:** HSTS + strict CSP + other Helmet headers, Secure/HttpOnly/SameSite session cookies, login rate limiting, deny-by-default routing.

First deploy, the one-time Owner bootstrap (`npm run seed:owner`), rollback rules for migrations, backups with 90-day retention, restore drills, and monitoring are covered in the **[operations runbook](docs/operations.md)**.

---

## Handover: what only the owner can do

Everything in phases 0–2 of [`system.md`](system.md) is built and tested. Going live, open decisions (accountant requirements, Amharic or the Ethiopian calendar), first-day data entry and the known limits are listed in the **[handover checklist](docs/operations.md#7-handover-checklist-what-only-the-owner-can-do)**.

---

## Design Documents

Detailed specifications and architectural decisions are captured in the following documents:

| Document                                                  | Description                                          |
| --------------------------------------------------------- | ---------------------------------------------------- |
| [`requirements-spec-v1.0.md`](requirements-spec-v1.0.md)  | Full requirements specification (functional & non-functional) |
| [`architecture-design-v1.0.md`](architecture-design-v1.0.md) | Tech stack decisions and layered architecture design |
| [`module-interfaces.md`](module-interfaces.md)            | Cross-module interface contracts                      |
| [`dashboard_erd.html`](dashboard_erd.html)                | Entity-Relationship Diagram                          |
| [`full-stack-design-v1.0.md`](full-stack-design-v1.0.md)  | Full-stack design document                           |
| [`docs/operations.md`](docs/operations.md)                | Operations runbook (deploy, backups, monitoring)     |
| [`system.md`](system.md)                                  | Work plan: phases 0–2 and working rules (all built)  |

The `*-v1.0.md` documents describe the original three-module system. Where they disagree with the current code (for example FR-4.4 on stock reservations), the affected passages carry a note pointing to the current behaviour, which this README describes.

---

## License

This project is private and proprietary.
