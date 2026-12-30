-- Phase 1 step 2: receipts attach through an append-only table, so a receipt can be
-- added after posting without editing the immutable entry (weekly report: approved
-- expenses with no receipt).

-- DropForeignKey
ALTER TABLE "finance"."entries" DROP CONSTRAINT "entries_receipt_id_fkey";

-- AlterTable
ALTER TABLE "finance"."entries" DROP COLUMN "receipt_id";

-- CreateTable
CREATE TABLE "finance"."entry_receipts" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "attached_by" UUID NOT NULL,
    "attached_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entry_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "entry_receipts_receipt_id_key" ON "finance"."entry_receipts"("receipt_id");

-- CreateIndex
CREATE INDEX "entry_receipts_entry_id_idx" ON "finance"."entry_receipts"("entry_id");

-- AddForeignKey
ALTER TABLE "finance"."entry_receipts" ADD CONSTRAINT "entry_receipts_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "finance"."entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entry_receipts" ADD CONSTRAINT "entry_receipts_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "finance"."receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."entry_receipts" ADD CONSTRAINT "entry_receipts_attached_by_fkey" FOREIGN KEY ("attached_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- The entries trigger referenced receipt_id; redefine it without that column.
CREATE OR REPLACE FUNCTION "finance"."protect_entries"() RETURNS trigger LANGUAGE plpgsql AS $$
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
         NEW.supplier_id, NEW.bill_id, NEW.paid_by, NEW.description, NEW.reversal_of_id)
       IS DISTINCT FROM (OLD.to_account_id, OLD.payment_method, OLD.customer_id, OLD.order_id, OLD.category_id, OLD.subcategory_id,
         OLD.supplier_id, OLD.bill_id, OLD.paid_by, OLD.description, OLD.reversal_of_id) THEN
    RAISE EXCEPTION 'a pending finance entry can only be approved or rejected';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION "finance"."protect_entry_receipts"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'receipt attachments cannot be changed or removed';
END $$;
CREATE TRIGGER "entry_receipts_immutable" BEFORE UPDATE OR DELETE ON "finance"."entry_receipts"
  FOR EACH ROW EXECUTE FUNCTION "finance"."protect_entry_receipts"();
