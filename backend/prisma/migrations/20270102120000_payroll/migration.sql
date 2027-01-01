-- Payroll and advances (S.3): workers paid a weekly or monthly rate, advances given to them,
-- and pay that deducts the advances. The money that leaves is an ordinary expense entry.

CREATE TABLE "finance"."workers" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(40),
    "pay_period" VARCHAR(10) NOT NULL,
    "rate" BIGINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workers_pay_period_check" CHECK ("pay_period" IN ('weekly', 'monthly')),
    CONSTRAINT "workers_rate_check" CHECK ("rate" > 0 AND "rate" <= 900000000000000),
    CONSTRAINT "workers_name_check" CHECK (length(trim("name")) >= 2)
);
CREATE UNIQUE INDEX "workers_name_key" ON "finance"."workers"(lower(trim("name")));
ALTER TABLE "finance"."workers" ADD CONSTRAINT "workers_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "finance"."payroll_records" (
    "id" UUID NOT NULL,
    "worker_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "entry_id" UUID,
    "voids_id" UUID,
    "amount" BIGINT NOT NULL,
    "deducted" BIGINT NOT NULL DEFAULT 0,
    "period_start" DATE,
    "period_end" DATE,
    "paid_on" DATE NOT NULL,
    "note" TEXT,
    "idempotency_key" VARCHAR(64) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payroll_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payroll_records_amount_check" CHECK ("amount" > 0 AND "amount" <= 900000000000000 AND "deducted" >= 0 AND "deducted" <= "amount"),
    -- An advance always moves money; a pay has a period, and moves money unless advances
    -- covered it all; a void cancels such a pay (pays that moved money are voided by reversing the entry)
    CONSTRAINT "payroll_records_kind_check" CHECK (
      ("kind" = 'advance' AND "entry_id" IS NOT NULL AND "voids_id" IS NULL AND "deducted" = 0 AND "period_start" IS NULL AND "period_end" IS NULL)
      OR ("kind" = 'pay' AND "voids_id" IS NULL AND "period_start" IS NOT NULL AND "period_end" >= "period_start" AND (("deducted" = "amount") = ("entry_id" IS NULL)))
      OR ("kind" = 'void' AND "voids_id" IS NOT NULL AND "entry_id" IS NULL AND "deducted" = 0 AND "period_start" IS NULL AND "period_end" IS NULL)
    )
);
CREATE UNIQUE INDEX "payroll_records_entry_id_key" ON "finance"."payroll_records"("entry_id");
CREATE UNIQUE INDEX "payroll_records_voids_id_key" ON "finance"."payroll_records"("voids_id");
CREATE UNIQUE INDEX "payroll_records_idempotency_key_key" ON "finance"."payroll_records"("idempotency_key");
CREATE INDEX "payroll_records_worker_id_paid_on_idx" ON "finance"."payroll_records"("worker_id", "paid_on");
ALTER TABLE "finance"."payroll_records" ADD CONSTRAINT "payroll_records_worker_id_fkey"
  FOREIGN KEY ("worker_id") REFERENCES "finance"."workers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance"."payroll_records" ADD CONSTRAINT "payroll_records_entry_id_fkey"
  FOREIGN KEY ("entry_id") REFERENCES "finance"."entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance"."payroll_records" ADD CONSTRAINT "payroll_records_voids_id_fkey"
  FOREIGN KEY ("voids_id") REFERENCES "finance"."payroll_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance"."payroll_records" ADD CONSTRAINT "payroll_records_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Payroll records are history: corrected by reversing the entry, never edited or deleted
CREATE FUNCTION "finance"."refuse_payroll_change"() RETURNS TRIGGER
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'payroll records cannot be changed or deleted; reverse the expense instead';
END $$;
CREATE TRIGGER "payroll_records_immutable"
  BEFORE UPDATE OR DELETE ON "finance"."payroll_records"
  FOR EACH ROW EXECUTE FUNCTION "finance"."refuse_payroll_change"();
