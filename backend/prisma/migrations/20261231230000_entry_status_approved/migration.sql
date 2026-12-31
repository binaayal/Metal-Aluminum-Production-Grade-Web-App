-- Phase 2 (expenses and accounts): an out-of-pocket claim can be approved before it is
-- paid back. On its own migration: Postgres can't use a new enum value in the same
-- transaction that adds it, and the next migration's constraints refer to it.

-- AlterEnum
ALTER TYPE "finance"."EntryStatus" ADD VALUE 'approved' BEFORE 'posted';
