-- Where an order came from (S.4): TikTok, Telegram, Facebook, Instagram, a phone call, a
-- walk-in, a referral, or something else. Optional; existing orders stay unknown.
ALTER TABLE "orders"."orders" ADD COLUMN "source" VARCHAR(20);
ALTER TABLE "orders"."orders" ADD CONSTRAINT "orders_source_check"
  CHECK ("source" IN ('tiktok', 'telegram', 'facebook', 'instagram', 'phone', 'walk_in', 'referral', 'other'));
