import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { moneySummary, groupStatus } from '../ledger/calculations';
import { EntryRepository, FarmRepository, GroupRepository, listPendingOutbox } from './repositories';
import { FarmDatabase } from './localDb';

const date = '2026-11-28';
const createdDatabases: FarmDatabase[] = [];
function createDatabase() {
  const database = new FarmDatabase(`test-shamba-${crypto.randomUUID()}`);
  createdDatabases.push(database);
  return database;
}

afterEach(async () => {
  await Promise.all(createdDatabases.splice(0).map(async (database) => {
    database.close();
    await database.delete();
  }));
});

describe('IndexedDB repositories', () => {
  it('saves a farm record and its outbox item in the same local transaction', async () => {
    const database = createDatabase();
    const repository = new FarmRepository(database);
    const farm = await repository.save({ name: 'Kijani Farm', location: '', phone: '' });
    expect(farm.name).toBe('Kijani Farm');
    expect(await database.farms.count()).toBe(1);
    expect(await database.outbox.count()).toBe(1);
    expect((await listPendingOutbox(database))[0]).toMatchObject({ entity: 'farm', operation: 'upsert', entity_id: farm.id });
  });

  it('can undo a newly saved farm while keeping local changes queued', async () => {
    const database = createDatabase();
    const farms = new FarmRepository(database);
    const farm = await farms.save({ name: 'Kijani Farm' });
    await farms.remove();
    expect(await farms.get()).toBeUndefined();
    const restored = await farms.restore();
    expect(restored).toMatchObject({ id: farm.id, name: 'Kijani Farm', deleted_at: null });
    expect((await listPendingOutbox(database)).map((item) => item.operation)).toEqual(['upsert', 'delete', 'upsert']);
  });

  it('creates outbox records with group and entry data and prevents animal counts below zero', async () => {
    const database = createDatabase();
    const groups = new GroupRepository(database);
    const entries = new EntryRepository(database);
    const group = await groups.save({ name: 'Small herd', species: 'cow', kind: 'dairy_cow', start_count: 2, start_date: '2026-11-01' });
    const record = await entries.save({ type: 'milk', group_id: group.id, date, quantity: 8, unit: 'litres', note: '' });
    expect(record.id).toBeTruthy();
    expect(await database.entries.count()).toBe(1);
    expect(await database.outbox.count()).toBe(2);

    await expect(entries.save({ type: 'died', group_id: group.id, date, quantity: 3 })).rejects.toMatchObject({ code: 'not_enough_animals' });
    expect(await database.entries.count()).toBe(1);
    expect(await database.outbox.count()).toBe(2);
  });

  it('blocks production after a group is fully sold and keeps the group closed from that date', async () => {
    const database = createDatabase();
    const groups = new GroupRepository(database);
    const entries = new EntryRepository(database);
    const group = await groups.save({ name: 'One cow', species: 'cow', kind: 'dairy_cow', start_count: 1, start_date: '2026-11-01' });
    const sale = await entries.save({ type: 'sold', group_id: group.id, date, quantity: 1, amount_kes: 25000 });
    const allRecords = await entries.list();
    expect(allRecords).toHaveLength(2);
    expect(allRecords.some((entry) => entry.source_entry_id === sale.id && entry.type === 'money_in')).toBe(true);
    expect(moneySummary(allRecords, 'today', date).moneyInKes).toBe(25000);
    expect(groupStatus(group, allRecords, date)).toBe('sold');
    await expect(entries.save({ type: 'milk', group_id: group.id, date, quantity: 2, unit: 'litres' })).rejects.toMatchObject({ code: 'group_closed' });
    expect(await database.entries.count()).toBe(2);
  });

  it('undoes an animal sale together with its linked money entry', async () => {
    const database = createDatabase();
    const groups = new GroupRepository(database);
    const entries = new EntryRepository(database);
    const group = await groups.save({ name: 'Market birds', species: 'chicken', kind: 'broilers', start_count: 6, start_date: '2026-11-01' });
    const sale = await entries.save({ type: 'sold', group_id: group.id, date, quantity: 2, amount_kes: 5000 });
    const saleMoney = (await entries.list()).find((entry) => entry.source_entry_id === sale.id);
    expect(saleMoney?.amount_kes).toBe(5000);

    await entries.remove(sale.id);
    expect(await entries.list()).toHaveLength(0);
    await entries.restore(sale.id);
    const restored = await entries.list();
    expect(restored).toHaveLength(2);
    expect(restored.find((entry) => entry.source_entry_id === sale.id)).toMatchObject({ type: 'money_in', amount_kes: 5000 });
  });

  it('soft-deletes locally and records the delete operation for later sync', async () => {
    const database = createDatabase();
    const groups = new GroupRepository(database);
    const group = await groups.save({ name: 'Layers', species: 'chicken', kind: 'layers', start_count: 12, start_date: '2026-11-01' });
    await groups.remove(group.id);
    expect(await groups.list()).toHaveLength(0);
    const latest = await listPendingOutbox(database);
    expect(latest.some((item) => item.entity === 'groups' && item.entity_id === group.id && item.operation === 'delete')).toBe(true);
    expect((await database.groups.get(group.id))?.deleted_at).toBeTruthy();
  });
});
