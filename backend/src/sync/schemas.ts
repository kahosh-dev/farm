import { farmSchema, groupSchema, entrySchema } from '@shamba/shared';
import { z } from 'zod';
import type { SyncEntity, ValidatedChange } from '../types.js';

const envelopeSchema = z.object({
  item_id: z.string().uuid(),
  entity: z.enum(['farm', 'groups', 'entries']),
  entity_id: z.string().uuid(),
  operation: z.enum(['upsert', 'delete']),
  payload: z.record(z.string(), z.unknown()),
  created_at: z.string().datetime().optional()
}).strict();

const farmRecordSchema = farmSchema.extend({
  id: z.string().uuid(),
  created_at: z.string().datetime().optional(),
  updated_at: z.string().datetime(),
  deleted_at: z.string().datetime().nullable().optional()
});
const changeSchemas = {
  farm: farmRecordSchema,
  groups: groupSchema.extend({ updated_at: z.string().datetime() }),
  entries: entrySchema.extend({ updated_at: z.string().datetime() })
} satisfies Record<SyncEntity, z.ZodTypeAny>;

export const pushBodySchema = z.object({ items: z.array(z.unknown()).max(100) }).strict();

export type ParsedEnvelope = z.infer<typeof envelopeSchema>;
export function parseChange(input: unknown): { success: true; data: ValidatedChange } | { success: false } {
  const envelope = envelopeSchema.safeParse(input);
  if (!envelope.success) return { success: false };
  const { entity, payload } = envelope.data;
  const parsedPayload = changeSchemas[entity].safeParse(payload);
  if (!parsedPayload.success || parsedPayload.data.id !== envelope.data.entity_id) return { success: false };
  const safePayload = { ...parsedPayload.data } as Record<string, unknown> & { id: string; updated_at: string };
  return { success: true, data: { ...envelope.data, payload: safePayload } };
}
