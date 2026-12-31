-- Phase 2 (order to production): stock reservations. New table only.

-- CreateEnum
CREATE TYPE "inventory"."ReservationStatus" AS ENUM ('active', 'consumed', 'released');

-- CreateTable
CREATE TABLE "inventory"."stock_reservations" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "reserved_quantity" DECIMAL(12,4) NOT NULL,
    "status" "inventory"."ReservationStatus" NOT NULL DEFAULT 'active',
    "order_id" UUID,
    "order_line_item_id" UUID,
    "job_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "closed_at" TIMESTAMPTZ,
    "closed_by" UUID,
    "close_reason" TEXT,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_reservations_item_id_status_idx" ON "inventory"."stock_reservations"("item_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_order_id_idx" ON "inventory"."stock_reservations"("order_id");

-- CreateIndex
CREATE INDEX "stock_reservations_job_id_idx" ON "inventory"."stock_reservations"("job_id");

-- AddForeignKey
ALTER TABLE "inventory"."stock_reservations" ADD CONSTRAINT "stock_reservations_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_reservations" ADD CONSTRAINT "stock_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"."orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_reservations" ADD CONSTRAINT "stock_reservations_order_line_item_id_fkey" FOREIGN KEY ("order_line_item_id") REFERENCES "orders"."order_line_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_reservations" ADD CONSTRAINT "stock_reservations_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "production"."jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_reservations" ADD CONSTRAINT "stock_reservations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_reservations" ADD CONSTRAINT "stock_reservations_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── Integrity rules ────────────────────────────────────

ALTER TABLE "inventory"."stock_reservations"
  -- For an order line (finished goods, with its order) or for a job (materials), never both
  ADD CONSTRAINT "reservations_target" CHECK (
    ("order_line_item_id" IS NOT NULL AND "order_id" IS NOT NULL AND "job_id" IS NULL)
    OR ("order_line_item_id" IS NULL AND "order_id" IS NULL AND "job_id" IS NOT NULL)),
  ADD CONSTRAINT "reservations_quantities" CHECK ("quantity" >= 0 AND "reserved_quantity" > 0 AND "quantity" <= "reserved_quantity"),
  -- Active means it still holds something; closed ones hold nothing and say when
  ADD CONSTRAINT "reservations_active" CHECK (("status" = 'active') = ("quantity" > 0)),
  ADD CONSTRAINT "reservations_closed" CHECK (("status" = 'active') = ("closed_at" IS NULL));

-- One active reservation per order line, and per job and material: reserving more adds to it
CREATE UNIQUE INDEX "reservations_one_active_per_line" ON "inventory"."stock_reservations"("order_line_item_id") WHERE "status" = 'active' AND "order_line_item_id" IS NOT NULL;
CREATE UNIQUE INDEX "reservations_one_active_per_job_item" ON "inventory"."stock_reservations"("job_id", "item_id") WHERE "status" = 'active' AND "job_id" IS NOT NULL;

-- Reservations are history once closed: never deleted, never reopened
CREATE FUNCTION "inventory"."protect_reservations"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'stock reservations cannot be deleted; release them instead';
  END IF;
  IF OLD.status <> 'active' THEN
    RAISE EXCEPTION 'a closed stock reservation cannot change';
  END IF;
  IF (NEW.item_id, NEW.order_id, NEW.order_line_item_id, NEW.job_id, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.item_id, OLD.order_id, OLD.order_line_item_id, OLD.job_id, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'a stock reservation cannot move to another item, order or job';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "reservations_protected" BEFORE UPDATE OR DELETE ON "inventory"."stock_reservations"
  FOR EACH ROW EXECUTE FUNCTION "inventory"."protect_reservations"();
