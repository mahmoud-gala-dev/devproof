import { z } from 'zod';
import { ROLES } from '@devproof/shared-types';
import { trimmed } from './common.js';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(254);

export const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(256, 'Password must be at most 256 characters');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(256),
});

export const createUserSchema = z.object({
  name: trimmed(120, 2),
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(ROLES).default('DEVELOPER'),
});

export const updateUserSchema = z.object({
  name: trimmed(120, 2).optional(),
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: passwordSchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
