-- CreateTable
CREATE TABLE "production"."job_status_events" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "from_status" "production"."JobStatus",
    "to_status" "production"."JobStatus" NOT NULL,
    "changed_by" UUID,
    "changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders"."order_status_events" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "from_status" "orders"."OrderStatus",
    "to_status" "orders"."OrderStatus" NOT NULL,
    "changed_by" UUID,
    "changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_status_events_job_id_changed_at_idx" ON "production"."job_status_events"("job_id", "changed_at");

-- CreateIndex
CREATE INDEX "job_status_events_to_status_changed_at_idx" ON "production"."job_status_events"("to_status", "changed_at");

-- CreateIndex
CREATE INDEX "order_status_events_order_id_changed_at_idx" ON "orders"."order_status_events"("order_id", "changed_at");

-- CreateIndex
CREATE INDEX "order_status_events_to_status_changed_at_idx" ON "orders"."order_status_events"("to_status", "changed_at");

-- AddForeignKey
ALTER TABLE "production"."job_status_events" ADD CONSTRAINT "job_status_events_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "production"."jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."job_status_events" ADD CONSTRAINT "job_status_events_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."order_status_events" ADD CONSTRAINT "order_status_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"."orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."order_status_events" ADD CONSTRAINT "order_status_events_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill: seed each existing job/order's history from what is known.
-- Creation is attributed to the creator at created_at (every job starts Pending,
-- every order Received). If a record has since moved on, record its current
-- status at updated_at with changed_by NULL: the actor wasn't logged back then.
INSERT INTO "production"."job_status_events" ("id", "job_id", "from_status", "to_status", "changed_by", "changed_at")
SELECT gen_random_uuid(), j."id", NULL, 'Pending', j."created_by", j."created_at"
FROM "production"."jobs" j;

INSERT INTO "production"."job_status_events" ("id", "job_id", "from_status", "to_status", "changed_by", "changed_at")
SELECT gen_random_uuid(), j."id", 'Pending', j."status", NULL, j."updated_at"
FROM "production"."jobs" j
WHERE j."status" <> 'Pending';

INSERT INTO "orders"."order_status_events" ("id", "order_id", "from_status", "to_status", "changed_by", "changed_at")
SELECT gen_random_uuid(), o."id", NULL, 'Received', o."created_by", o."created_at"
FROM "orders"."orders" o;

INSERT INTO "orders"."order_status_events" ("id", "order_id", "from_status", "to_status", "changed_by", "changed_at")
SELECT gen_random_uuid(), o."id", 'Received', o."status", NULL, o."updated_at"
FROM "orders"."orders" o
WHERE o."status" <> 'Received';
