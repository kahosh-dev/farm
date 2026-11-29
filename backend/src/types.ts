export type UserRole = 'owner' | 'helper';
export type UserLanguage = 'en' | 'sw';
export type SyncEntity = 'farm' | 'groups' | 'entries';
export type SyncOperation = 'upsert' | 'delete';

export interface UserRecord {
  id: string;
  name: string;
  contact: string;
  password_hash: string;
  role: UserRole;
  owner_id: string;
  language: UserLanguage;
  token_version: number;
}

export interface PublicUser {
  id: string;
  name: string;
  contact: string;
  role: UserRole;
  owner_id: string;
  language: UserLanguage;
}

export interface SyncEnvelope {
  item_id: string;
  entity: SyncEntity;
  entity_id: string;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  created_at?: string;
}

export interface ValidatedChange extends SyncEnvelope {
  payload: Record<string, unknown> & { id: string; updated_at: string };
}

export interface PullChange {
  entity: SyncEntity;
  record: Record<string, unknown>;
  server_seq: number;
}

export interface ApplyResult {
  server_seq: number;
  changed: boolean;
}

export interface CreateOwnerInput {
  id: string;
  name: string;
  contact: string;
  password_hash: string;
  language: UserLanguage;
  farm: { id: string; name: string };
}

export interface CreateHelperInput {
  id: string;
  name: string;
  contact: string;
  password_hash: string;
  language: UserLanguage;
  owner_id: string;
}

export interface FarmSummary {
  id: string;
  name: string;
  location: string | null;
  phone: string | null;
}

export interface Store {
  findUserByContact(contact: string): Promise<UserRecord | undefined>;
  findUserById(id: string): Promise<UserRecord | undefined>;
  createOwner(input: CreateOwnerInput): Promise<UserRecord>;
  createHelper(input: CreateHelperInput): Promise<UserRecord>;
  revokeUserTokens(id: string): Promise<void>;
  listHelpers(ownerId: string): Promise<PublicUser[]>;
  getFarm(ownerId: string): Promise<FarmSummary | undefined>;
  applyChange(ownerId: string, change: ValidatedChange, allowUpdate: boolean): Promise<ApplyResult>;
  pullChanges(ownerId: string, since: number, limit: number): Promise<{ changes: PullChange[]; cursor: number }>;
}
