import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { EntryRepository, GroupRepository, listPendingOutbox } from '../db/repositories';
import { FarmDatabase } from '../db/localDb';
import { SyncEngine } from './engine';

const databases: FarmDatabase[] = [];
function makeDatabase() {
  const database = new FarmDatabase(`sync-test-${crypto.randomUUID()}`);
  databases.push(database);
  return database;
}
afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (database) => { database.close(); await database.delete(); }));
});

const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

describe('automatic sync engine', () => {
  it('does not upload local records until this farm is explicitly linked to the signed-in owner', async () => {
    const database = makeDatabase();
    await new EntryRepository(database).save({ type: 'money_in', amount_kes: 200, date: '2026-11-28' });
    const calls: string[] = [];
    const engine = new SyncEngine(database, async (input) => {
      calls.push(String(input));
      return response({ user: { id: 'owner', owner_id: 'owner' } });
    });

    await engine.syncNow();
    expect(calls).toEqual(['/api/auth/me']);
    expect(await database.outbox.count()).toBe(1);
  });

  it('pushes local rows, stores server sequences, and applies pulled rows with a cursor', async () => {
    const database = makeDatabase();
    const groups = new GroupRepository(database);
    const localGroup = await groups.save({ name: 'My layers', species: 'chicken', kind: 'layers', start_count: 10, start_date: '2026-11-01' });
    const ownerId = '96b23409-ece2-4e1f-a123-2f7f0a608778';
    await database.settings.put({ key: 'account_owner_id', value: ownerId });
    const remoteEntry = {
      id: '618d5bde-a788-4aa7-b978-8dddb9f6720b', owner_id: '96b23409-ece2-4e1f-a123-2f7f0a608778',
      type: 'eggs', quantity: 14, unit: 'eggs', date: '2026-11-28', created_at: '2026-11-28T10:00:00.000Z',
      updated_at: '2026-11-28T10:00:00.000Z', deleted_at: null, server_seq: 7
    };
    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url === '/api/auth/me') return response({ user: { id: ownerId, owner_id: ownerId } });
      if (url === '/api/sync/push') {
        const payload = JSON.parse(String(init?.body)) as { items: Array<{ item_id: string }> };
        return response({ results: payload.items.map((item, index) => ({ item_id: item.item_id, accepted: true, server_seq: index + 1 })) });
      }
      if (url.startsWith('/api/sync/pull')) return response({ changes: [{ entity: 'entries', record: remoteEntry, server_seq: 7 }], cursor: 7 });
      return response({ code: 'record_not_found' }, 404);
    };

    const engine = new SyncEngine(database, fakeFetch);
    await engine.syncNow();
    expect(calls).toEqual(['/api/auth/me', '/api/sync/push', '/api/sync/pull?since=0']);
    expect(await database.outbox.count()).toBe(0);
    expect((await database.groups.get(localGroup.id))?.server_seq).toBe(1);
    expect((await database.entries.get(remoteEntry.id))?.quantity).toBe(14);
    expect((await database.settings.get('server_cursor'))?.value).toBe(7);
  });

  it('keeps rejected changes on the phone and schedules a quiet retry', async () => {
    const database = makeDatabase();
    const entries = new EntryRepository(database);
    const entry = await entries.save({ type: 'money_in', amount_kes: 400, date: '2026-11-28' });
    await database.settings.put({ key: 'account_owner_id', value: 'owner' });
    const fakeFetch: typeof fetch = async (input, init) => {
      if (String(input) === '/api/auth/me') return response({ user: { id: 'owner', owner_id: 'owner' } });
      if (String(input) === '/api/sync/push') {
        const sent = JSON.parse(String(init?.body)) as { items: Array<{ item_id: string }> };
        return response({ results: sent.items.map((item) => ({ item_id: item.item_id, accepted: false, reason: 'invalid_record' })) });
      }
      return response({ changes: [], cursor: 0 });
    };
    const engine = new SyncEngine(database, fakeFetch);
    await engine.syncNow();
    const pending = await listPendingOutbox(database);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ entity_id: entry.id, attempts: 1, last_error: 'invalid_record' });
    expect(Date.parse(pending[0].next_attempt_at!) - Date.now()).toBeGreaterThan(4_000);
  });

  it('keeps all local changes when the network request fails', async () => {
    const database = makeDatabase();
    const entries = new EntryRepository(database);
    await entries.save({ type: 'money_out', amount_kes: 75, date: '2026-11-28' });
    await database.settings.put({ key: 'account_owner_id', value: 'owner' });
    const engine = new SyncEngine(database, async (input) => {
      if (String(input) === '/api/auth/me') return response({ user: { id: 'owner', owner_id: 'owner' } });
      throw new TypeError('network is offline');
    });
    await engine.syncNow();
    expect(await database.entries.count()).toBe(1);
    expect((await listPendingOutbox(database))[0]).toMatchObject({ attempts: 1, last_error: 'waiting_for_internet' });
  });
});
