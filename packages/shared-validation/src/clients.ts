import { z } from 'zod';
import { optionalText, trimmed } from './common.js';
import { emailSchema } from './auth.js';

export const createClientSchema = z.object({
  name: trimmed(160, 2),
  company: optionalText(160),
  contactName: optionalText(120),
  contactEmail: emailSchema.optional().or(z.literal('').transform(() => undefined)),
  contactPhone: optionalText(40),
  notes: optionalText(4000),
});

export const updateClientSchema = createClientSchema.partial().extend({
  archived: z.boolean().optional(),
});

export const clientQuerySchema = z.object({
  status: z.enum(['active', 'archived', 'all']).default('active'),
});

export type CreateClientInput = z.infer<typeof createClientSchema>;
export type UpdateClientInput = z.infer<typeof updateClientSchema>;
