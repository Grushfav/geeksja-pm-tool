ALTER TABLE "features" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "features_board_order_idx" ON "features" USING btree ("project_id","status","position");