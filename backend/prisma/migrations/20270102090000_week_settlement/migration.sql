-- Saturday settlement between the partners (S.1): who shares the profit, whose money an
-- account holds, and closed weeks, which lock the money dated in them.

ALTER TABLE "public"."users" ADD COLUMN "is_partner" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "finance"."accounts" ADD COLUMN "holder_id" UUID;
ALTER TABLE "finance"."accounts" ADD CONSTRAINT "accounts_holder_id_fkey"
  FOREIGN KEY ("holder_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "accounts_holder_id_idx" ON "finance"."accounts"("holder_id");

CREATE TABLE "finance"."week_settlements" (
    "id" UUID NOT NULL,
    "week_start" DATE NOT NULL,
    "week_end" DATE NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "summary" JSONB NOT NULL,
    "closed_by" UUID NOT NULL,
    "closed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reopened_by" UUID,
    "reopened_at" TIMESTAMPTZ,
    "reopen_reason" TEXT,
    CONSTRAINT "week_settlements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "week_settlements_status_check" CHECK ("status" IN ('settled', 'reopened')),
    -- a week runs Sunday to Saturday
    CONSTRAINT "week_settlements_week_check" CHECK (EXTRACT(DOW FROM "week_start") = 0 AND "week_end" = "week_start" + 6),
    CONSTRAINT "week_settlements_reopen_check" CHECK (("status" = 'reopened') = ("reopened_by" IS NOT NULL AND "reopened_at" IS NOT NULL AND "reopen_reason" IS NOT NULL))
);
CREATE INDEX "week_settlements_week_start_idx" ON "finance"."week_settlements"("week_start");
-- At most one settled (not reopened) record per week; reopened ones stay as history
CREATE UNIQUE INDEX "week_settlements_one_settled" ON "finance"."week_settlements"("week_start") WHERE "status" = 'settled';
ALTER TABLE "finance"."week_settlements" ADD CONSTRAINT "week_settlements_closed_by_fkey"
  FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance"."week_settlements" ADD CONSTRAINT "week_settlements_reopened_by_fkey"
  FOREIGN KEY ("reopened_by") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Is the week holding day d settled?
CREATE FUNCTION "finance"."week_is_settled"(d DATE) RETURNS BOOLEAN
  LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM finance.week_settlements s WHERE s.status = 'settled' AND d BETWEEN s.week_start AND s.week_end)
  $$;

-- Does this entry count in the week of its business date? Posted money does, and so does a
-- pending ordinary expense (approving it posts it on that date). A claim paid back from
-- someone's own money counts on the day it is paid, so an unpaid claim doesn't.
CREATE FUNCTION "finance"."entry_counts_in_week"(status TEXT, reimburse BOOLEAN) RETURNS BOOLEAN
  LANGUAGE sql IMMUTABLE AS $$
    SELECT status = 'posted' OR (status = 'pending' AND NOT reimburse)
  $$;

-- Money dated in a settled week can't be added, changed or reversed (reversals are dated
-- on the original's date). Descriptions and receipts may still be changed.
CREATE FUNCTION "finance"."refuse_settled_week"() RETURNS TRIGGER
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF finance.entry_counts_in_week(NEW.status::text, NEW.reimburse) AND finance.week_is_settled(NEW.business_date) THEN
      RAISE EXCEPTION 'WEEK_SETTLED:%', NEW.business_date;
    END IF;
  ELSIF (NEW.status, NEW.amount, NEW.business_date, NEW.account_id, NEW.to_account_id, NEW.kind)
        IS DISTINCT FROM (OLD.status, OLD.amount, OLD.business_date, OLD.account_id, OLD.to_account_id, OLD.kind) THEN
    IF finance.entry_counts_in_week(OLD.status::text, OLD.reimburse) AND finance.week_is_settled(OLD.business_date) THEN
      RAISE EXCEPTION 'WEEK_SETTLED:%', OLD.business_date;
    END IF;
    IF finance.entry_counts_in_week(NEW.status::text, NEW.reimburse) AND finance.week_is_settled(NEW.business_date) THEN
      RAISE EXCEPTION 'WEEK_SETTLED:%', NEW.business_date;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "entries_refuse_settled_week"
  BEFORE INSERT OR UPDATE ON "finance"."entries"
  FOR EACH ROW EXECUTE FUNCTION "finance"."refuse_settled_week"();
