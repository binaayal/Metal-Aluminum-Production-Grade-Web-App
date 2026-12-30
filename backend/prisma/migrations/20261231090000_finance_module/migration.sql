-- Phase 1: finance module (system.md 'Version 1, money you can trust').

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "finance";

-- CreateEnum
CREATE TYPE "finance"."AccountType" AS ENUM ('cash', 'bank', 'mobile_money');

-- CreateEnum
CREATE TYPE "finance"."EntryKind" AS ENUM ('income', 'expense', 'transfer');

-- CreateEnum
CREATE TYPE "finance"."EntryStatus" AS ENUM ('pending', 'posted', 'rejected');

-- CreateEnum
CREATE TYPE "finance"."PaymentMethod" AS ENUM ('cash', 'bank_transfer', 'mobile_money', 'cheque', 'other');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Role" ADD VALUE 'finance';
ALTER TYPE "Role" ADD VALUE 'staff';

-- CreateTable
CREATE TABLE "finance"."accounts" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "finance"."AccountType" NOT NULL,
    "opening_balance" BIGINT NOT NULL,
    "opening_date" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."expense_categories" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "requires_description" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."expense_subcategories" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_subcategories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."budgets" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "set_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."suppliers" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "contact_info" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."recurring_bills" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "subcategory_id" UUID NOT NULL,
    "due_day" INTEGER NOT NULL,
    "start_month" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurring_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."supplier_bills" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "subcategory_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "bill_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "reference" VARCHAR(120),
    "description" TEXT,
    "recurring_bill_id" UUID,
    "period_month" DATE,
    "voided_at" TIMESTAMPTZ,
    "voided_by" UUID,
    "void_reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" VARCHAR(64) NOT NULL,

    CONSTRAINT "supplier_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."receipts" (
    "id" UUID NOT NULL,
    "content_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "data" BYTEA NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."entries" (
    "id" UUID NOT NULL,
    "kind" "finance"."EntryKind" NOT NULL,
    "status" "finance"."EntryStatus" NOT NULL,
    "amount" BIGINT NOT NULL,
    "business_date" DATE NOT NULL,
    "account_id" UUID NOT NULL,
    "to_account_id" UUID,
    "payment_method" "finance"."PaymentMethod",
    "customer_id" UUID,
    "order_id" UUID,
    "category_id" UUID,
    "subcategory_id" UUID,
    "supplier_id" UUID,
    "bill_id" UUID,
    "paid_by" VARCHAR(120),
    "description" TEXT,
    "receipt_id" UUID,
    "reversal_of_id" UUID,
    "over_budget_reason" TEXT,
    "idempotency_key" VARCHAR(64) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ,
    "rejected_by" UUID,
    "rejected_at" TIMESTAMPTZ,
    "rejection_reason" TEXT,

    CONSTRAINT "entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "accounts_name_key" ON "finance"."accounts"("name");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_name_key" ON "finance"."expense_categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "expense_subcategories_category_id_name_key" ON "finance"."expense_subcategories"("category_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "budgets_category_id_month_key" ON "finance"."budgets"("category_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_name_key" ON "finance"."suppliers"("name");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_bills_idempotency_key_key" ON "finance"."supplier_bills"("idempotency_key");

-- CreateIndex
CREATE INDEX "supplier_bills_due_date_idx" ON "finance"."supplier_bills"("due_date");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_bills_recurring_bill_id_period_month_key" ON "finance"."supplier_bills"("recurring_bill_id", "period_month");

-- CreateIndex
CREATE UNIQUE INDEX "entries_reversal_of_id_key" ON "finance"."entries"("reversal_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "entries_idempotency_key_key" ON "finance"."entries"("idempotency_key");

-- CreateIndex
CREATE INDEX "entries_business_date_idx" ON "finance"."entries"("business_date");

-- CreateIndex
CREATE INDEX "entries_account_id_status_idx" ON "finance"."entries"("account_id", "status");

-- CreateIndex
CREATE INDEX "entries_to_account_id_status_idx" ON "finance"."entries"("to_account_id", "status");

-- CreateIndex
CREATE INDEX "entries_category_id_business_date_idx" ON "finance"."entries"("category_id", "business_date");

-- CreateIndex
CREATE INDEX "entries_order_id_idx" ON "finance"."entries"("order_id");

-- CreateIndex
CREATE INDEX "entries_bill_id_idx" ON "finance"."entries"("bill_id");

-- CreateIndex
CREATE INDEX "entries_status_created_at_idx" ON "finance"."entries"("status", "created_at");

-- AddForeignKey
ALTER TABLE "finance"."accounts" ADD CONSTRAINT "accounts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."expense_subcategories" ADD CONSTRAINT "expense_subcategories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance"."expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."budgets" ADD CONSTRAINT "budgets_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance"."expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."budgets" ADD CONSTRAINT "budgets_set_by_fkey" FOREIGN KEY ("set_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."recurring_bills" ADD CONSTRAINT "recurring_bills_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "finance"."suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."recurring_bills" ADD CONSTRAINT "recurring_bills_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance"."expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."recurring_bills" ADD CONSTRAINT "recurring_bills_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "finance"."expense_subcategories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."recurring_bills" ADD CONSTRAINT "recurring_bills_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "finance"."suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance"."expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "finance"."expense_subcategories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_recurring_bill_id_fkey" FOREIGN KEY ("recurring_bill_id") REFERENCES "finance"."recurring_bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."receipts" ADD CONSTRAINT "receipts_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "finance"."accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "finance"."accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "orders"."customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"."orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance"."expense_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "finance"."expense_subcategories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "finance"."suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "finance"."supplier_bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "finance"."receipts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "finance"."entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_rejected_by_fkey" FOREIGN KEY ("rejected_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── Integrity rules Prisma can't express ─────────────────────────────────

-- Amounts are integer santim; |amount| <= 9e14 keeps every sum inside
-- JavaScript's safe integer range (2^53 - 1 ≈ 9.007e15).
ALTER TABLE "finance"."entries"
  ADD CONSTRAINT "entries_amount_range" CHECK (abs("amount") <= 900000000000000),
  -- an original is positive; its reversal is the same amount negated
  ADD CONSTRAINT "entries_amount_sign" CHECK (("reversal_of_id" IS NULL AND "amount" > 0) OR ("reversal_of_id" IS NOT NULL AND "amount" < 0)),
  ADD CONSTRAINT "entries_reversal_posted" CHECK ("reversal_of_id" IS NULL OR "status" = 'posted'),
  ADD CONSTRAINT "entries_transfer_accounts" CHECK (
    ("kind" = 'transfer' AND "to_account_id" IS NOT NULL AND "to_account_id" <> "account_id")
    OR ("kind" <> 'transfer' AND "to_account_id" IS NULL)),
  ADD CONSTRAINT "entries_expense_category" CHECK ("kind" <> 'expense' OR ("category_id" IS NOT NULL AND "subcategory_id" IS NOT NULL)),
  ADD CONSTRAINT "entries_category_only_expense" CHECK ("kind" = 'expense' OR ("category_id" IS NULL AND "subcategory_id" IS NULL AND "bill_id" IS NULL)),
  ADD CONSTRAINT "entries_not_self_reversal" CHECK ("reversal_of_id" IS NULL OR "reversal_of_id" <> "id");

ALTER TABLE "finance"."accounts" ADD CONSTRAINT "accounts_opening_range" CHECK (abs("opening_balance") <= 900000000000000);
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_amount" CHECK ("amount" > 0 AND "amount" <= 900000000000000);
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_due_after_bill" CHECK ("due_date" >= "bill_date");
ALTER TABLE "finance"."budgets" ADD CONSTRAINT "budgets_amount" CHECK ("amount" >= 0 AND "amount" <= 900000000000000);
ALTER TABLE "finance"."budgets" ADD CONSTRAINT "budgets_first_of_month" CHECK (extract(day FROM "month") = 1);
ALTER TABLE "finance"."recurring_bills" ADD CONSTRAINT "recurring_bills_due_day" CHECK ("due_day" BETWEEN 1 AND 28);
ALTER TABLE "finance"."receipts" ADD CONSTRAINT "receipts_size" CHECK ("size_bytes" > 0 AND "size_bytes" <= 5242880);

-- ── Immutability (posted records are never edited or deleted) ────────────
-- Row triggers do not fire on TRUNCATE, which only the test suite uses on _test DBs.

CREATE FUNCTION "finance"."protect_entries"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'finance entries cannot be deleted; post a reversal instead';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'posted and rejected finance entries are immutable; post a reversal instead';
  END IF;
  -- A pending entry may only be decided (approved/rejected), optionally with an over-budget reason
  IF (NEW.kind, NEW.amount, NEW.business_date, NEW.account_id, NEW.created_by, NEW.created_at, NEW.idempotency_key)
       IS DISTINCT FROM (OLD.kind, OLD.amount, OLD.business_date, OLD.account_id, OLD.created_by, OLD.created_at, OLD.idempotency_key)
     OR (NEW.to_account_id, NEW.payment_method, NEW.customer_id, NEW.order_id, NEW.category_id, NEW.subcategory_id,
         NEW.supplier_id, NEW.bill_id, NEW.paid_by, NEW.description, NEW.receipt_id, NEW.reversal_of_id)
       IS DISTINCT FROM (OLD.to_account_id, OLD.payment_method, OLD.customer_id, OLD.order_id, OLD.category_id, OLD.subcategory_id,
         OLD.supplier_id, OLD.bill_id, OLD.paid_by, OLD.description, OLD.receipt_id, OLD.reversal_of_id) THEN
    RAISE EXCEPTION 'a pending finance entry can only be approved or rejected';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "entries_immutable" BEFORE UPDATE OR DELETE ON "finance"."entries"
  FOR EACH ROW EXECUTE FUNCTION "finance"."protect_entries"();

-- Accounts: name and active flag may change; the opening balance never does.
CREATE FUNCTION "finance"."protect_accounts"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'finance accounts cannot be deleted; deactivate them instead';
  END IF;
  IF (NEW.type, NEW.opening_balance, NEW.opening_date, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.type, OLD.opening_balance, OLD.opening_date, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'an account''s type and opening balance cannot change';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "accounts_immutable" BEFORE UPDATE OR DELETE ON "finance"."accounts"
  FOR EACH ROW EXECUTE FUNCTION "finance"."protect_accounts"();

-- Supplier bills: never deleted; the only change allowed is voiding, once.
CREATE FUNCTION "finance"."protect_bills"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'supplier bills cannot be deleted; void them instead';
  END IF;
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'a voided bill cannot change';
  END IF;
  IF (NEW.supplier_id, NEW.category_id, NEW.subcategory_id, NEW.amount, NEW.bill_date, NEW.due_date, NEW.reference,
      NEW.description, NEW.recurring_bill_id, NEW.period_month, NEW.created_by, NEW.created_at, NEW.idempotency_key)
     IS DISTINCT FROM (OLD.supplier_id, OLD.category_id, OLD.subcategory_id, OLD.amount, OLD.bill_date, OLD.due_date, OLD.reference,
      OLD.description, OLD.recurring_bill_id, OLD.period_month, OLD.created_by, OLD.created_at, OLD.idempotency_key) THEN
    RAISE EXCEPTION 'a supplier bill can only be voided';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "bills_immutable" BEFORE UPDATE OR DELETE ON "finance"."supplier_bills"
  FOR EACH ROW EXECUTE FUNCTION "finance"."protect_bills"();

-- Receipts are evidence: write once.
CREATE FUNCTION "finance"."protect_receipts"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'receipts cannot be changed or deleted';
END $$;
CREATE TRIGGER "receipts_immutable" BEFORE UPDATE OR DELETE ON "finance"."receipts"
  FOR EACH ROW EXECUTE FUNCTION "finance"."protect_receipts"();

-- ── Expense categories confirmed by the owner (system.md §1.4a) ───────────
WITH cats(name, requires_description, sort_order, subs) AS (VALUES
  ('Raw materials',         false,  1, ARRAY['metal', 'aluminum', 'paint', 'welding supplies', 'hardware']),
  ('Utilities',             false,  2, ARRAY['electricity', 'water', 'internet', 'phone']),
  ('Salaries and wages',    false,  3, ARRAY['salaries', 'daily labor', 'overtime']),
  ('Rent and premises',     false,  4, ARRAY['rent', 'security', 'cleaning']),
  ('Maintenance',           false,  5, ARRAY['machines', 'building', 'vehicles']),
  ('Tools and consumables', false,  6, ARRAY['tools', 'blades and discs', 'safety equipment']),
  ('Transport',             false,  7, ARRAY['delivery', 'fuel', 'material pickup']),
  ('Taxes and fees',        false,  8, ARRAY['taxes', 'licenses', 'bank charges']),
  ('Sales and marketing',   false,  9, ARRAY['advertising', 'samples']),
  ('Other',                 true,  10, ARRAY['other'])
), inserted AS (
  INSERT INTO "finance"."expense_categories" ("id", "name", "requires_description", "sort_order")
  SELECT gen_random_uuid(), name, requires_description, sort_order FROM cats
  RETURNING "id", "name"
)
INSERT INTO "finance"."expense_subcategories" ("id", "category_id", "name")
SELECT gen_random_uuid(), inserted."id", sub
FROM inserted JOIN cats USING ("name"), unnest(cats.subs) AS sub;
