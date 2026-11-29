import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { BackupError, restoreFarmBackup, serializeFarmBackup } from './backup';
import { EntryRepository, FarmRepository, GroupRepository } from './repositories';
import { FarmDatabase } from './localDb';

const databases: FarmDatabase[] = [];
function createDatabase() {
  const database = new FarmDatabase(`backup-test-${crypto.randomUUID()}`);
  databases.push(database);
  return database;
}
afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (database) => { database.close(); await database.delete(); }));
});

describe('local farm backups', () => {
  it('exports and restores farm data, sale links, settings, and pending local changes', async () => {
    const source = createDatabase();
    const farm = await new FarmRepository(source).save({ name: 'Kijani Farm' });
    const group = await new GroupRepository(source).save({ name: 'Layers', species: 'chicken', kind: 'layers', start_count: 20, start_date: '2026-11-01' });
    const sale = await new EntryRepository(source).save({ type: 'sold', group_id: group.id, date: '2026-11-28', quantity: 2, amount_kes: 8000 });
    await source.settings.put({ key: 'onboarding_complete', value: true });
    await source.settings.put({ key: 'server_cursor', value: 99 });

    const destination = createDatabase();
    const result = await restoreFarmBackup(await serializeFarmBackup(source), destination);
    expect(result).toMatchObject({ farms: 1, groups: 1, entries: 2, pendingChanges: 4 });
    expect((await new FarmRepository(destination).get())?.id).toBe(farm.id);
    expect(await new GroupRepository(destination).list()).toHaveLength(1);
    const restoredEntries = await new EntryRepository(destination).list();
    expect(restoredEntries.find((entry) => entry.source_entry_id === sale.id)).toMatchObject({ type: 'money_in', amount_kes: 8000 });
    expect(await destination.outbox.count()).toBe(4);
    expect((await destination.settings.get('onboarding_complete'))?.value).toBe(true);
    expect(await destination.settings.get('server_cursor')).toBeUndefined();
  });

  it('rejects a backup for another farm without changing existing local records', async () => {
    const source = createDatabase();
    await new FarmRepository(source).save({ name: 'Backup Farm' });
    const text = await serializeFarmBackup(source);
    const destination = createDatabase();
    await new FarmRepository(destination).save({ name: 'Current Farm' });

    await expect(restoreFarmBackup(text, destination)).rejects.toMatchObject({ code: 'different_farm' });
    expect((await new FarmRepository(destination).get())?.name).toBe('Current Farm');
    expect(await destination.groups.count()).toBe(0);
  });

  it('rejects invalid input before changing local data', async () => {
    const database = createDatabase();
    await new FarmRepository(database).save({ name: 'Keep this farm' });
    await expect(restoreFarmBackup('{not json}', database)).rejects.toBeInstanceOf(BackupError);
    expect((await new FarmRepository(database).get())?.name).toBe('Keep this farm');
  });

  it('rejects mismatched pending sync records in an otherwise valid backup', async () => {
    const source = createDatabase();
    await new FarmRepository(source).save({ name: 'Safe Farm' });
    const backup = JSON.parse(await serializeFarmBackup(source)) as { data: { outbox: Array<{ payload: Record<string, unknown> }> } };
    backup.data.outbox[0]!.payload.id = crypto.randomUUID();
    const destination = createDatabase();

    await expect(restoreFarmBackup(JSON.stringify(backup), destination)).rejects.toMatchObject({ code: 'invalid_relationships' });
    expect(await destination.farms.count()).toBe(0);
  });
});
