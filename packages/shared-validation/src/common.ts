import { z } from 'zod';

export const uuidSchema = z.string().uuid();

export const idParamSchema = z.object({ id: uuidSchema });

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
});

export const sortOrderSchema = z.enum(['asc', 'desc']).default('desc');

export const localeSchema = z.enum(['en', 'ar']);
export const themeSchema = z.enum(['dark', 'light']);

/** Trim, collapse whitespace and cap length. Used for every free-text field. */
export const trimmed = (max: number, min = 1) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(min).max(max));

export const optionalText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .optional()
    .transform((value) => (value === undefined ? undefined : value.trim()))
    .pipe(z.string().max(max).optional());
