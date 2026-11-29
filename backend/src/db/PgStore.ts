import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.js';
import type {
  ApplyResult, CreateHelperInput, CreateOwnerInput, FarmSummary, PullChange,
  Store, SyncEntity, UserRecord, ValidatedChange, PublicUser
} from '../types.js';

const tableByEntity: Record<SyncEntity, string> = {
  farm: 'farms', groups: '"groups"', entries: 'entries'
};
const fieldsByEntity: Record<SyncEntity, string[]> = {
  farm: ['name', 'location', 'phone'],
  groups: ['name', 'species', 'kind', 'start_count', 'start_date', 'birth_or_hatch_date', 'notes'],
  entries: ['group_id', 'type', 'quantity', 'unit', 'amount_kes', 'date', 'note', 'category', 'reason', 'feed_type', 'vaccine_name', 'next_due_date', 'sold_to', 'source_entry_id']
};
const asPublicUser = (row: UserRecord): PublicUser => ({
  id: row.id, name: row.name, contact: row.contact, role: row.role,
  owner_id: row.owner_id, language: row.language
});

export class PgStore implements Store {
  constructor(private readonly pool: Pool) {}

  async findUserByContact(contact: string): Promise<UserRecord | undefined> {
    const result = await this.pool.query<UserRecord>('SELECT * FROM users WHERE contact = $1 AND deleted_at IS NULL', [contact]);
    return result.rows[0];
  }

  async findUserById(id: string): Promise<UserRecord | undefined> {
    const result = await this.pool.query<UserRecord>('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [id]);
    return result.rows[0];
  }

  async createOwner(input: CreateOwnerInput): Promise<UserRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const userResult = await client.query<UserRecord>(
        `INSERT INTO users (id, name, contact, password_hash, role, owner_id, language)
         VALUES ($1, $2, $3, $4, 'owner', $1, $5) RETURNING *`,
        [input.id, input.name, input.contact, input.password_hash, input.language]
      );
      await client.query(
        `INSERT INTO farms (id, owner_id, name) VALUES ($1, $2, $3)`,
        [input.farm.id, input.id, input.farm.name]
      );
      await client.query('COMMIT');
      return userResult.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      if (isUniqueViolation(error)) throw new AppError(409, 'contact_in_use');
      throw error;
    } finally {
      client.release();
    }
  }

  async createHelper(input: CreateHelperInput): Promise<UserRecord> {
    try {
      const result = await this.pool.query<UserRecord>(
        `INSERT INTO users (id, name, contact, password_hash, role, owner_id, language)
         SELECT $1, $2, $3, $4, 'helper', $5, $6
         WHERE EXISTS (SELECT 1 FROM users WHERE id = $5 AND role = 'owner')
         RETURNING *`,
        [input.id, input.name, input.contact, input.password_hash, input.owner_id, input.language]
      );
      if (!result.rows[0]) throw new AppError(403, 'not_allowed');
      return result.rows[0];
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError(409, 'contact_in_use');
      throw error;
    }
  }

  async revokeUserTokens(id: string): Promise<void> {
    await this.pool.query("UPDATE users SET token_version = token_version + 1, updated_at = NOW(), server_seq = nextval('server_seq') WHERE id = $1", [id]);
  }

  async listHelpers(ownerId: string): Promise<PublicUser[]> {
    const result = await this.pool.query<UserRecord>(
      `SELECT * FROM users WHERE owner_id = $1 AND role = 'helper' ORDER BY created_at`, [ownerId]
    );
    return result.rows.map(asPublicUser);
  }

  async getFarm(ownerId: string): Promise<FarmSummary | undefined> {
    const result = await this.pool.query<FarmSummary>(
      'SELECT id, name, location, phone FROM farms WHERE owner_id = $1 AND deleted_at IS NULL LIMIT 1', [ownerId]
    );
    return result.rows[0];
  }

  async applyChange(ownerId: string, change: ValidatedChange, allowUpdate: boolean): Promise<ApplyResult> {
    const { entity, entity_id: id, payload, operation } = change;
    if (entity === 'entries' && typeof payload.group_id === 'string') {
      const group = await this.pool.query('SELECT id FROM "groups" WHERE id = $1 AND owner_id = $2', [payload.group_id, ownerId]);
      if (!group.rowCount) throw new AppError(404, 'group_not_found');
    }

    const table = tableByEntity[entity];
    const dataFields = fieldsByEntity[entity];
    const columns = ['id', 'owner_id', 'created_at', 'updated_at', 'deleted_at', ...dataFields, 'server_seq'];
    const values: unknown[] = [
      id, ownerId, payload.created_at ?? new Date().toISOString(), payload.updated_at,
      operation === 'delete' ? payload.deleted_at ?? payload.updated_at : payload.deleted_at ?? null,
      ...dataFields.map((field) => payload[field] ?? null)
    ];
    const placeholders = values.map((_, index) => `$${index + 1}`);
    placeholders.push("nextval('server_seq')");
    const mutableColumns = ['updated_at', 'deleted_at', ...dataFields, 'server_seq'];
    const assignments = mutableColumns.map((column) => `${column} = EXCLUDED.${column}`).join(', ');
    const upsert = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})
      ON CONFLICT (id) DO UPDATE SET ${assignments}
      WHERE ${table}.owner_id = EXCLUDED.owner_id AND $${values.length + 1}::boolean AND (
        ${table}.updated_at < EXCLUDED.updated_at OR
        (${table}.updated_at = EXCLUDED.updated_at AND ${table}.deleted_at IS NULL AND EXCLUDED.deleted_at IS NOT NULL)
      )
      RETURNING server_seq`;
    const result = await this.pool.query<{ server_seq: string | number }>(upsert, [...values, allowUpdate]);
    if (result.rows[0]) return { server_seq: Number(result.rows[0].server_seq), changed: true };

    const existing = await this.pool.query<{ owner_id: string; updated_at: Date; server_seq: string | number }>(
      `SELECT owner_id, updated_at, server_seq FROM ${table} WHERE id = $1`, [id]
    );
    const current = existing.rows[0];
    if (current && current.owner_id !== ownerId) throw new AppError(403, 'not_allowed');
    if (!current) throw new AppError(409, 'record_conflict');
    if (!allowUpdate && new Date(change.payload.updated_at).getTime() > new Date(current.updated_at).getTime()) {
      throw new AppError(403, 'not_allowed');
    }
    return { server_seq: Number(current.server_seq), changed: false };
  }

  async pullChanges(ownerId: string, since: number, limit: number): Promise<{ changes: PullChange[]; cursor: number }> {
    const result = await this.pool.query<{ entity: SyncEntity; record: Record<string, unknown>; server_seq: string | number }>(
      `SELECT entity, record, server_seq FROM (
         SELECT 'farm'::text AS entity, to_jsonb(f) AS record, f.server_seq FROM farms f WHERE f.owner_id = $1 AND f.server_seq > $2
         UNION ALL
         SELECT 'groups'::text AS entity, to_jsonb(g) AS record, g.server_seq FROM "groups" g WHERE g.owner_id = $1 AND g.server_seq > $2
         UNION ALL
         SELECT 'entries'::text AS entity, to_jsonb(e) AS record, e.server_seq FROM entries e WHERE e.owner_id = $1 AND e.server_seq > $2
       ) AS updates ORDER BY server_seq ASC LIMIT $3`,
      [ownerId, since, limit]
    );
    let cursor = since;
    const changes = result.rows.map((row) => {
      const serverSeq = Number(row.server_seq);
      cursor = Math.max(cursor, serverSeq);
      return { entity: row.entity, record: row.record, server_seq: serverSeq };
    });
    if (changes.length < limit) {
      const sequence = await this.pool.query<{ last_value: string | number; is_called: boolean }>("SELECT last_value, is_called FROM server_seq");
      if (sequence.rows[0]?.is_called) cursor = Math.max(cursor, Number(sequence.rows[0].last_value));
    }
    return { changes, cursor };
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505';
}

export function createFarmId(): string {
  return randomUUID();
}

export type PgClientLike = PoolClient;
