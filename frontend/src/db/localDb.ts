import Dexie, { type Table } from 'dexie';
import type { Entry, Farm, Group } from '@shamba/shared';

export type FarmRecord = Farm & {
  id: string;
  owner_id?: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  server_seq?: number;
};

export type GroupRecord = Group & { created_at: string; updated_at: string; deleted_at: string | null };
export type EntryRecord = Entry & { created_at: string; updated_at: string; source_entry_id?: string; deleted_at: string | null };
export type SyncEntity = 'farm' | 'groups' | 'entries';
export type OutboxOperation = 'upsert' | 'delete';

export interface OutboxItem {
  id: string;
  entity: SyncEntity;
  entity_id: string;
  operation: OutboxOperation;
  payload: Record<string, unknown>;
  created_at: string;
  attempts: number;
  last_error?: string | null;
  next_attempt_at?: string;
}

export interface SettingRow { key: string; value: unknown }

export class FarmDatabase extends Dexie {
  farms!: Table<FarmRecord, string>;
  groups!: Table<GroupRecord, string>;
  entries!: Table<EntryRecord, string>;
  outbox!: Table<OutboxItem, string>;
  settings!: Table<SettingRow, string>;

  constructor(name = 'shamba-ledger') {
    super(name);
    this.version(1).stores({
      farms: '&id, owner_id, updated_at, server_seq, deleted_at',
      groups: '&id, species, kind, start_date, updated_at, server_seq, deleted_at',
      entries: '&id, group_id, date, type, updated_at, server_seq, deleted_at, &source_entry_id',
      outbox: '&id, entity, entity_id, operation, created_at, attempts, next_attempt_at',
      settings: '&key'
    });
  }
}

export const farmDb = new FarmDatabase();

export function isoNow(): string {
  return new Date().toISOString();
}

export async function enqueueChange(
  database: FarmDatabase,
  entity: SyncEntity,
  record: { id: string },
  operation: OutboxOperation,
  payload: Record<string, unknown>
): Promise<OutboxItem> {
  const item: OutboxItem = {
    id: crypto.randomUUID(),
    entity,
    entity_id: record.id,
    operation,
    payload: structuredClone(payload),
    created_at: isoNow(),
    attempts: 0,
    last_error: null
  };
  await database.outbox.add(item);
  return item;
}
