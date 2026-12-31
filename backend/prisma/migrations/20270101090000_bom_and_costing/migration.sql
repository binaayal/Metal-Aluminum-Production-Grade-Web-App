-- Phase 2 (bill of materials and costing): recipes, rejected units, cost snapshots.
-- Additions only. Existing runs keep null costs: they show as not costed, never guessed.

-- AlterTable
ALTER TABLE "production"."jobs" ADD COLUMN     "recipe_id" UUID;

-- AlterTable
ALTER TABLE "production"."production_runs" ADD COLUMN     "quantity_rejected" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "production"."production_run_materials" ADD COLUMN     "cost" BIGINT,
ADD COLUMN     "cost_source" VARCHAR(20),
ADD COLUMN     "planned_quantity" DECIMAL(12,4),
ADD COLUMN     "unit_cost" DECIMAL(18,4);

-- AlterTable
ALTER TABLE "inventory"."inventory_items" ADD COLUMN     "standard_cost" BIGINT;

-- CreateTable
CREATE TABLE "production"."recipes" (
    "id" UUID NOT NULL,
    "finished_good_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "notes" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "superseded_at" TIMESTAMPTZ,

    CONSTRAINT "recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production"."recipe_lines" (
    "id" UUID NOT NULL,
    "recipe_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "material_id" UUID NOT NULL,
    "quantity_per_unit" DECIMAL(12,4) NOT NULL,
    "scrap_bp" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "recipe_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recipes_finished_good_id_version_key" ON "production"."recipes"("finished_good_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_lines_recipe_id_material_id_key" ON "production"."recipe_lines"("recipe_id", "material_id");

-- AddForeignKey
ALTER TABLE "production"."jobs" ADD CONSTRAINT "jobs_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "production"."recipes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."recipes" ADD CONSTRAINT "recipes_finished_good_id_fkey" FOREIGN KEY ("finished_good_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."recipes" ADD CONSTRAINT "recipes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."recipe_lines" ADD CONSTRAINT "recipe_lines_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "production"."recipes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production"."recipe_lines" ADD CONSTRAINT "recipe_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "inventory"."inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Integrity rules ────────────────────────────────────

-- One current recipe per product (older versions are superseded)
CREATE UNIQUE INDEX "recipes_one_current_per_product" ON "production"."recipes"("finished_good_id") WHERE "superseded_at" IS NULL;

ALTER TABLE "production"."recipes"
  ADD CONSTRAINT "recipes_version_positive" CHECK ("version" > 0);

ALTER TABLE "production"."recipe_lines"
  ADD CONSTRAINT "recipe_lines_quantity" CHECK ("quantity_per_unit" > 0),
  ADD CONSTRAINT "recipe_lines_scrap" CHECK ("scrap_bp" BETWEEN 0 AND 10000);

ALTER TABLE "production"."production_runs"
  ADD CONSTRAINT "production_runs_rejected" CHECK ("quantity_rejected" >= 0);

ALTER TABLE "production"."production_run_materials"
  ADD CONSTRAINT "run_materials_planned" CHECK ("planned_quantity" IS NULL OR "planned_quantity" >= 0),
  ADD CONSTRAINT "run_materials_cost_values" CHECK (("unit_cost" IS NULL OR "unit_cost" >= 0) AND ("cost" IS NULL OR "cost" BETWEEN 0 AND 900000000000000)),
  -- A cost comes with its unit cost and where it came from, or not at all
  ADD CONSTRAINT "run_materials_cost_complete" CHECK (
    ("unit_cost" IS NULL AND "cost" IS NULL AND "cost_source" IS NULL)
    OR ("unit_cost" IS NOT NULL AND "cost" IS NOT NULL AND "cost_source" IN ('purchases', 'standard')));

ALTER TABLE "inventory"."inventory_items"
  ADD CONSTRAINT "inventory_items_standard_cost" CHECK ("standard_cost" IS NULL OR "standard_cost" BETWEEN 0 AND 900000000000000);

-- Recipe versions are write-once: the only change allowed is superseding a current one
CREATE FUNCTION "production"."protect_recipes"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'recipes cannot be deleted; retire them instead';
  END IF;
  IF OLD.superseded_at IS NOT NULL
     OR NEW.superseded_at IS NULL
     OR (NEW.finished_good_id, NEW.version, NEW.notes, NEW.created_by, NEW.created_at)
        IS DISTINCT FROM (OLD.finished_good_id, OLD.version, OLD.notes, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'a recipe version cannot change; create a new version instead';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "recipes_write_once" BEFORE UPDATE OR DELETE ON "production"."recipes"
  FOR EACH ROW EXECUTE FUNCTION "production"."protect_recipes"();

CREATE FUNCTION "production"."protect_recipe_lines"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'recipe lines cannot change; create a new recipe version instead';
END $$;
CREATE TRIGGER "recipe_lines_write_once" BEFORE UPDATE OR DELETE ON "production"."recipe_lines"
  FOR EACH ROW EXECUTE FUNCTION "production"."protect_recipe_lines"();
