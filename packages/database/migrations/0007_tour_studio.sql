CREATE TABLE "tour_branches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_version_id" uuid NOT NULL,
	"from_step_id" uuid NOT NULL,
	"to_step_id" uuid NOT NULL,
	"condition" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"step_id" uuid,
	"type" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "tour_events_type_check" CHECK ("type" in ('START', 'STEP_VIEW', 'STEP_COMPLETE', 'STEP_ABANDON', 'INTERACTION_FAILED', 'SKIP', 'COMPLETE'))
);
--> statement-breakpoint
CREATE TABLE "tour_narrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_step_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"provider" text NOT NULL,
	"voice" text NOT NULL,
	"speed" numeric(3, 2) DEFAULT '1.00' NOT NULL,
	"script_hash" text NOT NULL,
	"artifact_id" uuid,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_narrations_locale_check" CHECK ("locale" in ('en', 'ar'))
);
--> statement-breakpoint
CREATE TABLE "tour_publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"tour_version_id" uuid NOT NULL,
	"portal_id" uuid NOT NULL,
	"approval_id" uuid NOT NULL,
	"mode" text DEFAULT 'LIVE' NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "tour_publications_mode_check" CHECK ("mode" in ('LIVE', 'SANDBOX', 'RECORDED'))
);
--> statement-breakpoint
CREATE TABLE "tour_scan_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"project_version_id" uuid,
	"job_id" uuid,
	"base_url" text NOT NULL,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"page_count" integer DEFAULT 0 NOT NULL,
	"element_count" integer DEFAULT 0 NOT NULL,
	"result_artifact_id" uuid,
	"reason" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_scan_runs_status_check" CHECK ("status" in ('QUEUED', 'RUNNING', 'PASSED', 'FAILED', 'BLOCKED'))
);
--> statement-breakpoint
CREATE TABLE "tour_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_version_id" uuid NOT NULL,
	"portal_id" uuid,
	"locale" text DEFAULT 'en' NOT NULL,
	"device_class" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"completed" boolean DEFAULT false NOT NULL,
	"steps_seen" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tour_sessions_locale_check" CHECK ("locale" in ('en', 'ar'))
);
--> statement-breakpoint
CREATE TABLE "tour_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_version_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text DEFAULT 'EXPLAIN' NOT NULL,
	"route" text DEFAULT '/' NOT NULL,
	"selector" jsonb DEFAULT '{"primary":"","fallbacks":[]}'::jsonb NOT NULL,
	"target_label" text,
	"title" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"description" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"tooltip_position" text DEFAULT 'auto' NOT NULL,
	"spotlight" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"expected_action" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"completion_condition" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"narration_script" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"narration_artifact_id" uuid,
	"screenshot_artifact_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_steps_kind_check" CHECK ("kind" in ('EXPLAIN', 'ACTION')),
	CONSTRAINT "tour_steps_tooltip_check" CHECK ("tooltip_position" in ('auto', 'top', 'right', 'bottom', 'left')),
	CONSTRAINT "tour_steps_position_check" CHECK ("tour_steps"."position" >= 1)
);
--> statement-breakpoint
CREATE TABLE "tour_validations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"tour_version_id" uuid NOT NULL,
	"job_id" uuid,
	"agent_id" uuid,
	"status" text NOT NULL,
	"checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reason" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_validations_status_check" CHECK ("status" in ('PASSED', 'FAILED', 'BLOCKED'))
);
--> statement-breakpoint
CREATE TABLE "tour_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_id" uuid NOT NULL,
	"project_version_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"content_hash" text NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_versions_status_check" CHECK ("status" in ('DRAFT', 'VALIDATED', 'APPROVED', 'PUBLISHED', 'SUPERSEDED')),
	CONSTRAINT "tour_versions_hash_format" CHECK ("tour_versions"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "tours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'CUSTOMER' NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"default_locale" text DEFAULT 'en' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "tours_kind_check" CHECK ("kind" in ('EXECUTIVE', 'ADMIN', 'TRAINING', 'CUSTOMER', 'TECHNICAL', 'SALES')),
	CONSTRAINT "tours_status_check" CHECK ("status" in ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "tours_default_locale_check" CHECK ("default_locale" in ('en', 'ar'))
);
--> statement-breakpoint
ALTER TABLE "approvals" DROP CONSTRAINT "approvals_operation_check";--> statement-breakpoint
ALTER TABLE "artifacts" DROP CONSTRAINT "artifacts_kind_check";--> statement-breakpoint
ALTER TABLE "tour_branches" ADD CONSTRAINT "tour_branches_tour_version_id_tour_versions_id_fk" FOREIGN KEY ("tour_version_id") REFERENCES "public"."tour_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_branches" ADD CONSTRAINT "tour_branches_from_step_id_tour_steps_id_fk" FOREIGN KEY ("from_step_id") REFERENCES "public"."tour_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_branches" ADD CONSTRAINT "tour_branches_to_step_id_tour_steps_id_fk" FOREIGN KEY ("to_step_id") REFERENCES "public"."tour_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_events" ADD CONSTRAINT "tour_events_session_id_tour_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."tour_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_events" ADD CONSTRAINT "tour_events_step_id_tour_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."tour_steps"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_narrations" ADD CONSTRAINT "tour_narrations_tour_step_id_tour_steps_id_fk" FOREIGN KEY ("tour_step_id") REFERENCES "public"."tour_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_narrations" ADD CONSTRAINT "tour_narrations_artifact_id_artifacts_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_publications" ADD CONSTRAINT "tour_publications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_publications" ADD CONSTRAINT "tour_publications_tour_version_id_tour_versions_id_fk" FOREIGN KEY ("tour_version_id") REFERENCES "public"."tour_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_publications" ADD CONSTRAINT "tour_publications_portal_id_client_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."client_portals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_publications" ADD CONSTRAINT "tour_publications_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_scan_runs" ADD CONSTRAINT "tour_scan_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_scan_runs" ADD CONSTRAINT "tour_scan_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_scan_runs" ADD CONSTRAINT "tour_scan_runs_project_version_id_project_versions_id_fk" FOREIGN KEY ("project_version_id") REFERENCES "public"."project_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_scan_runs" ADD CONSTRAINT "tour_scan_runs_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_scan_runs" ADD CONSTRAINT "tour_scan_runs_result_artifact_id_artifacts_id_fk" FOREIGN KEY ("result_artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_sessions" ADD CONSTRAINT "tour_sessions_tour_version_id_tour_versions_id_fk" FOREIGN KEY ("tour_version_id") REFERENCES "public"."tour_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_sessions" ADD CONSTRAINT "tour_sessions_portal_id_client_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."client_portals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_steps" ADD CONSTRAINT "tour_steps_tour_version_id_tour_versions_id_fk" FOREIGN KEY ("tour_version_id") REFERENCES "public"."tour_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_steps" ADD CONSTRAINT "tour_steps_narration_artifact_id_artifacts_id_fk" FOREIGN KEY ("narration_artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_steps" ADD CONSTRAINT "tour_steps_screenshot_artifact_id_artifacts_id_fk" FOREIGN KEY ("screenshot_artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_validations" ADD CONSTRAINT "tour_validations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_validations" ADD CONSTRAINT "tour_validations_tour_version_id_tour_versions_id_fk" FOREIGN KEY ("tour_version_id") REFERENCES "public"."tour_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_validations" ADD CONSTRAINT "tour_validations_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_validations" ADD CONSTRAINT "tour_validations_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_versions" ADD CONSTRAINT "tour_versions_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_versions" ADD CONSTRAINT "tour_versions_project_version_id_project_versions_id_fk" FOREIGN KEY ("project_version_id") REFERENCES "public"."project_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_versions" ADD CONSTRAINT "tour_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tours" ADD CONSTRAINT "tours_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tours" ADD CONSTRAINT "tours_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tours" ADD CONSTRAINT "tours_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tour_branches_version_idx" ON "tour_branches" USING btree ("tour_version_id");--> statement-breakpoint
CREATE INDEX "tour_events_session_idx" ON "tour_events" USING btree ("session_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "tour_narrations_step_locale_key" ON "tour_narrations" USING btree ("tour_step_id","locale");--> statement-breakpoint
CREATE UNIQUE INDEX "tour_publications_version_portal_key" ON "tour_publications" USING btree ("tour_version_id","portal_id");--> statement-breakpoint
CREATE INDEX "tour_publications_portal_idx" ON "tour_publications" USING btree ("portal_id","published_at");--> statement-breakpoint
CREATE INDEX "tour_scan_runs_project_idx" ON "tour_scan_runs" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "tour_sessions_version_idx" ON "tour_sessions" USING btree ("tour_version_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tour_steps_version_position_key" ON "tour_steps" USING btree ("tour_version_id","position");--> statement-breakpoint
CREATE INDEX "tour_steps_version_idx" ON "tour_steps" USING btree ("tour_version_id");--> statement-breakpoint
CREATE INDEX "tour_validations_version_idx" ON "tour_validations" USING btree ("tour_version_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tour_versions_tour_number_key" ON "tour_versions" USING btree ("tour_id","version_number");--> statement-breakpoint
CREATE INDEX "tour_versions_tour_idx" ON "tour_versions" USING btree ("tour_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tours_project_key_key" ON "tours" USING btree ("project_id","key");--> statement-breakpoint
CREATE INDEX "tours_org_project_idx" ON "tours" USING btree ("organization_id","project_id");--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_operation_check" CHECK ("operation" in ('RUN_TESTS', 'RECORD_DEMO', 'UPLOAD_ARTIFACT', 'GENERATE_AI_CONTENT', 'PUBLISH_REPORT', 'PUBLISH_VIDEO', 'SHARE_DOCUMENTATION', 'MODIFY_SOURCE', 'DELETE_FILES', 'CHANGE_CONFIGURATION', 'PUBLISH_TOUR'));--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_kind_check" CHECK ("kind" in ('SCREENSHOT', 'VIDEO', 'AUDIO', 'REPORT', 'DOCUMENT', 'LOG', 'OTHER'));