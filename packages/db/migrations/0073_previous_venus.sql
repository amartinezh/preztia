ALTER TYPE "public"."cash_tx_kind" ADD VALUE 'DISBURSEMENT_REVERSAL';--> statement-breakpoint
DROP INDEX IF EXISTS "cash_tx_credit_idx";--> statement-breakpoint
ALTER TABLE "credit" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "credit" ADD COLUMN "cancelled_by" uuid;--> statement-breakpoint
ALTER TABLE "credit" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cash_tx_credit_idx" ON "cash_transaction" USING btree ("credit_id","kind") WHERE credit_id is not null;--> statement-breakpoint
ALTER TABLE "credit" ADD CONSTRAINT "credit_cancellation_chk" CHECK ((cancelled_at is null and cancelled_by is null and cancel_reason is null)
      or (status = 'CANCELLED' and cancelled_at is not null and cancelled_by is not null and cancel_reason is not null));