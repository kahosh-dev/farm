import { z } from 'zod';
import { entrySchema, farmSchema, groupSchema } from '@shamba/shared';
import { farmDb, type EntryRecord, type FarmDatabase, type FarmRecord, type GroupRecord, type OutboxItem, type SettingRow } from './localDb';

const dateTime = z.string().datetime();
const farmRowSchema = farmSchema.extend({
  id: z.string().uuid(), owner_id: z.string().uuid().optional(),
  created_at: dateTime.optional(), updated_at: dateTime.optional(),
  deleted_at: dateTime.nullable().optional(), server_seq: z.number().int().nonnegative().optional()
});
const outboxSchema = z.object({
  id: z.string().uuid(), entity: z.enum(['farm', 'groups', 'entries']), entity_id: z.string().uuid(),
  operation: z.enum(['upsert', 'delete']), payload: z.record(z.string(), z.unknown()),
  created_at: dateTime, attempts: z.number().int().nonnegative(), last_error: z.string().nullable().optional(),
  next_attempt_at: dateTime.optional()
});
const settingSchema = z.object({ key: z.string().min(1), value: z.unknown() });
const backupSchema = z.object({
  format: z.literal('shamba-ledger-backup'), version: z.literal(1), exported_at: dateTime,
  data: z.object({
    farms: z.array(farmRowSchema), groups: z.array(groupSchema), entries: z.array(entrySchema),
    outbox: z.array(outboxSchema), settings: z.array(settingSchema)
  })
});

export type FarmBackup = z.infer<typeof backupSchema>;
export type BackupRestoreResult = { farms: number; groups: number; entries: number; pendingChanges: number };

export class BackupError extends Error {
  constructor(public readonly code: 'invalid_file' | 'different_farm' | 'invalid_relationships') {
    const message = {
      invalid_file: 'This backup file is not valid. Choose a Shamba Ledger backup and try again.',
      different_farm: 'This backup belongs to a different farm. Your current records were left unchanged.',
      invalid_relationships: 'Some records in this backup do not match. Your current records were left unchanged.'
    };
    super(message[code]);
    this.name = 'BackupError';
  }
}

export async function createFarmBackup(database: FarmDatabase = farmDb): Promise<FarmBackup> {
  return database.transaction('r', database.farms, database.groups, database.entries, database.outbox, database.settings, async () => {
    const [farms, groups, entries, outbox, settings] = await Promise.all([
      database.farms.toArray(), database.groups.toArray(), database.entries.toArray(),
      database.outbox.toArray(), database.settings.toArray()
    ]);
    return {
      format: 'shamba-ledger-backup', version: 1, exported_at: new Date().toISOString(),
      data: { farms, groups, entries, outbox, settings }
    };
  });
}

export async function serializeFarmBackup(database: FarmDatabase = farmDb): Promise<string> {
  return JSON.stringify(await createFarmBackup(database), null, 2);
}

export async function restoreFarmBackup(text: string, database: FarmDatabase = farmDb): Promise<BackupRestoreResult> {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new BackupError('invalid_file'); }
  const result = backupSchema.safeParse(parsed);
  if (!result.success) throw new BackupError('invalid_file');
  const backup = result.data;
  const { farms, groups, entries, outbox, settings } = backup.data;
  if (farms.length > 1) throw new BackupError('invalid_relationships');
  assertUnique(farms.map((item) => item.id));
  assertUnique(groups.map((item) => item.id));
  assertUnique(entries.map((item) => item.id));
  assertUnique(outbox.map((item) => item.id));
  assertUnique(settings.map((item) => item.key));
  const groupIds = new Set(groups.map((item) => item.id));
  const entryIds = new Set(entries.map((item) => item.id));
  if (entries.some((entry) => entry.group_id && !groupIds.has(entry.group_id)) ||
    entries.some((entry) => entry.source_entry_id && !entryIds.has(entry.source_entry_id))) {
    throw new BackupError('invalid_relationships');
  }
  const entityIds = { farm: new Set(farms.map((item) => item.id)), groups: groupIds, entries: entryIds };
  if (outbox.some((item) => item.payload.id !== item.entity_id || !entityIds[item.entity].has(item.entity_id))) {
    throw new BackupError('invalid_relationships');
  }

  await database.transaction('rw', database.farms, database.groups, database.entries, database.outbox, database.settings, async () => {
    const currentFarms = await database.farms.toArray();
    const backupFarm = farms[0];
    if (backupFarm && currentFarms.some((farm) => farm.id !== backupFarm.id)) throw new BackupError('different_farm');

    for (const input of farms) {
      const normalized: FarmRecord = {
        ...input, created_at: input.created_at ?? backup.exported_at,
        updated_at: input.updated_at ?? backup.exported_at, deleted_at: input.deleted_at ?? null
      };
      const current = await database.farms.get(input.id);
      if (!current || isNewer(normalized.updated_at, current.updated_at)) await database.farms.put(normalized);
    }
    for (const input of groups) {
      const normalized: GroupRecord = {
        ...input, created_at: input.created_at ?? backup.exported_at,
        updated_at: input.updated_at ?? backup.exported_at, deleted_at: input.deleted_at ?? null
      };
      const current = await database.groups.get(input.id);
      if (!current || isNewer(normalized.updated_at, current.updated_at)) await database.groups.put(normalized);
    }
    for (const input of entries) {
      const normalized: EntryRecord = {
        ...input, created_at: input.created_at ?? backup.exported_at,
        updated_at: input.updated_at ?? backup.exported_at, deleted_at: input.deleted_at ?? null
      };
      const current = await database.entries.get(input.id);
      if (!current || isNewer(normalized.updated_at, current.updated_at)) await database.entries.put(normalized);
    }
    for (const item of outbox) {
      if (!(await database.outbox.get(item.id))) await database.outbox.put(item as OutboxItem);
    }
    for (const setting of settings) {
      if (setting.key === 'server_cursor') continue;
      if (!(await database.settings.get(setting.key))) await database.settings.put(setting as SettingRow);
    }
    if (farms.length || groups.length || entries.length) await database.settings.put({ key: 'onboarding_complete', value: true });
  });
  return { farms: farms.length, groups: groups.length, entries: entries.length, pendingChanges: outbox.length };
}

function assertUnique(values: string[]): void {
  if (new Set(values).size !== values.length) throw new BackupError('invalid_relationships');
}
function isNewer(incoming: string, current: string): boolean {
  return Date.parse(incoming) > Date.parse(current);
}
