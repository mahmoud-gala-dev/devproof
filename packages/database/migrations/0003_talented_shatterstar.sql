ALTER TABLE "artifacts" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "content_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD COLUMN "local_version" integer;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD COLUMN "cloud_version" integer;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD COLUMN "state" text DEFAULT 'OPEN' NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "sync_records" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_records" ADD CONSTRAINT "sync_records_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "artifacts_project_external_key" ON "artifacts" USING btree ("project_id","external_key");--> statement-breakpoint
CREATE INDEX "sync_conflicts_project_idx" ON "sync_conflicts" USING btree ("project_id","state");--> statement-breakpoint
CREATE INDEX "sync_records_project_idx" ON "sync_records" USING btree ("project_id","created_at");--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_state_check" CHECK ("sync_conflicts"."state" in ('OPEN','RESOLVED'));--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_resolution_check" CHECK ("sync_conflicts"."resolution" is null or "sync_conflicts"."resolution" in ('KEEP_LOCAL','KEEP_CLOUD','KEEP_BOTH'));