-- Phase 2 (procure to pay): supplier → purchase order → goods received → bill → payment.
-- New schema and tables only, plus a nullable link from supplier bills to their order.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "purchasing";

-- CreateEnum
CREATE TYPE "purchasing"."PurchaseOrderStatus" AS ENUM ('draft', 'sent', 'partially_received', 'received', 'closed', 'cancelled');

-- AlterTable
ALTER TABLE "finance"."supplier_bills" ADD COLUMN     "purchase_order_id" UUID;

-- CreateTable
CREATE TABLE "purchasing"."purchase_orders" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "supplier_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "subcategory_id" UUID NOT NULL,
    "status" "purchasing"."PurchaseOrderStatus" NOT NULL DEFAULT 'draft',
    "order_date" DATE NOT NULL,
    "expected_date" DATE,
    "vat_rate_bp" INTEGER NOT NULL DEFAULT 1500,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "sent_at" TIMESTAMPTZ,
    "sent_by" UUID,
    "closed_at" TIMESTAMPTZ,
    "closed_by" UUID,
    "close_reason" TEXT,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."purchase_order_lines" (
    "id" UUID NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "notes" TEXT,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."goods_receipts" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "received_on" DATE NOT NULL,
    "delivered_by" VARCHAR(120),
    "delivery_note" VARCHAR(120),
    "notes" TEXT,
    "received_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" VARCHAR(64) NOT NULL,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchasing"."goods_receipt_lines" (
    "id" UUID NOT NULL,
    "goods_receipt_id" UUID NOT NULL,
    "purchase_order_line_id" UUID NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "stock_movement_id" UUID NOT NULL,

    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_number_key" ON "purchasing"."purchase_orders"("number");

-- CreateIndex
CREATE INDEX "purchase_orders_supplier_id_idx" ON "purchasing"."purchase_orders"("supplier_id");

-- CreateIndex
CREATE INDEX "purchase_orders_status_idx" ON "purchasing"."purchase_orders"("status");

-- CreateIndex
CREATE INDEX "purchase_order_lines_purchase_order_id_idx" ON "purchasing"."purchase_order_lines"("purchase_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_number_key" ON "purchasing"."goods_receipts"("number");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_idempotency_key_key" ON "purchasing"."goods_receipts"("idempotency_key");

-- CreateIndex
CREATE INDEX "goods_receipts_purchase_order_id_idx" ON "purchasing"."goods_receipts"("purchase_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_lines_stock_movement_id_key" ON "purchasing"."goods_receipt_lines"("stock_movement_id");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_purchase_order_line_id_idx" ON "purchasing"."goods_receipt_lines"("purchase_order_line_id");

-- CreateIndex
CREATE INDEX "supplier_bills_purchase_order_id_idx" ON "finance"."supplier_bills"("purchase_order_id");

-- AddForeignKey
ALTER TABLE "finance"."supplier_bills" ADD CONSTRAINT "supplier_bills_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchasing"."purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "finance"."suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_orders" ADD CONSTRAINT "purchase_orders_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finance"."expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_orders" ADD CONSTRAINT "purchase_orders_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "finance"."expense_subcategories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_orders" ADD CONSTRAINT "purchase_orders_sent_by_fkey" FOREIGN KEY ("sent_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_orders" ADD CONSTRAINT "purchase_orders_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchasing"."purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."goods_receipts" ADD CONSTRAINT "goods_receipts_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchasing"."purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."goods_receipts" ADD CONSTRAINT "goods_receipts_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_goods_receipt_id_fkey" FOREIGN KEY ("goods_receipt_id") REFERENCES "purchasing"."goods_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "purchasing"."purchase_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchasing"."goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_stock_movement_id_fkey" FOREIGN KEY ("stock_movement_id") REFERENCES "inventory"."stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Integrity rules ────────────────────────────────────

ALTER TABLE "purchasing"."purchase_orders"
  ADD CONSTRAINT "purchase_orders_vat_rate" CHECK ("vat_rate_bp" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "purchase_orders_expected_after_order" CHECK ("expected_date" IS NULL OR "expected_date" >= "order_date"),
  -- Sent means it has left the draft stage (a draft can be cancelled without being sent)
  ADD CONSTRAINT "purchase_orders_sent" CHECK (
    ("status" = 'draft' AND "sent_at" IS NULL)
    OR ("status" IN ('sent', 'partially_received', 'received', 'closed') AND "sent_at" IS NOT NULL)
    OR "status" = 'cancelled'),
  ADD CONSTRAINT "purchase_orders_sent_by" CHECK (("sent_at" IS NULL) = ("sent_by" IS NULL)),
  ADD CONSTRAINT "purchase_orders_closed" CHECK (("closed_at" IS NOT NULL) = ("status" IN ('closed', 'cancelled'))),
  ADD CONSTRAINT "purchase_orders_closed_by" CHECK (("closed_at" IS NULL) = ("closed_by" IS NULL));

ALTER TABLE "purchasing"."purchase_order_lines"
  ADD CONSTRAINT "purchase_order_lines_quantity" CHECK ("quantity" > 0),
  ADD CONSTRAINT "purchase_order_lines_unit_price" CHECK ("unit_price" BETWEEN 0 AND 900000000000000);

ALTER TABLE "purchasing"."goods_receipt_lines"
  ADD CONSTRAINT "goods_receipt_lines_quantity" CHECK ("quantity" > 0),
  ADD CONSTRAINT "goods_receipt_lines_unit_price" CHECK ("unit_price" BETWEEN 0 AND 900000000000000);

-- Orders are cancelled or closed, never deleted
CREATE FUNCTION "purchasing"."protect_purchase_orders"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'purchase orders cannot be deleted; cancel or close them instead';
END $$;
CREATE TRIGGER "purchase_orders_no_delete" BEFORE DELETE ON "purchasing"."purchase_orders"
  FOR EACH ROW EXECUTE FUNCTION "purchasing"."protect_purchase_orders"();

-- Lines change only while their order is a draft: a sent order is what the supplier has
CREATE FUNCTION "purchasing"."protect_purchase_order_lines"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  order_status "purchasing"."PurchaseOrderStatus";
BEGIN
  SELECT status INTO order_status FROM "purchasing"."purchase_orders"
    WHERE id = COALESCE(NEW.purchase_order_id, OLD.purchase_order_id);
  IF order_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'purchase order lines can only change while the order is a draft';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "purchase_order_lines_draft_only" BEFORE INSERT OR UPDATE OR DELETE ON "purchasing"."purchase_order_lines"
  FOR EACH ROW EXECUTE FUNCTION "purchasing"."protect_purchase_order_lines"();

-- A goods received note is a record of what arrived: write once
CREATE FUNCTION "purchasing"."protect_goods_receipts"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'goods received records cannot be changed; correct stock with an adjustment';
END $$;
CREATE TRIGGER "goods_receipts_immutable" BEFORE UPDATE OR DELETE ON "purchasing"."goods_receipts"
  FOR EACH ROW EXECUTE FUNCTION "purchasing"."protect_goods_receipts"();
CREATE TRIGGER "goods_receipt_lines_immutable" BEFORE UPDATE OR DELETE ON "purchasing"."goods_receipt_lines"
  FOR EACH ROW EXECUTE FUNCTION "purchasing"."protect_goods_receipts"();

-- Bills: the purchase order link is frozen like every other recorded field
CREATE OR REPLACE FUNCTION "finance"."protect_bills"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'supplier bills cannot be deleted; void them instead';
  END IF;
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'a voided bill cannot change';
  END IF;
  IF (NEW.supplier_id, NEW.category_id, NEW.subcategory_id, NEW.amount, NEW.bill_date, NEW.due_date, NEW.reference,
      NEW.description, NEW.recurring_bill_id, NEW.period_month, NEW.created_by, NEW.created_at, NEW.idempotency_key, NEW.purchase_order_id)
     IS DISTINCT FROM (OLD.supplier_id, OLD.category_id, OLD.subcategory_id, OLD.amount, OLD.bill_date, OLD.due_date, OLD.reference,
      OLD.description, OLD.recurring_bill_id, OLD.period_month, OLD.created_by, OLD.created_at, OLD.idempotency_key, OLD.purchase_order_id) THEN
    RAISE EXCEPTION 'a supplier bill can only be voided';
  END IF;
  RETURN NEW;
END $$;
