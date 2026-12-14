CREATE TYPE "public"."release_status" AS ENUM('draft', 'scheduled', 'released');--> statement-breakpoint
CREATE TABLE "release_features" (
	"release_id" uuid NOT NULL,
	"feature_id" uuid NOT NULL,
	CONSTRAINT "release_features_release_id_feature_id_pk" PRIMARY KEY("release_id","feature_id")
);
--> statement-breakpoint
CREATE TABLE "release_tickets" (
	"release_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	CONSTRAINT "release_tickets_release_id_ticket_id_pk" PRIMARY KEY("release_id","ticket_id")
);
--> statement-breakpoint
CREATE TABLE "releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"version" text NOT NULL,
	"name" text,
	"release_date" date,
	"status" "release_status" DEFAULT 'draft' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "releases_in_app" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "releases_push" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "release_features" ADD CONSTRAINT "release_features_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_features" ADD CONSTRAINT "release_features_feature_id_features_id_fk" FOREIGN KEY ("feature_id") REFERENCES "public"."features"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_tickets" ADD CONSTRAINT "release_tickets_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_tickets" ADD CONSTRAINT "release_tickets_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "release_features_feature_id_idx" ON "release_features" USING btree ("feature_id");--> statement-breakpoint
CREATE INDEX "release_tickets_ticket_id_idx" ON "release_tickets" USING btree ("ticket_id");--> statement-breakpoint
CREATE UNIQUE INDEX "releases_project_version_idx" ON "releases" USING btree ("project_id","version");--> statement-breakpoint
CREATE INDEX "releases_project_id_idx" ON "releases" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "releases_project_status_idx" ON "releases" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "releases_released_at_idx" ON "releases" USING btree ("released_at");