import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { EntryRepository, FarmRepository, GroupRepository, listPendingOutbox } from '../db/repositories';
import { FarmDatabase } from '../db/localDb';
import { AccountLinkError, linkLocalFarmToAccount } from './connectFarm';
import type { AccountFarm, AccountUser } from './client';

const owner: AccountUser = {
  id: '96b23409-ece2-4e1f-a123-2f7f0a608778', owner_id: '96b23409-ece2-4e1f-a123-2f7f0a608778',
  name: 'Amina', contact: 'amina@example.test', role: 'owner', language: 'en'
};
const helper: AccountUser = { ...owner, id: 'ee38b5e4-87e2-49a1-a3da-16d64b1f0b61', name: 'Helper', contact: 'helper@example.test', role: 'helper' };
const remoteFarm: AccountFarm = { id: '651f1c5c-c11e-47a4-9907-ed145e9c9d07', name: 'Remote Farm', location: null, phone: null };
const databases: FarmDatabase[] = [];
function createDatabase() {
  const database = new FarmDatabase(`account-link-${crypto.randomUUID()}`);
  databases.push(database);
  return database;
}
afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (database) => { database.close(); await database.delete(); }));
});

describe('account farm linking', () => {
  it('rekeys the local farm and keeps animal and entry outbox records for the chosen owner', async () => {
    const database = createDatabase();
    const localFarm = await new FarmRepository(database).save({ name: 'Kijani Farm' });
    const group = await new GroupRepository(database).save({ name: 'Layers', species: 'chicken', kind: 'layers', start_count: 8, start_date: '2026-11-01' });
    const entry = await new EntryRepository(database).save({ type: 'eggs', group_id: group.id, quantity: 12, unit: 'eggs', date: '2026-11-28' });

    await linkLocalFarmToAccount(owner, remoteFarm, database);
    const farms = await database.farms.toArray();
    expect(farms).toHaveLength(1);
    expect(farms[0]).toMatchObject({ id: remoteFarm.id, owner_id: owner.owner_id, name: localFarm.name });
    expect((await database.groups.get(group.id))?.owner_id).toBe(owner.owner_id);
    expect((await database.entries.get(entry.id))?.owner_id).toBe(owner.owner_id);
    expect((await database.settings.get('account_owner_id'))?.value).toBe(owner.owner_id);
    const pending = await listPendingOutbox(database);
    expect(pending.filter((item) => item.entity === 'farm')).toHaveLength(1);
    expect(pending.some((item) => item.entity === 'groups' && item.entity_id === group.id)).toBe(true);
    expect(pending.some((item) => item.entity === 'entries' && item.entity_id === entry.id)).toBe(true);
    expect(pending.find((item) => item.entity === 'farm')?.entity_id).toBe(remoteFarm.id);
  });

  it('refuses to attach local animal records to a helper account without changing them', async () => {
    const database = createDatabase();
    const group = await new GroupRepository(database).save({ name: 'Local layers', species: 'chicken', kind: 'layers', start_count: 8, start_date: '2026-11-01' });

    await expect(linkLocalFarmToAccount(helper, remoteFarm, database)).rejects.toMatchObject({ code: 'helper_has_local_farm_data' });
    expect((await database.groups.get(group.id))?.owner_id).toBeUndefined();
    expect(await database.settings.get('account_owner_id')).toBeUndefined();
  });

  it('blocks switching a device binding to another farm owner', async () => {
    const database = createDatabase();
    await database.settings.put({ key: 'account_owner_id', value: owner.owner_id });
    const anotherOwner = { ...owner, id: 'c82719f5-c8b1-4381-b5be-5dc7ae5ae125', owner_id: 'c82719f5-c8b1-4381-b5be-5dc7ae5ae125' };

    await expect(linkLocalFarmToAccount(anotherOwner, remoteFarm, database)).rejects.toBeInstanceOf(AccountLinkError);
    expect((await database.settings.get('account_owner_id'))?.value).toBe(owner.owner_id);
    expect(await database.farms.count()).toBe(0);
  });
});
