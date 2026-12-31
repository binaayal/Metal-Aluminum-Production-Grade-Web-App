-- Each user's display language (L.1). Existing users keep English.
ALTER TABLE "public"."users" ADD COLUMN "locale" VARCHAR(5) NOT NULL DEFAULT 'en';
ALTER TABLE "public"."users" ADD CONSTRAINT "users_locale_check" CHECK ("locale" IN ('en', 'am'));
