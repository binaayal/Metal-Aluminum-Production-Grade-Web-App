-- Production readiness P.3: indexes for the foreign keys the app filters and joins on.
-- Postgres doesn't index foreign key columns by itself. Indexes only; no data changes.

-- CreateIndex
CREATE INDEX "jobs_finished_good_id_idx" ON "production"."jobs"("finished_good_id");

-- CreateIndex
CREATE INDEX "jobs_recipe_id_idx" ON "production"."jobs"("recipe_id");

-- CreateIndex
CREATE INDEX "production_run_materials_production_run_id_idx" ON "production"."production_run_materials"("production_run_id");

-- CreateIndex
CREATE INDEX "production_run_materials_item_id_idx" ON "production"."production_run_materials"("item_id");

-- CreateIndex
CREATE INDEX "recipe_lines_material_id_idx" ON "production"."recipe_lines"("material_id");

-- CreateIndex
CREATE INDEX "order_line_items_order_id_idx" ON "orders"."order_line_items"("order_id");

-- CreateIndex
CREATE INDEX "order_line_items_finished_good_id_idx" ON "orders"."order_line_items"("finished_good_id");

-- CreateIndex
CREATE INDEX "supplier_bills_supplier_id_idx" ON "finance"."supplier_bills"("supplier_id");

-- CreateIndex
CREATE INDEX "supplier_bills_category_id_bill_date_idx" ON "finance"."supplier_bills"("category_id", "bill_date");

-- CreateIndex
CREATE INDEX "entries_created_by_created_at_idx" ON "finance"."entries"("created_by", "created_at");

-- CreateIndex
CREATE INDEX "entries_customer_id_idx" ON "finance"."entries"("customer_id");

-- CreateIndex
CREATE INDEX "entries_supplier_id_idx" ON "finance"."entries"("supplier_id");

-- CreateIndex
CREATE INDEX "entries_subcategory_id_idx" ON "finance"."entries"("subcategory_id");

-- CreateIndex
CREATE INDEX "quote_line_items_quote_id_idx" ON "orders"."quote_line_items"("quote_id");

-- CreateIndex
CREATE INDEX "purchase_orders_order_date_idx" ON "purchasing"."purchase_orders"("order_date");

-- CreateIndex
CREATE INDEX "purchase_order_lines_item_id_idx" ON "purchasing"."purchase_order_lines"("item_id");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_goods_receipt_id_idx" ON "purchasing"."goods_receipt_lines"("goods_receipt_id");

