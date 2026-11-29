import { z } from 'zod';

export const languageSchema = z.enum(['en', 'sw']);
export type Language = z.infer<typeof languageSchema>;

export const speciesSchema = z.enum(['chicken', 'cow', 'other']);
export const groupKindSchema = z.enum([
  'layers', 'broilers', 'chicks', 'dairy_cow', 'calf', 'heifer', 'bull', 'other'
]);
export const entryTypeSchema = z.enum([
  'eggs', 'milk', 'feed', 'money_in', 'money_out', 'added', 'died', 'sold', 'vaccine', 'treatment'
]);

const blankToUndefined = (value: unknown) => value === '' || value === null ? undefined : value;
const optionalText = (maxLength: number) => z.preprocess(blankToUndefined, z.string().trim().max(maxLength).optional());
const optionalDate = z.preprocess(blankToUndefined, z.string().date().optional());
const optionalUuid = z.preprocess(blankToUndefined, z.string().uuid().optional());
const optionalNumber = (schema: z.ZodNumber) => z.preprocess(blankToUndefined, schema.optional());
const optionalDateTime = z.preprocess(blankToUndefined, z.string().datetime().optional());

export const recordFieldsSchema = z.object({
  id: z.string().uuid(),
  owner_id: optionalUuid,
  created_at: optionalDateTime,
  updated_at: optionalDateTime,
  deleted_at: z.preprocess((value) => value === '' ? undefined : value, z.string().datetime().nullable().optional()),
  server_seq: optionalNumber(z.number().int().nonnegative())
});

export const groupSchema = recordFieldsSchema.extend({
  name: z.string().trim().min(1).max(80),
  species: speciesSchema,
  kind: groupKindSchema,
  start_count: z.number().int().nonnegative(),
  start_date: z.string().date(),
  birth_or_hatch_date: optionalDate,
  notes: optionalText(500)
});

export const entrySchema = recordFieldsSchema.extend({
  group_id: optionalUuid,
  type: entryTypeSchema,
  quantity: optionalNumber(z.number().positive()),
  unit: z.preprocess(blankToUndefined, z.string().trim().min(1).max(24).optional()),
  amount_kes: optionalNumber(z.number().nonnegative()),
  date: z.string().date(),
  note: optionalText(500),
  category: optionalText(80),
  reason: optionalText(200),
  feed_type: optionalText(80),
  vaccine_name: optionalText(80),
  next_due_date: optionalDate,
  sold_to: optionalText(120),
  source_entry_id: optionalUuid
});

export const farmSchema = z.object({
  name: z.string().trim().min(1).max(120),
  location: optionalText(160),
  phone: optionalText(32)
});

export type Group = z.infer<typeof groupSchema>;
export type Entry = z.infer<typeof entrySchema>;
export type Farm = z.infer<typeof farmSchema>;
export type EntryType = z.infer<typeof entryTypeSchema>;
export type Species = z.infer<typeof speciesSchema>;
