import { z } from 'zod';
import { localeSchema, themeSchema, trimmed } from './common.js';

export const updateOrganizationSchema = z.object({
  name: trimmed(160, 2).optional(),
  defaultLocale: localeSchema.optional(),
  defaultTheme: themeSchema.optional(),
});

export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
