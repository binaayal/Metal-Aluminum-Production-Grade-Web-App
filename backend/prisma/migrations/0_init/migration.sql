-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "inventory";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "orders";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "production";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('owner', 'viewer');

-- CreateEnum
CREATE TYPE "production"."JobStatus" AS ENUM ('Pending', 'In Progress', 'On Hold', 'Completed', 'Cancelled');

-- CreateEnum
CREATE TYPE "inventory"."ItemType" AS ENUM ('raw_material', 'finished_good');

-- CreateEnum
CREATE TYPE "inventory"."MovementType" AS ENUM ('receipt', 'consumption', 'adjustment', 'shipment');

-- CreateEnum
CREATE TYPE "orders"."OrderStatus" AS ENUM ('Received', 'In Production', 'Ready for Delivery', 'Fulfilled', 'Cancelled');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'viewer',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "sid" VARCHAR(255) NOT NULL,
    "sess" JSONB NOT NULL,
    "expire" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("sid")
);

-- CreateTable
CREATE TABLE "production"."jobs" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "target_quantity" INTEGER NOT NULL,
    "status" "production"."JobStatus" NOT NULL DEFAULT 'Pending',
    "version" INTEGER NOT NULL DEFAULT 1,
    "target_completion_date" DATE NOT NULL,
    "order_id" UUID,
    "finished_good_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production"."production_runs" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "logged_by" UUID NOT NULL,
    "quantity_produced" INTEGER NOT NULL,
    "run_date" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production"."production_run_materials" (
    "id" UUID NOT NULL,
    "production_run_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity_consumed" DECIMAL(12,4) NOT NULL,

    CONSTRAINT "production_run_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."inventory_items" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "item_type" "inventory"."ItemType" NOT NULL,
    "unit_of_measure" VARCHAR(100) NOT NULL,
    "low_stock_threshold" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stock_movements" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "recorded_by" UUID NOT NULL,
    "movement_type" "inventory"."MovementType" NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "reference_type" VARCHAR(50),
    "reference_id" UUID,
    "notes" TEXT,
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders"."customers" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "contact_info" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders"."orders" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "status" "orders"."OrderStatus" NOT NULL DEFAULT 'Received',
    "requested_delivery_date" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders"."order_line_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "finished_good_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "spec_notes" TEXT,

    CONSTRAINT "order_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "IDX_session_expire" ON "session"("expire");

-- CreateIndex
CREATE INDEX "jobs_status_idx" ON "production"."jobs"("status");

-- CreateIndex
CREATE INDEX "jobs_order_id_idx" ON "production"."jobs"("order_id");

-- CreateIndex
CREATE INDEX "jobs_created_at_idx" ON "production"."jobs"("created_at");

-- CreateIndex
CREATE INDEX "production_runs_job_id_idx" ON "production"."production_runs"("job_id");

-- CreateIndex
CREATE INDEX "stock_movements_item_id_idx" ON "inventory"."stock_movements"("item_id");

-- CreateIndex
CREATE INDEX "stock_movements_recorded_at_idx" ON "inventory"."stock_movements"("recorded_at");

-- CreateIndex
CREATE INDEX "stock_movements_movement_type_idx" ON "inventory"."stock_movements"("movement_type");

-- CreateIndex
CREATE INDEX "orders_customer_id_idx" ON "orders"."orders"("customer_id");

-- CreateIndex
CREATE INDEX "orders_status_idx" ON "orders"."orders"("status");

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "orders"."orders"("created_at");

-- AddForeignKey
ALTER TABLE "production"."jobs" ADD CONSTRAINT "jobs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"."orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."jobs" ADD CONSTRAINT "jobs_finished_good_id_fkey" FOREIGN KEY ("finished_good_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."jobs" ADD CONSTRAINT "jobs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."production_runs" ADD CONSTRAINT "production_runs_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "production"."jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."production_runs" ADD CONSTRAINT "production_runs_logged_by_fkey" FOREIGN KEY ("logged_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."production_run_materials" ADD CONSTRAINT "production_run_materials_production_run_id_fkey" FOREIGN KEY ("production_run_id") REFERENCES "production"."production_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."production_run_materials" ADD CONSTRAINT "production_run_materials_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_movements" ADD CONSTRAINT "stock_movements_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stock_movements" ADD CONSTRAINT "stock_movements_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "orders"."customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."orders" ADD CONSTRAINT "orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."order_line_items" ADD CONSTRAINT "order_line_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"."orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders"."order_line_items" ADD CONSTRAINT "order_line_items_finished_good_id_fkey" FOREIGN KEY ("finished_good_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

