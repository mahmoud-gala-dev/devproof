import { z, type ZodTypeAny } from 'zod';
import { JOB_TYPES, type JobType } from '@devproof/shared-types';
import type { ClaimedJob } from './schemas.js';

export interface JobOperationSpec {
  type: JobType;
  description: string;
  /** Read-only operations never modify the project. */
  readOnly: boolean;
  /** Destructive operations need an explicit human approval before the agent runs them. */
  destructive: boolean;
  payload: ZodTypeAny;
  /** Server-executed: the API runs it in process and it is never offered to an agent. */
  cloud?: boolean;
}

const analysisPayload = z
  .object({
    // projectId travels on the job itself; accepting it here is a convenience only.
    projectId: z.string().uuid().optional(),
    folderPath: z.string().min(1),
    maxDepth: z.number().int().min(1).max(8).default(4),
    includeHidden: z.boolean().default(false),
  })
  .strict();

/**
 * Test payloads stay strict: only these fields are accepted, so a job can never
 * smuggle in a shell command. The job type decides the suite; a unit or
 * integration run needs folderPath, a browser run needs baseUrl.
 */
const testPayload = z
  .object({
    projectId: z.string().uuid().optional(),
    folderPath: z.string().min(1).optional(),
    baseUrl: z.string().url().optional(),
    testPath: z.string().min(1).max(400).optional(),
    routes: z.array(z.string().max(400)).max(200).default([]),
    viewports: z.array(z.number().int().min(240).max(4096)).max(10).default([]),
    timeoutSeconds: z.number().int().min(10).max(3600).default(600),
    auth: z
      .object({
        loginPath: z.string().max(400).default('/'),
        email: z.string().min(1).max(320),
        password: z.string().min(1).max(320),
        emailSelector: z.string().max(400).optional(),
        passwordSelector: z.string().max(400).optional(),
        submitSelector: z.string().max(400).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((value) => Boolean(value.folderPath || value.baseUrl), {
    message: 'folderPath or baseUrl is required',
  });

const tourValidationStep = z
  .object({
    position: z.number().int().min(1),
    route: z.string().min(1).startsWith('/'),
    selector: z.object({ primary: z.string(), fallbacks: z.array(z.string()).default([]) }),
    kind: z.string().max(40).optional(),
    title: z.record(z.string()).optional(),
    description: z.record(z.string()).optional(),
    tooltipPosition: z.string().max(20).optional(),
    durationMs: z.number().int().min(0).max(600_000).optional(),
    spotlight: z.record(z.unknown()).nullable().optional(),
    expectedAction: z.object({ type: z.string(), selector: z.string().nullable().optional() }).nullable().optional(),
    stability: z.enum(['stable', 'fair', 'fragile']).nullable().optional(),
    generatedForProjectVersionId: z.string().uuid().nullable().optional(),
  })
  .strict();

/**
 * A validation run carries the steps it must check, so the agent never fetches a
 * tour the server did not hand it, and the API can bind the result to the exact
 * content hash that was checked.
 */
const tourValidatePayload = z
  .object({
    projectId: z.string().uuid(),
    tourVersionId: z.string().uuid(),
    contentHash: z.string().min(1),
    baseUrl: z.string().url(),
    allowLocal: z.boolean().default(false),
    projectVersionId: z.string().uuid().nullable().default(null),
    steps: z.array(tourValidationStep).min(1).max(50),
    allowedEmails: z.array(z.string()).default([]),
    tooltipSelector: z.string().min(1).optional(),
    defaultLocale: z.string().min(2).max(8).default('en'),
    viewport: z.object({ width: z.number().int().min(240).max(4096), height: z.number().int().min(240).max(4096) }).default({ width: 1440, height: 900 }),
    mobile: z.object({ width: z.number().int().min(240).max(4096), height: z.number().int().min(240).max(4096) }).default({ width: 390, height: 844 }),
  })
  .strict();

const tourScanPayload = z
  .object({
    projectId: z.string().uuid(),
    projectVersionId: z.string().uuid().optional(),
    baseUrl: z.string().url(),
    folderPath: z.string().min(1).optional(),
    maxPages: z.number().int().min(1).max(200).default(25),
    maxDepth: z.number().int().min(0).max(6).default(2),
    probeInteractions: z.boolean().default(false),
    /** Record the crawl with rrweb for a recorded demonstration. */
    recordReplay: z.boolean().default(false),
    allowLocal: z.boolean().default(false),
    viewport: z.object({ width: z.number().int().min(240).max(4096), height: z.number().int().min(240).max(4096) }).default({ width: 1440, height: 900 }),
  })
  .strict();

/**
 * A generation job reads the recorded scan and writes a new draft version. The
 * kind and locale are the only choices; the evidence and the selector filter are
 * the server's job, so nothing here can widen what the model may invent.
 */
export const tourGeneratePayload = z
  .object({
    projectId: z.string().uuid().optional(),
    tourId: z.string().uuid(),
    kind: z.enum(['EXECUTIVE', 'ADMIN', 'TRAINING', 'CUSTOMER', 'TECHNICAL', 'SALES']).optional(),
    locale: z.enum(['en', 'ar']).optional(),
    provider: z.enum(['openai', 'gemini']).optional(),
    scanRunId: z.string().uuid().optional(),
  })
  .strict();

/**
 * Narration for one tour version. The locales and the voice are choices; the
 * script text is read from the steps, never sent in by the caller.
 */
export const tourNarratePayload = z
  .object({
    projectId: z.string().uuid().optional(),
    tourId: z.string().uuid(),
    versionId: z.string().uuid().optional(),
    locales: z.array(z.enum(['en', 'ar'])).min(1).max(2).default(['en']),
    voice: z.string().min(1).max(60).default('alloy'),
    speed: z.number().min(0.25).max(4).default(1),
    model: z.string().min(1).max(60).default('tts-1'),
    stepIds: z.array(z.string().uuid()).max(200).optional(),
  })
  .strict();

const capturePayload = z
  .object({
    projectId: z.string().uuid().optional(),
    folderPath: z.string().min(1).optional(),
    baseUrl: z.string().url(),
    scenario: z.string().min(1).max(120).default('default'),
    viewport: z.object({ width: z.number().int().min(240).max(4096), height: z.number().int().min(240).max(4096) }).strict(),
    fullPage: z.boolean().default(true),
    selector: z.string().max(400).nullable().default(null),
    auth: z
      .object({
        loginPath: z.string().max(400).default('/'),
        email: z.string().min(1).max(320),
        password: z.string().min(1).max(320),
        emailSelector: z.string().max(400).optional(),
        passwordSelector: z.string().max(400).optional(),
        submitSelector: z.string().max(400).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const recordingPayload = capturePayload
  .extend({
    maxDurationSeconds: z.number().int().min(5).max(600).default(60),
  })
  .strict();

/**
 * The complete set of operations an agent is allowed to execute. There is no
 * "run this command" entry and there never will be: payloads are strict objects,
 * so an unknown field (a shell command smuggled into a job) fails validation.
 */
const cloudNoInput = z.object({}).strict();

const cloudAiAnalysis = z
  .object({
    operation: z.enum(['ANALYZE_PROJECT', 'EXPLAIN_FINDINGS', 'DRAFT_SUMMARY', 'SUGGEST_FIXES', 'GENERATE_CLIENT_MESSAGE']),
    data: z.string().min(1).max(20_000),
    label: z.string().max(120).optional(),
  })
  .strict();

const cloudNotification = z
  .object({
    title: z.string().min(1).max(200),
    body: z.string().max(4000).optional(),
    kind: z.enum(['info', 'success', 'warning', 'danger']).default('info'),
    userId: z.string().uuid().optional(),
  })
  .strict();

export const JOB_OPERATIONS: Record<JobType, JobOperationSpec> = {
  PROJECT_ANALYSIS: {
    type: 'PROJECT_ANALYSIS',
    description: 'Static, read-only analysis of an authorized project folder',
    readOnly: true,
    destructive: false,
    payload: analysisPayload,
  },
  UNIT_TEST: {
    type: 'UNIT_TEST',
    description: 'Run the project unit test suite with Vitest',
    readOnly: false,
    destructive: false,
    payload: testPayload,
  },
  INTEGRATION_TEST: {
    type: 'INTEGRATION_TEST',
    description: 'Run project integration tests in an isolated environment',
    readOnly: false,
    destructive: false,
    payload: testPayload,
  },
  E2E_TEST: {
    type: 'E2E_TEST',
    description: 'Run Playwright end-to-end tests against a browser',
    readOnly: false,
    destructive: false,
    payload: testPayload,
  },
  RESPONSIVE_TEST: {
    type: 'RESPONSIVE_TEST',
    description: 'Run Playwright responsive checks across viewports',
    readOnly: false,
    destructive: false,
    payload: testPayload,
  },
  SCREENSHOT_CAPTURE: {
    type: 'SCREENSHOT_CAPTURE',
    description: 'Capture full-page or element screenshots of a running app',
    readOnly: false,
    destructive: false,
    payload: capturePayload,
  },
  TOUR_SCAN: {
    type: 'TOUR_SCAN',
    description: 'Crawl an authorized application and record its pages, elements and selectors',
    readOnly: true,
    destructive: false,
    payload: tourScanPayload,
  },
  TOUR_VALIDATE: {
    type: 'TOUR_VALIDATE',
    description: 'Check a tour in a real browser against its own routes before it can be published',
    readOnly: false,
    destructive: false,
    payload: tourValidatePayload,
  },
  TOUR_GENERATE: {
    type: 'TOUR_GENERATE',
    description: 'Draft a tour version from the recorded scan, server-side, and write it as a new DRAFT',
    readOnly: false,
    destructive: false,
    cloud: true,
    payload: tourGeneratePayload,
  },
  TOUR_NARRATE: {
    type: 'TOUR_NARRATE',
    description: 'Speak each step script in the chosen locales and store the audio, server-side',
    readOnly: false,
    destructive: false,
    cloud: true,
    payload: tourNarratePayload,
  },
  DOCUMENTATION_GENERATION: {
    type: 'DOCUMENTATION_GENERATION',
    description: 'Generate the four project documents from the latest analysis (server-side)',
    readOnly: false,
    destructive: false,
    cloud: true,
    payload: cloudNoInput,
  },
  REPORT_GENERATION: {
    type: 'REPORT_GENERATION',
    description: 'Build the delivery report from recorded data (server-side)',
    readOnly: false,
    destructive: false,
    cloud: true,
    payload: cloudNoInput,
  },
  AI_ANALYSIS: {
    type: 'AI_ANALYSIS',
    description: 'Run one AI analysis over supplied facts (server-side, needs a configured provider)',
    readOnly: true,
    destructive: false,
    cloud: true,
    payload: cloudAiAnalysis,
  },
  ARTIFACT_SYNC: {
    type: 'ARTIFACT_SYNC',
    description: 'Record a sync entry for every stored artifact of the project (server-side)',
    readOnly: false,
    destructive: false,
    cloud: true,
    payload: cloudNoInput,
  },
  PORTAL_PUBLICATION: {
    type: 'PORTAL_PUBLICATION',
    description: 'Publish approved artifacts to the project client portal (server-side)',
    readOnly: false,
    destructive: false,
    cloud: true,
    payload: cloudNoInput,
  },
  NOTIFICATION_DELIVERY: {
    type: 'NOTIFICATION_DELIVERY',
    description: 'Deliver a notification into the workspace inbox (server-side)',
    readOnly: false,
    destructive: false,
    cloud: true,
    payload: cloudNotification,
  },
  VIDEO_RECORDING: {
    type: 'VIDEO_RECORDING',
    description: 'Record a browser session for a demo scenario',
    readOnly: false,
    destructive: false,
    payload: recordingPayload,
  },
};

export function isJobType(value: string): value is JobType {
  return (JOB_TYPES as readonly string[]).includes(value);
}

export function getJobOperation(type: string): JobOperationSpec {
  if (!isJobType(type)) throw new Error(`unknown job type: ${type}`);
  return JOB_OPERATIONS[type];
}

export interface ExecutionDecision {
  run: boolean;
  outcome?: 'BLOCKED';
  errorCode?: string;
  reason?: string;
}

/**
 * Decide whether the agent may execute a job. Blocking is the default: a job
 * without a registered handler, a payload that fails validation, or a destructive
 * job without approval is reported BLOCKED, never silently skipped and never passed.
 */
export function decideExecution(
  job: { type: JobType; payload: Record<string, unknown> },
  options: { approved: boolean; hasHandler: boolean },
): ExecutionDecision {
  if (!isJobType(job.type)) {
    return { run: false, outcome: 'BLOCKED', errorCode: 'UNKNOWN_JOB_TYPE', reason: `unknown job type ${job.type}` };
  }
  const spec = JOB_OPERATIONS[job.type];
  if (spec.cloud) {
    return {
      run: false,
      outcome: 'BLOCKED',
      errorCode: 'CLOUD_ONLY',
      reason: `${job.type} is executed by the server and is never run on an agent`,
    };
  }
  if (!options.hasHandler) {
    return {
      run: false,
      outcome: 'BLOCKED',
      errorCode: 'NO_HANDLER',
      reason: `this agent version has no handler for ${job.type}`,
    };
  }
  const parsed = spec.payload.safeParse(job.payload);
  if (!parsed.success) {
    return {
      run: false,
      outcome: 'BLOCKED',
      errorCode: 'INVALID_PAYLOAD',
      reason: `payload rejected: ${parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')}`,
    };
  }
  if (spec.destructive && !options.approved) {
    return { run: false, outcome: 'BLOCKED', errorCode: 'APPROVAL_REQUIRED', reason: 'destructive operation needs approval' };
  }
  return { run: true };
}
