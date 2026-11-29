import { z } from 'zod';

export const languageSchema = z.enum(['en', 'sw']).default('en');
const nameSchema = z.string().trim().min(2).max(80);
const contactSchema = z.string().trim().min(3).max(120);
const passwordSchema = z.string().min(8).max(128);

export const registerSchema = z.object({
  name: nameSchema,
  contact: contactSchema,
  password: passwordSchema,
  farmName: z.string().trim().min(1).max(120),
  language: languageSchema
}).strict();

export const loginSchema = z.object({ contact: contactSchema, password: z.string().min(1).max(128) }).strict();
export const helperSchema = z.object({
  name: nameSchema,
  contact: contactSchema,
  password: passwordSchema,
  language: languageSchema
}).strict();
