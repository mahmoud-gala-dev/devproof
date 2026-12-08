CREATE TABLE IF NOT EXISTS "tour_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"allowed_origins" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"mode" text DEFAULT 'LIVE' NOT NULL,
	"created_by" uuid,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tour_keys" ADD CONSTRAINT "tour_keys_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_keys" ADD CONSTRAINT "tour_keys_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_keys" ADD CONSTRAINT "tour_keys_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tour_keys_hash_key" ON "tour_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tour_keys_project_idx" ON "tour_keys" USING btree ("project_id","created_at");--> statement-breakpoint
ALTER TABLE "tour_keys" ADD CONSTRAINT "tour_keys_mode_check" CHECK ("mode" in ('LIVE', 'SANDBOX', 'RECORDED'));--> statement-breakpoint
ALTER TABLE "tour_sessions" ADD COLUMN IF NOT EXISTS "client_session_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tour_sessions_client_key" ON "tour_sessions" USING btree ("tour_version_id","client_session_id");
