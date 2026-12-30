-- Phase 1 step 3: an agreed order price, so customer balances (§1.5) can be computed.

-- AlterTable
ALTER TABLE "orders"."orders" ADD COLUMN     "price" BIGINT;


ALTER TABLE "orders"."orders" ADD CONSTRAINT "orders_price_range" CHECK ("price" IS NULL OR ("price" >= 0 AND "price" <= 900000000000000));
