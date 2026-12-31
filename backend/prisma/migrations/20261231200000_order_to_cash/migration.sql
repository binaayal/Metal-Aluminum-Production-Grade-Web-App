-- Phase 2 priority 1: order to cash (quote -> order -> deposit -> delivery -> balance paid).
-- Existing orders get VAT 0% and deposit 0%, so their meaning does not change.
-- CreateEnum
CREATE TYPE "finance"."PaymentPurpose" AS ENUM ('deposit', 'balance', 'other');

-- CreateEnum
CREATE TYPE "orders"."QuoteStatus" AS ENUM ('draft', 'sent', 'accepted', 'rejected');

-- AlterTable
ALTER TABLE "orders"."orders" ADD COLUMN     "deposit_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "quote_id" UUID,
ADD COLUMN     "vat_rate_bp" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "orders"."order_line_items" ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unit_price" BIGINT;

-- AlterTable
ALTER TABLE "finance"."entries" ADD COLUMN     "payment_purpose" "finance"."PaymentPurpose";

-- CreateTable
CREATE TABLE "orders"."quotes" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" "orders"."QuoteStatus" NOT NULL DEFAULT 'draft',
    "valid_until" DATE NOT NULL,
    "vat_rate_bp" INTEGER NOT NULL DEFAULT 1500,
    "deposit_percent" INTEGER NOT NULL DEFAULT 50,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "sent_at" TIMESTAMPTZ,
    "decided_at" TIMESTAMPTZ,
    "decided_by" UUID,

    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders"."quote_line_items" (
    "id" UUID NOT NULL,
    "quote_id" UUID NOT NULL,
    "finished_good_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "spec_notes" TEXT,

    CONSTRAINT "quote_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders"."deliveries" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "delivered_on" DATE NOT NULL,
    "delivered_by" VARCHAR(120) NOT NULL,
    "received_by" VARCHAR(120),
    "note" TEXT,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quotes_number_key" ON "orders"."quotes"("number");

-- CreateIndex
CREATE INDEX "quotes_customer_id_idx" ON "orders"."quotes"("customer_id");

-- CreateIndex
CREATE INDEX "quotes_status_idx" ON "orders"."quotes"("status");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_order_id_key" ON "orders"."deliveries"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_quote_id_key" ON "orders"."orders"("quote_id");

-- AddForeignKey
ALTER TABLE "orders"."orders" ADD CONSTRAINT "orders_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "orders"."quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."quotes" ADD CONSTRAINT "quotes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "orders"."customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."quotes" ADD CONSTRAINT "quotes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."quotes" ADD CONSTRAINT "quotes_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."quote_line_items" ADD CONSTRAINT "quote_line_items_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "orders"."quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."quote_line_items" ADD CONSTRAINT "quote_line_items_finished_good_id_fkey" FOREIGN KEY ("finished_good_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."deliveries" ADD CONSTRAINT "deliveries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"."orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."deliveries" ADD CONSTRAINT "deliveries_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Integrity rules ──────────────────────────────────────────────────────
ALTER TABLE "orders"."orders"
  ADD CONSTRAINT "orders_vat_rate" CHECK ("vat_rate_bp" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "orders_deposit_percent" CHECK ("deposit_percent" BETWEEN 0 AND 100);
ALTER TABLE "orders"."order_line_items"
  ADD CONSTRAINT "order_line_items_unit_price" CHECK ("unit_price" IS NULL OR ("unit_price" >= 0 AND "unit_price" <= 900000000000000));
ALTER TABLE "orders"."quotes"
  ADD CONSTRAINT "quotes_vat_rate" CHECK ("vat_rate_bp" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "quotes_deposit_percent" CHECK ("deposit_percent" BETWEEN 0 AND 100);
ALTER TABLE "orders"."quote_line_items"
  ADD CONSTRAINT "quote_line_items_quantity" CHECK ("quantity" > 0),
  ADD CONSTRAINT "quote_line_items_unit_price" CHECK ("unit_price" >= 0 AND "unit_price" <= 900000000000000);
-- A payment purpose only makes sense on income received against an order
ALTER TABLE "finance"."entries"
  ADD CONSTRAINT "entries_payment_purpose" CHECK ("payment_purpose" IS NULL OR ("kind" = 'income' AND "order_id" IS NOT NULL));

-- The entries trigger lists the columns a pending entry may not change; include the new one.
CREATE OR REPLACE FUNCTION "finance"."protect_entries"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'finance entries cannot be deleted; post a reversal instead';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'posted and rejected finance entries are immutable; post a reversal instead';
  END IF;
  IF (NEW.kind, NEW.amount, NEW.business_date, NEW.account_id, NEW.created_by, NEW.created_at, NEW.idempotency_key)
       IS DISTINCT FROM (OLD.kind, OLD.amount, OLD.business_date, OLD.account_id, OLD.created_by, OLD.created_at, OLD.idempotency_key)
     OR (NEW.to_account_id, NEW.payment_method, NEW.customer_id, NEW.order_id, NEW.category_id, NEW.subcategory_id,
         NEW.supplier_id, NEW.bill_id, NEW.paid_by, NEW.description, NEW.reversal_of_id, NEW.payment_purpose)
       IS DISTINCT FROM (OLD.to_account_id, OLD.payment_method, OLD.customer_id, OLD.order_id, OLD.category_id, OLD.subcategory_id,
         OLD.supplier_id, OLD.bill_id, OLD.paid_by, OLD.description, OLD.reversal_of_id, OLD.payment_purpose) THEN
    RAISE EXCEPTION 'a pending finance entry can only be approved or rejected';
  END IF;
  RETURN NEW;
END $$;
