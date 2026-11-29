import { AppError } from '../src/errors.js';
import type {
  ApplyResult, CreateHelperInput, CreateOwnerInput, FarmSummary, PullChange,
  PublicUser, Store, SyncEntity, UserRecord, ValidatedChange
} from '../src/types.js';

export class MemoryStore implements Store {
  readonly users = new Map<string, UserRecord>();
  readonly farms = new Map<string, FarmSummary>();
  readonly records = new Map<string, Map<string, { entity: SyncEntity; record: Record<string, unknown>; seq: number }>>();
  private sequence = 0;

  async findUserByContact(contact: string) { return [...this.users.values()].find((user) => user.contact === contact); }
  async findUserById(id: string) { return this.users.get(id); }

  async createOwner(input: CreateOwnerInput) {
    if (await this.findUserByContact(input.contact)) throw new AppError(409, 'contact_in_use');
    const user: UserRecord = {
      id: input.id, name: input.name, contact: input.contact, password_hash: input.password_hash,
      role: 'owner', owner_id: input.id, language: input.language, token_version: 0
    };
    this.users.set(user.id, user);
    this.farms.set(user.id, { ...input.farm, location: null, phone: null });
    return user;
  }

  async createHelper(input: CreateHelperInput) {
    if (await this.findUserByContact(input.contact)) throw new AppError(409, 'contact_in_use');
    const user: UserRecord = {
      id: input.id, name: input.name, contact: input.contact, password_hash: input.password_hash,
      role: 'helper', owner_id: input.owner_id, language: input.language, token_version: 0
    };
    this.users.set(user.id, user);
    return user;
  }

  async revokeUserTokens(id: string) {
    const user = this.users.get(id);
    if (user) this.users.set(id, { ...user, token_version: user.token_version + 1 });
  }

  async listHelpers(ownerId: string): Promise<PublicUser[]> {
    return [...this.users.values()].filter((user) => user.role === 'helper' && user.owner_id === ownerId).map(({ id, name, contact, role, owner_id, language }) => ({ id, name, contact, role, owner_id, language }));
  }

  async getFarm(ownerId: string) { return this.farms.get(ownerId); }

  async applyChange(ownerId: string, change: ValidatedChange, allowUpdate: boolean): Promise<ApplyResult> {
    for (const [otherOwner, items] of this.records) {
      if (otherOwner !== ownerId && items.has(change.entity_id)) throw new AppError(403, 'not_allowed');
    }
    let items = this.records.get(ownerId);
    if (!items) { items = new Map(); this.records.set(ownerId, items); }
    const existing = items.get(change.entity_id);
    if (existing) {
      const oldTime = new Date(String(existing.record.updated_at)).getTime();
      const newTime = new Date(change.payload.updated_at).getTime();
      if (!allowUpdate && newTime > oldTime) throw new AppError(403, 'not_allowed');
      if (newTime <= oldTime && !(change.operation === 'delete' && !existing.record.deleted_at)) {
        return { server_seq: existing.seq, changed: false };
      }
    }
    this.sequence += 1;
    const record = {
      ...change.payload,
      id: change.entity_id,
      owner_id: ownerId,
      created_at: existing?.record.created_at ?? change.payload.created_at ?? new Date().toISOString(),
      updated_at: change.payload.updated_at,
      deleted_at: change.operation === 'delete' ? change.payload.deleted_at ?? change.payload.updated_at : change.payload.deleted_at ?? null,
      server_seq: this.sequence
    };
    items.set(change.entity_id, { entity: change.entity, record, seq: this.sequence });
    return { server_seq: this.sequence, changed: true };
  }

  async pullChanges(ownerId: string, since: number, limit: number) {
    const updates = [...(this.records.get(ownerId)?.values() ?? [])]
      .filter((item) => item.seq > since).sort((a, b) => a.seq - b.seq).slice(0, limit);
    const changes: PullChange[] = updates.map((item) => ({ entity: item.entity, record: item.record, server_seq: item.seq }));
    const cursor = changes.length === limit ? changes[changes.length - 1].server_seq : Math.max(since, this.sequence);
    return { changes, cursor };
  }
}
