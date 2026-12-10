-- The validation job type was added to JOB_TYPES but never to the jobs table's
-- check constraint, so queueing one failed at the database with a 500 instead of
-- creating a job. Same list as 0010 plus TOUR_VALIDATE.
ALTER TABLE "jobs" DROP CONSTRAINT IF EXISTS "jobs_type_check";--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_type_check" CHECK ("type" in ('PROJECT_ANALYSIS', 'UNIT_TEST', 'INTEGRATION_TEST', 'E2E_TEST', 'RESPONSIVE_TEST', 'SCREENSHOT_CAPTURE', 'TOUR_SCAN', 'TOUR_GENERATE', 'TOUR_NARRATE', 'TOUR_VALIDATE', 'VIDEO_RECORDING', 'DOCUMENTATION_GENERATION', 'REPORT_GENERATION', 'AI_ANALYSIS', 'ARTIFACT_SYNC', 'PORTAL_PUBLICATION', 'NOTIFICATION_DELIVERY'));
