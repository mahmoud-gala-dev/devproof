import { z } from 'zod';
import {
  TOUR_CHECK_STATUSES,
  TOUR_KINDS,
  TOUR_LOCALES,
  TOUR_SCAN_STATUSES,
  TOUR_STEP_KINDS,
  TOUR_TOOLTIP_POSITIONS,
  TOUR_VALIDATION_STATUSES,
} from '@devproof/shared-types';
import { trimmed, uuidSchema } from './common.js';

/** Translatable text: a map of locale -> string. Empty maps are allowed per locale. */
const localeText = z.record(z.string().max(4000)).default({});

export const tourStepSchema = z
  .object({
    position: z.number().int().min(1).max(500),
    kind: z.enum(TOUR_STEP_KINDS).default('EXPLAIN'),
    route: z.string().trim().min(1).max(400),
    selector: z
      .object({
        primary: z.string().max(400).default(''),
        fallbacks: z.array(z.string().max(400)).max(5).default([]),
      })
      .default({ primary: '', fallbacks: [] }),
    targetLabel: z.string().trim().max(200).nullish(),
    title: localeText,
    description: localeText,
    tooltipPosition: z.enum(TOUR_TOOLTIP_POSITIONS).default('auto'),
    spotlight: z.record(z.unknown()).default({}),
    durationMs: z.number().int().min(0).max(600_000).default(0),
    expectedAction: z.record(z.unknown()).default({}),
    completionCondition: z.record(z.unknown()).default({}),
    narrationScript: localeText,
  })
  .strict();

export const tourBranchSchema = z
  .object({
    fromPosition: z.number().int().min(1).max(500),
    toPosition: z.number().int().min(1).max(500),
    condition: z.record(z.unknown()).default({}),
  })
  .strict();

export const createTourSchema = z
  .object({
    name: trimmed(120, 2),
    kind: z.enum(TOUR_KINDS).default('CUSTOMER'),
    defaultLocale: z.enum(TOUR_LOCALES).default('en'),
    /** Which build the tour explains. Omitted means the project's current version. */
    projectVersionId: uuidSchema.optional(),
    notes: z.string().trim().max(500).optional(),
    steps: z.array(tourStepSchema).max(200).default([]),
    branches: z.array(tourBranchSchema).max(200).default([]),
  })
  .strict();

export const updateTourSchema = z
  .object({
    name: trimmed(120, 2).optional(),
    kind: z.enum(TOUR_KINDS).optional(),
    defaultLocale: z.enum(TOUR_LOCALES).optional(),
    status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  })
  .strict();

export const createTourVersionSchema = z
  .object({ notes: z.string().trim().max(500).optional() })
  .strict();

/**
 * What the local agent reports after a scan. The counts come from the artifact,
 * and a PASSED scan with no page is refused rather than stored.
 */
export const recordScanRunSchema = z
  .object({
    baseUrl: z.string().url(),
    projectVersionId: uuidSchema.optional(),
    status: z.enum(TOUR_SCAN_STATUSES),
    pageCount: z.number().int().min(0).max(10_000),
    elementCount: z.number().int().min(0).max(1_000_000),
    truncated: z.boolean().default(false),
    reason: z.string().trim().max(2000).optional(),
    artifactId: uuidSchema.optional(),
    startedAt: z.string().datetime().optional(),
    finishedAt: z.string().datetime().optional(),
  })
  .strict();

/**
 * Replacing steps is a whole-version operation. The caller sends the hash it
 * loaded, so two editors cannot silently overwrite each other.
 */
export const replaceTourStepsSchema = z
  .object({
    expectedContentHash: z.string().regex(/^[0-9a-f]{64}$/, 'Send the content hash you loaded'),
    steps: z.array(tourStepSchema).min(1).max(200),
    branches: z.array(tourBranchSchema).max(200).default([]),
  })
  .strict();

/**
 * Asking for a generated draft. Only the framing is a choice; the evidence and the
 * selector filter belong to the server, so this body cannot widen them.
 */
export const generateTourSchema = z
  .object({
    kind: z.enum(TOUR_KINDS).optional(),
    locale: z.enum(TOUR_LOCALES).optional(),
    provider: z.enum(['openai', 'gemini']).optional(),
    scanRunId: uuidSchema.optional(),
  })
  .strict();

/**
 * Asking for narration. The text is never sent: the server reads the step scripts,
 * so a caller cannot make the provider say something the tour does not contain.
 */
export const narrateTourSchema = z
  .object({
    versionId: uuidSchema.optional(),
    locales: z.array(z.enum(TOUR_LOCALES)).min(1).max(2).default(['en']),
    voice: z.string().trim().min(1).max(60).default('alloy'),
    speed: z.number().min(0.25).max(4).default(1),
    model: z.string().trim().min(1).max(60).default('tts-1'),
    stepIds: z.array(uuidSchema).max(200).optional(),
  })
  .strict();

/**
 * What a validation run reports. The hash is the tour content the run actually
 * checked: publishing compares it with the version, so a result that does not
 * name its content cannot be used to publish anything.
 */
export const recordValidationSchema = z
  .object({
    status: z.enum(TOUR_VALIDATION_STATUSES),
    contentHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/, 'Send the content hash the run checked')
      .nullable()
      .default(null),
    checks: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(60),
            status: z.enum(TOUR_CHECK_STATUSES),
            detail: z.string().max(2000).default(''),
            position: z.number().int().min(1).optional(),
            selector: z.string().max(400).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    reason: z.string().trim().max(2000).nullable().default(null),
    jobId: uuidSchema.optional(),
    agentId: uuidSchema.optional(),
    startedAt: z.string().datetime().optional(),
    finishedAt: z.string().datetime().optional(),
  })
  .strict();

export const generationPreviewSchema = z
  .object({
    kind: z.enum(TOUR_KINDS).optional(),
    locale: z.enum(TOUR_LOCALES).optional(),
    scanRunId: uuidSchema.optional(),
  })
  .strict();

export type CreateTourInput = z.infer<typeof createTourSchema>;
export type UpdateTourInput = z.infer<typeof updateTourSchema>;
export type TourStepBody = z.infer<typeof tourStepSchema>;
export type TourBranchBody = z.infer<typeof tourBranchSchema>;
export type ReplaceTourStepsInput = z.infer<typeof replaceTourStepsSchema>;
export type RecordScanRunInput = z.infer<typeof recordScanRunSchema>;
export type RecordValidationInput = z.infer<typeof recordValidationSchema>;
