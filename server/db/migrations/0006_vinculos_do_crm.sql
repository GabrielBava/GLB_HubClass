ALTER TABLE "teams" ADD COLUMN "crm_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "crm_user_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "crm_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_crm_id_unique" UNIQUE("crm_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_crm_user_id_unique" UNIQUE("crm_user_id");