import { entrySchema, farmSchema, groupSchema, type Entry, type Farm, type Group } from '@shamba/shared';
import { liveQuery } from 'dexie';
import type { Observable } from 'dexie';
import {
  enqueueChange, farmDb, isoNow, type EntryRecord, type FarmDatabase,
  type FarmRecord, type GroupRecord, type OutboxItem
} from './localDb';
import { aliveCount, groupStatus, isEntryBlockedForGroup, rawAliveCount, type EntryLike } from '../ledger/calculations';

export class LedgerRuleError extends Error {
  constructor(public readonly code: 'group_missing' | 'group_closed' | 'not_enough_animals' | 'invalid_count' | 'invalid_date' | 'record_missing') {
    const messages = {
      group_missing: 'Choose an animal group that is still on your farm.',
      group_closed: 'This group is no longer active on that date. Choose another group.',
      not_enough_animals: 'There are not that many animals left in this group.',
      invalid_count: 'Enter a whole number of animals.',
      invalid_date: 'Choose a date on or after this group started.',
      record_missing: 'This record is no longer available.'
    };
    super(messages[code]);
    this.name = 'LedgerRuleError';
  }
}

type FarmInput = Farm;
type GroupInput = Omit<Group, 'id' | 'created_at' | 'updated_at' | 'deleted_at' | 'server_seq' | 'owner_id'> & { id?: string };
type EntryInput = Omit<Entry, 'id' | 'created_at' | 'updated_at' | 'deleted_at' | 'server_seq' | 'owner_id'> & { id?: string };

function createId(): string { return crypto.randomUUID(); }

export class FarmRepository {
  constructor(private readonly database: FarmDatabase = farmDb) {}

  async get(): Promise<FarmRecord | undefined> {
    return (await this.database.farms.toArray()).find((farm) => farm.deleted_at == null);
  }

  async save(input: FarmInput): Promise<FarmRecord> {
    return this.database.transaction('rw', this.database.farms, this.database.outbox, async () => {
      const existing = (await this.database.farms.toArray())[0];
      const now = isoNow();
      const id = existing?.id ?? createId();
      const parsed = farmSchema.parse(input);
      const record: FarmRecord = {
        ...parsed, id, owner_id: existing?.owner_id, created_at: existing?.created_at ?? now,
        updated_at: now, deleted_at: null, server_seq: existing?.server_seq
      };
      await this.database.farms.put(record);
      await enqueueChange(this.database, 'farm', record, 'upsert', record);
      return record;
    });
  }

  async remove(): Promise<FarmRecord> {
    return this.database.transaction('rw', this.database.farms, this.database.outbox, async () => {
      const current = (await this.database.farms.toArray())[0];
      if (!current || current.deleted_at) throw new LedgerRuleError('record_missing');
      const now = isoNow();
      const record = { ...current, updated_at: now, deleted_at: now };
      await this.database.farms.put(record);
      await enqueueChange(this.database, 'farm', record, 'delete', record);
      return record;
    });
  }

  async restore(): Promise<FarmRecord> {
    return this.database.transaction('rw', this.database.farms, this.database.outbox, async () => {
      const current = (await this.database.farms.toArray())[0];
      if (!current) throw new LedgerRuleError('record_missing');
      const record = { ...current, updated_at: isoNow(), deleted_at: null };
      await this.database.farms.put(record);
      await enqueueChange(this.database, 'farm', record, 'upsert', record);
      return record;
    });
  }
}

export class GroupRepository {
  constructor(private readonly database: FarmDatabase = farmDb) {}

  async list(): Promise<GroupRecord[]> {
    return (await this.database.groups.toArray()).filter((group) => group.deleted_at == null)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(id: string): Promise<GroupRecord | undefined> {
    const group = await this.database.groups.get(id);
    return group?.deleted_at == null ? group : undefined;
  }

  async save(input: GroupInput): Promise<GroupRecord> {
    return this.database.transaction('rw', this.database.groups, this.database.entries, this.database.outbox, async () => {
      const id = input.id ?? createId();
      const existing = await this.database.groups.get(id);
      if (existing?.deleted_at) throw new LedgerRuleError('record_missing');
      const now = isoNow();
      const parsed = groupSchema.parse({
        ...input, id, owner_id: existing?.owner_id, created_at: existing?.created_at ?? now,
        updated_at: now, deleted_at: null, server_seq: existing?.server_seq
      });
      const record = parsed as GroupRecord;
      const relatedEntries = (await this.database.entries.toArray()).filter((entry) => entry.group_id === id && entry.deleted_at == null);
      if (rawAliveCount(record, relatedEntries as EntryLike[], '9999-12-31') < 0) throw new LedgerRuleError('not_enough_animals');
      await this.database.groups.put(record);
      await enqueueChange(this.database, 'groups', record, 'upsert', record);
      return record;
    });
  }

  async remove(id: string): Promise<GroupRecord> {
    return this.database.transaction('rw', this.database.groups, this.database.outbox, async () => {
      const current = await this.database.groups.get(id);
      if (!current || current.deleted_at) throw new LedgerRuleError('record_missing');
      const now = isoNow();
      const record = { ...current, updated_at: now, deleted_at: now };
      await this.database.groups.put(record);
      await enqueueChange(this.database, 'groups', record, 'delete', record);
      return record;
    });
  }

  async restore(id: string): Promise<GroupRecord> {
    return this.database.transaction('rw', this.database.groups, this.database.outbox, async () => {
      const current = await this.database.groups.get(id);
      if (!current) throw new LedgerRuleError('record_missing');
      const record = { ...current, updated_at: isoNow(), deleted_at: null };
      await this.database.groups.put(record);
      await enqueueChange(this.database, 'groups', record, 'upsert', record);
      return record;
    });
  }
}

export class EntryRepository {
  constructor(private readonly database: FarmDatabase = farmDb) {}

  async list(): Promise<EntryRecord[]> {
    return (await this.database.entries.toArray()).filter((entry) => entry.deleted_at == null)
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  }

  async forGroup(groupId: string): Promise<EntryRecord[]> {
    return (await this.database.entries.where('group_id').equals(groupId).toArray())
      .filter((entry) => entry.deleted_at == null)
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  }

  async save(input: EntryInput): Promise<EntryRecord> {
    return this.database.transaction('rw', this.database.entries, this.database.groups, this.database.outbox, async () => {
      const id = input.id ?? createId();
      const existing = await this.database.entries.get(id);
      if (existing?.deleted_at) throw new LedgerRuleError('record_missing');
      const now = isoNow();
      const parsed = entrySchema.parse({
        ...input, id, owner_id: existing?.owner_id, created_at: existing?.created_at ?? now,
        updated_at: now, deleted_at: null, server_seq: existing?.server_seq
      }) as EntryRecord;
      await this.checkEntryAllowed(parsed, existing);
      await this.database.entries.put(parsed);
      await enqueueChange(this.database, 'entries', parsed, 'upsert', parsed);

      if (this.createsLinkedMoneyRecord(parsed) && parsed.amount_kes !== undefined) {
        await this.saveLinkedMoneyEntry(parsed);
      } else if (existing && this.createsLinkedMoneyRecord(existing)) {
        const linked = await this.database.entries.where('source_entry_id').equals(id).first();
        if (linked && linked.deleted_at == null) await this.softDeleteInTransaction(linked);
      }
      return parsed;
    });
  }

  async remove(id: string): Promise<EntryRecord> {
    return this.database.transaction('rw', this.database.entries, this.database.outbox, async () => {
      const current = await this.database.entries.get(id);
      if (!current || current.deleted_at) throw new LedgerRuleError('record_missing');
      const record = await this.softDeleteInTransaction(current);
      if (this.createsLinkedMoneyRecord(record)) {
        const linked = await this.database.entries.where('source_entry_id').equals(id).first();
        if (linked && linked.deleted_at == null) await this.softDeleteInTransaction(linked);
      }
      return record;
    });
  }

  async restore(id: string): Promise<EntryRecord> {
    return this.database.transaction('rw', this.database.entries, this.database.groups, this.database.outbox, async () => {
      const current = await this.database.entries.get(id);
      if (!current) throw new LedgerRuleError('record_missing');
      const record = { ...current, updated_at: isoNow(), deleted_at: null };
      await this.database.entries.put(record);
      await enqueueChange(this.database, 'entries', record, 'upsert', record);
      if (this.createsLinkedMoneyRecord(record) && record.amount_kes !== undefined) await this.saveLinkedMoneyEntry(record);
      return record;
    });
  }

  private async checkEntryAllowed(entry: EntryRecord, existing?: EntryRecord): Promise<void> {
    const isAnimalCount = ['added', 'died', 'sold'].includes(entry.type);
    const count = entry.quantity ?? 1;
    if (isAnimalCount && (!Number.isInteger(count) || count <= 0)) throw new LedgerRuleError('invalid_count');
    if (!entry.group_id) return;
    const group = await this.database.groups.get(entry.group_id);
    if (!group || group.deleted_at) throw new LedgerRuleError('group_missing');
    if (entry.date < group.start_date) throw new LedgerRuleError('invalid_date');
    const priorEntries = (await this.database.entries.where('group_id').equals(group.id).toArray())
      .filter((item) => item.deleted_at == null && item.id !== existing?.id) as EntryLike[];
    if (isEntryBlockedForGroup(group, priorEntries, entry.type, entry.date)) throw new LedgerRuleError('group_closed');
    if (isAnimalCount && entry.type !== 'added' && count > aliveCount(group, priorEntries, entry.date)) {
      throw new LedgerRuleError('not_enough_animals');
    }
  }

  private createsLinkedMoneyRecord(entry: EntryRecord): boolean {
    return entry.type === 'sold';
  }

  private async saveLinkedMoneyEntry(sale: EntryRecord): Promise<void> {
    await this.saveSaleMoneyEntry(sale);
  }

  private async saveSaleMoneyEntry(sale: EntryRecord): Promise<void> {
    const existing = await this.database.entries.where('source_entry_id').equals(sale.id).first();
    const now = isoNow();
    const id = existing?.id ?? createId();
    const group = sale.group_id ? await this.database.groups.get(sale.group_id) : undefined;
    const moneyEntry = entrySchema.parse({
      id, owner_id: sale.owner_id, group_id: sale.group_id, type: 'money_in',
      amount_kes: sale.amount_kes, date: sale.date, category: 'animal_sale',
      note: group ? `Sale of ${group.name}` : 'Animal sale', source_entry_id: sale.id,
      created_at: existing?.created_at ?? now, updated_at: now, deleted_at: null,
      server_seq: existing?.server_seq
    }) as EntryRecord;
    await this.database.entries.put(moneyEntry);
    await enqueueChange(this.database, 'entries', moneyEntry, 'upsert', moneyEntry);
  }

  private async softDeleteInTransaction(current: EntryRecord): Promise<EntryRecord> {
    const now = isoNow();
    const record = { ...current, updated_at: now, deleted_at: now };
    await this.database.entries.put(record);
    await enqueueChange(this.database, 'entries', record, 'delete', record);
    return record;
  }
}

export async function listPendingOutbox(database: FarmDatabase = farmDb): Promise<OutboxItem[]> {
  return database.outbox.orderBy('created_at').toArray();
}

export function watchGroups(database: FarmDatabase = farmDb): Observable<GroupRecord[]> {
  return liveQuery(async () => (await database.groups.toArray()).filter((group) => group.deleted_at == null));
}

export function watchEntries(database: FarmDatabase = farmDb): Observable<EntryRecord[]> {
  return liveQuery(async () => (await database.entries.toArray()).filter((entry) => entry.deleted_at == null));
}

export function getGroupStatusFromRecords(group: GroupRecord, entries: EntryRecord[], asOf: string) {
  return groupStatus(group, entries as EntryLike[], asOf);
}
