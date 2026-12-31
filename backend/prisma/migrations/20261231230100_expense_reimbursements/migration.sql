-- Phase 2 (expenses and accounts): record → approve → pay.
-- A claim (reimburse = true) is money someone spent from their own pocket. It has no
-- account until the company pays it back; paying it posts it on the payment date
-- (cash basis) and keeps the spend date in spent_on. Existing rows are unchanged:
-- they all have an account and reimburse = false.

-- AlterTable
ALTER TABLE "finance"."entries" ADD COLUMN     "reimburse" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reimbursed_at" TIMESTAMPTZ,
ADD COLUMN     "reimbursed_by" UUID,
ADD COLUMN     "spent_on" DATE,
ALTER COLUMN "account_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "entries_reimburse_status_idx" ON "finance"."entries"("reimburse", "status");

-- AddForeignKey
ALTER TABLE "finance"."entries" ADD CONSTRAINT "entries_reimbursed_by_fkey" FOREIGN KEY ("reimbursed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── Integrity rules ────────────────────────────────────

ALTER TABLE "finance"."entries"
  -- Only an unpaid claim may lack an account; anything posted has one
  ADD CONSTRAINT "entries_account_required" CHECK ("account_id" IS NOT NULL OR ("reimburse" AND "status" <> 'posted')),
  -- Claims are expenses and remember when the money was spent
  ADD CONSTRAINT "entries_claim_is_expense" CHECK (NOT "reimburse" OR ("kind" = 'expense' AND "spent_on" IS NOT NULL AND "reversal_of_id" IS NULL)),
  -- "Approved, awaiting payment" exists only for claims
  ADD CONSTRAINT "entries_approved_only_claims" CHECK ("status" <> 'approved' OR "reimburse"),
  -- A claim is posted only by paying it back, and payment details come together
  ADD CONSTRAINT "entries_claim_paid" CHECK (NOT "reimburse" OR "status" <> 'posted' OR "reimbursed_at" IS NOT NULL),
  ADD CONSTRAINT "entries_reimbursed_fields" CHECK (("reimbursed_at" IS NULL) = ("reimbursed_by" IS NULL)),
  ADD CONSTRAINT "entries_reimbursed_only_claims" CHECK ("reimbursed_at" IS NULL OR ("reimburse" AND "status" = 'posted'));

-- Immutability, extended: a pending entry can only be decided; an approved claim can
-- only be paid (→ posted, once), which sets its account, payment date and payer.
-- Everything else stays as recorded.
CREATE OR REPLACE FUNCTION "finance"."protect_entries"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'finance entries cannot be deleted; post a reversal instead';
  END IF;

  -- Never changes after recording, whatever the status
  IF (NEW.kind, NEW.amount, NEW.created_by, NEW.created_at, NEW.idempotency_key, NEW.reimburse, NEW.spent_on)
       IS DISTINCT FROM (OLD.kind, OLD.amount, OLD.created_by, OLD.created_at, OLD.idempotency_key, OLD.reimburse, OLD.spent_on)
     OR (NEW.to_account_id, NEW.customer_id, NEW.order_id, NEW.category_id, NEW.subcategory_id,
         NEW.supplier_id, NEW.bill_id, NEW.paid_by, NEW.description, NEW.reversal_of_id, NEW.payment_purpose)
       IS DISTINCT FROM (OLD.to_account_id, OLD.customer_id, OLD.order_id, OLD.category_id, OLD.subcategory_id,
         OLD.supplier_id, OLD.bill_id, OLD.paid_by, OLD.description, OLD.reversal_of_id, OLD.payment_purpose) THEN
    RAISE EXCEPTION 'a finance entry cannot be edited; post a reversal instead';
  END IF;

  IF OLD.status = 'pending' THEN
    -- A decision: approve (posted, or approved for a claim) or reject
    IF (NEW.business_date, NEW.account_id, NEW.payment_method, NEW.reimbursed_by, NEW.reimbursed_at)
         IS DISTINCT FROM (OLD.business_date, OLD.account_id, OLD.payment_method, OLD.reimbursed_by, OLD.reimbursed_at) THEN
      RAISE EXCEPTION 'a pending finance entry can only be approved or rejected';
    END IF;
  ELSIF OLD.status = 'approved' THEN
    -- Paying a claim back: the only change allowed
    IF NEW.status <> 'posted' OR NEW.reimbursed_at IS NULL
       OR (NEW.approved_by, NEW.approved_at, NEW.rejected_by, NEW.rejected_at, NEW.rejection_reason, NEW.over_budget_reason)
         IS DISTINCT FROM (OLD.approved_by, OLD.approved_at, OLD.rejected_by, OLD.rejected_at, OLD.rejection_reason, OLD.over_budget_reason) THEN
      RAISE EXCEPTION 'an approved claim can only be paid';
    END IF;
  ELSE
    RAISE EXCEPTION 'posted and rejected finance entries are immutable; post a reversal instead';
  END IF;
  RETURN NEW;
END $$;
