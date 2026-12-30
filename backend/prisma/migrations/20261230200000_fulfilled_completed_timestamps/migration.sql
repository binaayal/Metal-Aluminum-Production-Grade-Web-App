-- Phase 0.3: record when an order is fulfilled and when a job is completed, from
-- the moment it happens. Existing rows stay NULL ("not recorded"): they are never
-- backfilled from updated_at and are excluded from on-time and completion metrics.

-- AlterTable
ALTER TABLE "production"."jobs" ADD COLUMN     "completed_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "production"."job_status_events" ALTER COLUMN "changed_at" DROP NOT NULL;

-- AlterTable
ALTER TABLE "orders"."orders" ADD COLUMN     "fulfilled_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "orders"."order_status_events" ALTER COLUMN "changed_at" DROP NOT NULL;


-- Events with no recorded actor were reconstructed for records older than the log;
-- an earlier migration stamped them with updated_at. Their time is unknown, so
-- clear it rather than present a guess.
UPDATE "production"."job_status_events" SET "changed_at" = NULL WHERE "changed_by" IS NULL;
UPDATE "orders"."order_status_events" SET "changed_at" = NULL WHERE "changed_by" IS NULL;
