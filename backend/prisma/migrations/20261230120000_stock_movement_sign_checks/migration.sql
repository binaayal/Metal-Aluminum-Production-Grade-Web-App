-- Enforce movement sign conventions in the database (§3.1), matching the Zod
-- rules on POST /api/inventory/movements: receipts add stock, consumption and
-- shipments remove it, adjustments may go either way but never be zero.
ALTER TABLE "inventory"."stock_movements"
  ADD CONSTRAINT "stock_movements_quantity_sign_check" CHECK (
    ("movement_type" = 'receipt' AND "quantity" > 0)
    OR ("movement_type" IN ('consumption', 'shipment') AND "quantity" < 0)
    OR ("movement_type" = 'adjustment' AND "quantity" <> 0)
  );
