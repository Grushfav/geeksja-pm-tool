CREATE TYPE "public"."feature_priority" AS ENUM('low', 'medium', 'high', 'urgent');--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "feature_update_id" uuid;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "feature_updates" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "features" ADD COLUMN "priority" "feature_priority" DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "features" ADD COLUMN "target_date" date;--> statement-breakpoint
ALTER TABLE "features" ADD COLUMN "assignee_id" text;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_feature_update_id_feature_updates_id_fk" FOREIGN KEY ("feature_update_id") REFERENCES "public"."feature_updates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "features" ADD CONSTRAINT "features_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comments_feature_update_id_idx" ON "comments" USING btree ("feature_update_id");--> statement-breakpoint
CREATE INDEX "feature_updates_created_at_idx" ON "feature_updates" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "features_project_status_idx" ON "features" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "features_assignee_id_idx" ON "features" USING btree ("assignee_id");--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_one_target_check" CHECK (num_nonnulls("comments"."project_id", "comments"."feature_id", "comments"."feature_update_id", "comments"."ticket_id") = 1);