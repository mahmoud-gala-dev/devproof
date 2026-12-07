ALTER TABLE "workflow_steps" ADD COLUMN "key" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_steps" ADD COLUMN "title" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_steps" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_steps" ADD COLUMN "detail" text;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "definition_key" text DEFAULT 'PROJECT_DELIVERY' NOT NULL;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "error" text;