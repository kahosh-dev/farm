import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { UserRecord } from '../src/types.js';
import { MemoryStore } from './memoryStore.js';

const secret = 'test-secret-that-is-long-enough-for-jwt-signing';
const groupId = '45d5a23b-c2fc-4e58-a873-a714fb5dfd8f';
const outboxId = '8c5a73cb-d809-484d-990f-a0d2c907ca6e';
const updatedAt = '2026-11-28T10:00:00.000Z';

let store: MemoryStore;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  store = new MemoryStore();
  app = createApp(store, { jwtSecret: secret, nodeEnv: 'test' });
});

async function register(contact: string, farmName: string) {
  const response = await request(app).post('/api/auth/register').send({
    name: 'Farm owner', contact, password: 'safe-password-123', farmName, language: 'en'
  });
  expect(response.status).toBe(201);
  return { cookie: response.headers['set-cookie'][0] as string, user: response.body.user as UserRecord };
}

function groupOutbox(itemId = outboxId, id = groupId) {
  return {
    item_id: itemId,
    entity: 'groups',
    entity_id: id,
    operation: 'upsert',
    payload: {
      id, name: 'Layers', species: 'chicken', kind: 'layers', start_count: 12,
      start_date: '2026-11-01', updated_at: updatedAt
    }
  };
}

describe('farm API', () => {
  it('registers an owner, creates their farm, and returns a secure session cookie', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Amina', contact: 'amina@example.test', password: 'a-good-password', farmName: 'Green Farm', language: 'sw'
    });
    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({ name: 'Amina', role: 'owner', language: 'sw' });
    expect(response.body.farm).toMatchObject({ name: 'Green Farm' });
    expect(response.body.user.password_hash).toBeUndefined();
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
  });

  it('accepts a repeated sync item idempotently and returns the existing sequence', async () => {
    const { cookie } = await register('owner@example.test', 'Green Farm');
    const body = { items: [groupOutbox()] };
    const first = await request(app).post('/api/sync/push').set('Cookie', cookie).send(body);
    const replay = await request(app).post('/api/sync/push').set('Cookie', cookie).send(body);
    expect(first.status).toBe(200);
    expect(first.body.results[0]).toMatchObject({ accepted: true, server_seq: 1 });
    expect(replay.body.results[0]).toEqual(first.body.results[0]);
    expect((await request(app).get('/api/sync/pull').set('Cookie', cookie).query({ since: 0 })).body.changes).toHaveLength(1);
  });

  it('keeps rejected items separate and prevents another owner from overwriting a record', async () => {
    const { cookie: firstCookie } = await register('first@example.test', 'First farm');
    const { cookie: secondCookie } = await register('second@example.test', 'Second farm');
    await request(app).post('/api/sync/push').set('Cookie', firstCookie).send({ items: [groupOutbox()] });

    const result = await request(app).post('/api/sync/push').set('Cookie', secondCookie).send({
      items: [{ ...groupOutbox('11111111-1111-4111-8111-111111111111'), payload: { ...groupOutbox().payload, name: 'Changed by someone else' } }, groupOutbox('22222222-2222-4222-8222-222222222222', 'ea8630d9-bb80-47dc-bc38-a95c5b023dc9')]
    });
    expect(result.body.results[0]).toMatchObject({ accepted: false, reason: 'not_allowed' });
    expect(result.body.results[1]).toMatchObject({ accepted: true });
    const secondOwnerRecords = await request(app).get('/api/sync/pull').set('Cookie', secondCookie).query({ since: 0 });
    expect(secondOwnerRecords.body.changes).toHaveLength(1);
    expect(secondOwnerRecords.body.changes[0].record.name).toBe('Layers');
  });

  it('allows a helper to read the farm but only the owner to manage helpers', async () => {
    const { cookie, user } = await register('owner3@example.test', 'Helper farm');
    const helper: UserRecord = {
      id: 'd02e164f-c9e1-4b47-8227-07827d47c0f8', name: 'Helper', contact: 'helper@example.test',
      password_hash: await bcrypt.hash('helper-password', 4), role: 'helper', owner_id: user.id,
      language: 'en', token_version: 0
    };
    store.users.set(helper.id, helper);
    const helperLogin = await request(app).post('/api/auth/login').send({ contact: helper.contact, password: 'helper-password' });
    const helperCookie = helperLogin.headers['set-cookie'][0] as string;
    expect((await request(app).get('/api/auth/me').set('Cookie', helperCookie)).status).toBe(200);
    expect((await request(app).get('/api/auth/helpers').set('Cookie', helperCookie)).status).toBe(403);
    expect((await request(app).get('/api/auth/helpers').set('Cookie', cookie)).status).toBe(200);

    const helperGroupChange = await request(app).post('/api/sync/push').set('Cookie', helperCookie).send({ items: [groupOutbox()] });
    expect(helperGroupChange.body.results[0]).toMatchObject({ accepted: false, reason: 'not_allowed' });
    const entryId = '91cb796a-4ac6-470a-a7ce-7a408a63b6a3';
    const entryItem = {
      item_id: 'c1d36e78-a5a7-4b40-83f0-17fc2e23a851', entity: 'entries', entity_id: entryId, operation: 'upsert',
      payload: { id: entryId, type: 'money_in', date: '2026-11-28', amount_kes: 100, updated_at: updatedAt }
    };
    const firstEntry = await request(app).post('/api/sync/push').set('Cookie', helperCookie).send({ items: [entryItem] });
    expect(firstEntry.body.results[0]).toMatchObject({ accepted: true });
    const changedEntry = {
      ...entryItem,
      item_id: '35435a4f-37d2-4231-89cc-181aa333e738',
      payload: { ...entryItem.payload, amount_kes: 200, updated_at: '2026-11-28T11:00:00.000Z' }
    };
    const attemptedEdit = await request(app).post('/api/sync/push').set('Cookie', helperCookie).send({ items: [changedEntry] });
    expect(attemptedEdit.body.results[0]).toMatchObject({ accepted: false, reason: 'not_allowed' });
  });

  it('does not allow requests without a session and checks API health', async () => {
    expect((await request(app).get('/api/health')).body.status).toBe('ok');
    expect((await request(app).get('/api/sync/pull')).body.code).toBe('sign_in_required');
  });
});
