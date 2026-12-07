CREATE TABLE "portal_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portal_id" uuid NOT NULL,
	"access_id" uuid,
	"outcome" text NOT NULL,
	"reason" text,
	"path" text,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "logo_artifact_id" uuid;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "accent_color" text DEFAULT '#0ea5e9' NOT NULL;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "introduction" text;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "features" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "delivery_notes" text;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "contact_phone" text;--> statement-breakpoint
ALTER TABLE "client_portals" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "portal_artifacts" ADD COLUMN "snapshot_sha256" text;--> statement-breakpoint
ALTER TABLE "portal_artifacts" ADD COLUMN "snapshot_storage_key" text;--> statement-breakpoint
ALTER TABLE "portal_artifacts" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "portal_visits" ADD CONSTRAINT "portal_visits_portal_id_client_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."client_portals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_visits" ADD CONSTRAINT "portal_visits_access_id_portal_accesses_id_fk" FOREIGN KEY ("access_id") REFERENCES "public"."portal_accesses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portal_visits_portal_idx" ON "portal_visits" USING btree ("portal_id","created_at");--> statement-breakpoint
ALTER TABLE "client_portals" ADD CONSTRAINT "client_portals_logo_artifact_id_artifacts_id_fk" FOREIGN KEY ("logo_artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE set null ON UPDATE no action;