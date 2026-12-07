import { z } from 'zod';
import { PROJECT_STATUSES, PROJECT_TYPES, SOURCE_KINDS } from '@devproof/shared-types';
import { optionalText, trimmed, uuidSchema } from './common.js';

const tagSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1).max(32));

/**
 * Local project roots are absolute paths on the user's own machine, so absolute
 * form is expected. What is refused: traversal segments, NUL bytes, filesystem
 * roots and operating-system directories. The real boundary is the Local Agent's
 * authorized-folder list (Phase 03); this is the first of two checks.
 */
const FORBIDDEN_ROOTS: readonly RegExp[] = [
  /^\/(etc|root|home|var|usr|bin|sbin|boot|sys|proc|dev)([\\/]|$)/i,
  /^[a-z]:[\\/]?(windows|program files|program files \(x86\)|programdata)([\\/]|$)/i,
];

const localPathSchema = z
  .string()
  .trim()
  .min(2)
  .max(500)
  .refine((value) => !value.includes('\0'), 'Path contains an invalid character')
  .refine((value) => !/(^|[\\/])\.\.([\\/]|$)/.test(value), 'Path must not contain ".." segments')
  .refine((value) => !/^[\\/]$/.test(value) && !/^[a-z]:[\\/]?$/i.test(value), 'Choose a project folder, not a drive root')
  .refine((value) => !FORBIDDEN_ROOTS.some((pattern) => pattern.test(value)), 'That system location cannot be used as a project folder');

const httpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .url('Enter a valid URL')
  .refine((value) => /^https?:\/\//i.test(value), 'Only http and https URLs are accepted');

export const sourceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('LOCAL_DIRECTORY'),
    locator: localPathSchema,
    label: optionalText(80),
  }),
  z.object({
    kind: z.literal('GIT_REPOSITORY'),
    locator: httpUrlSchema,
    label: optionalText(80),
  }),
  z.object({
    kind: z.literal('PUBLIC_WEBSITE'),
    locator: httpUrlSchema,
    label: optionalText(80),
  }),
]);

export const projectKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Use 3-40 lowercase letters, numbers or dashes');

export const createProjectSchema = z.object({
  name: trimmed(160, 2),
  key: projectKeySchema.optional(),
  description: optionalText(4000),
  type: z.enum(PROJECT_TYPES).default('WEB_APP'),
  status: z.enum(['ACTIVE', 'PAUSED']).default('ACTIVE'),
  clientId: uuidSchema.nullable().optional(),
  technologyTags: z.array(tagSchema).max(20).default([]),
  sources: z.array(sourceSchema).max(10).default([]),
});

export const updateProjectSchema = z.object({
  name: trimmed(160, 2).optional(),
  description: optionalText(4000),
  type: z.enum(PROJECT_TYPES).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  clientId: uuidSchema.nullable().optional(),
  technologyTags: z.array(tagSchema).max(20).optional(),
  sources: z.array(sourceSchema).max(10).optional(),
});

export const projectQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED', 'all']).default('all'),
  clientId: uuidSchema.optional(),
  type: z.enum(PROJECT_TYPES).optional(),
});

export const createVersionSchema = z.object({
  label: trimmed(80, 1),
  notes: optionalText(2000),
  commitSha: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{7,40}$/i, 'Enter a valid commit SHA')
    .optional(),
});

export const updateVersionSchema = z.object({
  label: trimmed(80, 1).optional(),
  notes: optionalText(2000),
  isCurrent: z.boolean().optional(),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type SourceInput = z.infer<typeof sourceSchema>;
export type CreateVersionInput = z.infer<typeof createVersionSchema>;
