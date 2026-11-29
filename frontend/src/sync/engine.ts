import { liveQuery, type Subscription } from 'dexie';
import { farmDb, type EntryRecord, type FarmDatabase, type FarmRecord, type GroupRecord, type OutboxItem, type SyncEntity } from '../db/localDb';

const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 5 * 60_000, 15 * 60_000] as const;
const BATCH_SIZE = 100;
const PULL_LIMIT = 500;
const MAX_PULL_PAGES = 10;
const PERIODIC_SYNC_MS = 60_000;
const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

type EntityRecord = FarmRecord | GroupRecord | EntryRecord;
type PushResult = { item_id: string | null; accepted: boolean; reason?: string; server_seq?: number };
type PullChange = { entity: SyncEntity; record: Record<string, unknown>; server_seq: number };

function retryAt(item: OutboxItem, now: number): string {
  const delay = RETRY_DELAYS_MS[Math.min(item.attempts, RETRY_DELAYS_MS.length - 1)];
  return new Date(now + delay).toISOString();
}

function isEntity(value: unknown): value is SyncEntity {
  return value === 'farm' || value === 'groups' || value === 'entries';
}

export class SyncEngine {
  private inFlight?: Promise<void>;
  private rerunRequested = false;
  private started = false;
  private kickTimer?: number;
  private retryTimer?: number;
  private periodicTimer?: number;
  private outboxSubscription?: Subscription;
  private readonly listener = () => this.requestSync();
  private readonly fetcher: typeof fetch;

  constructor(private readonly database: FarmDatabase = farmDb, fetcher?: typeof fetch) {
    this.fetcher = fetcher ?? ((input, init) => globalThis.fetch(input, init));
  }

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    void navigator.storage?.persist?.().catch(() => undefined);
    window.addEventListener('online', this.listener);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.periodicTimer = window.setInterval(this.listener, PERIODIC_SYNC_MS);
    this.outboxSubscription = liveQuery(() => this.database.outbox.count()).subscribe({
      next: (count) => { if (count > 0 && isOnline()) this.requestSync(); },
      error: () => undefined
    });
    this.requestSync();
  }

  stop(): void {
    if (!this.started || typeof window === 'undefined') return;
    this.started = false;
    window.removeEventListener('online', this.listener);
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.periodicTimer) window.clearInterval(this.periodicTimer);
    if (this.kickTimer) window.clearTimeout(this.kickTimer);
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.outboxSubscription?.unsubscribe();
  }

  requestSync(): void {
    if (!this.started || !isOnline()) return;
    if (this.inFlight) {
      this.rerunRequested = true;
      return;
    }
    if (this.kickTimer) window.clearTimeout(this.kickTimer);
    this.kickTimer = window.setTimeout(() => {
      this.kickTimer = undefined;
      void this.syncNow();
    }, 80);
  }

  async syncNow(): Promise<void> {
    if (!isOnline()) return;
    if (this.inFlight) {
      this.rerunRequested = true;
      return this.inFlight;
    }
    this.inFlight = this.performSync().finally(() => {
      this.inFlight = undefined;
      if (this.rerunRequested) {
        this.rerunRequested = false;
        this.requestSync();
      }
    });
    return this.inFlight;
  }

  private readonly onVisibility = () => {
    if (document.visibilityState === 'visible') this.requestSync();
  };

  private async performSync(): Promise<void> {
    try {
      const session = await this.fetcher('/api/auth/me', { credentials: 'include', headers: { Accept: 'application/json' } });
      if (!session.ok) return;
      const data = await session.json() as { user?: { owner_id?: unknown } };
      const linkedOwner = await this.database.settings.get('account_owner_id');
      if (typeof data.user?.owner_id !== 'string' || linkedOwner?.value !== data.user.owner_id) return;
      await this.pushReadyItems();
      await this.pullPages();
    } catch {
      // The local database remains the source of truth; a later online/foreground tick retries quietly.
    } finally {
      await this.scheduleNextRetry();
    }
  }

  private async pushReadyItems(): Promise<void> {
    const now = Date.now();
    const items = (await this.database.outbox.orderBy('created_at').toArray())
      .filter((item) => !item.next_attempt_at || Date.parse(item.next_attempt_at) <= now)
      .slice(0, BATCH_SIZE);
    if (items.length === 0) return;

    let response: Response;
    try {
      response = await this.fetcher('/api/sync/push', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ items: items.map(({ id, entity, entity_id, operation, payload, created_at }) => ({
          item_id: id, entity, entity_id, operation, payload, created_at
        })) })
      });
    } catch {
      await this.recordBatchFailure(items, 'waiting_for_internet');
      return;
    }
    if (!response.ok) {
      if (response.status !== 401) await this.recordBatchFailure(items, 'server_unavailable');
      return;
    }
    const data = await response.json() as { results?: PushResult[] };
    const results = new Map((data.results ?? []).filter((result) => typeof result.item_id === 'string').map((result) => [result.item_id as string, result]));
    await this.database.transaction('rw', this.database.farms, this.database.groups, this.database.entries, this.database.outbox, async () => {
      for (const item of items) {
        const result = results.get(item.id);
        if (!result) {
          await this.saveFailure(item, 'no_server_reply');
          continue;
        }
        if (!result.accepted) {
          await this.saveFailure(item, result.reason ?? 'record_not_saved');
          continue;
        }
        await this.database.outbox.delete(item.id);
        if (typeof result.server_seq === 'number') await this.setLocalServerSequence(item, result.server_seq);
      }
    });
  }

  private async recordBatchFailure(items: OutboxItem[], reason: string): Promise<void> {
    await this.database.transaction('rw', this.database.outbox, async () => {
      for (const item of items) await this.saveFailure(item, reason);
    });
  }

  private async saveFailure(item: OutboxItem, reason: string): Promise<void> {
    const current = await this.database.outbox.get(item.id);
    if (!current) return;
    await this.database.outbox.put({
      ...current, attempts: current.attempts + 1, last_error: reason,
      next_attempt_at: retryAt(current, Date.now())
    });
  }

  private async setLocalServerSequence(item: OutboxItem, serverSeq: number): Promise<void> {
    const table = this.tableFor(item.entity);
    const current = await table.get(item.entity_id) as EntityRecord | undefined;
    if (current && (current.server_seq ?? 0) < serverSeq) await table.update(item.entity_id, { server_seq: serverSeq });
  }

  private async pullPages(): Promise<void> {
    for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
      const storedCursor = await this.database.settings.get('server_cursor');
      const since = typeof storedCursor?.value === 'number' ? storedCursor.value : 0;
      const response = await this.fetcher(`/api/sync/pull?since=${encodeURIComponent(String(since))}`, {
        credentials: 'include', headers: { Accept: 'application/json' }
      });
      if (!response.ok) return;
      const data = await response.json() as { changes?: PullChange[]; cursor?: number };
      const changes = Array.isArray(data.changes) ? data.changes.filter((change) => isEntity(change.entity) && typeof change.server_seq === 'number') : [];
      const cursor = typeof data.cursor === 'number' && Number.isFinite(data.cursor) ? Math.max(since, data.cursor) : since;
      await this.applyPullPage(changes, cursor);
      if (changes.length < PULL_LIMIT || cursor <= since) return;
    }
  }

  private async applyPullPage(changes: PullChange[], cursor: number): Promise<void> {
    await this.database.transaction('rw', this.database.farms, this.database.groups, this.database.entries, this.database.outbox, this.database.settings, async () => {
      const queued = await this.database.outbox.toArray();
      const pendingIds = new Set(queued.map((item) => `${item.entity}:${item.entity_id}`));
      for (const change of changes) {
        const id = change.record.id;
        if (typeof id !== 'string' || pendingIds.has(`${change.entity}:${id}`)) continue;
        const table = this.tableFor(change.entity);
        const local = await table.get(id) as EntityRecord | undefined;
        if ((local?.server_seq ?? 0) >= change.server_seq) continue;
        const record = { ...change.record, server_seq: change.server_seq } as unknown as EntityRecord;
        await table.put(record as never);
      }
      await this.database.settings.put({ key: 'server_cursor', value: cursor });
    });
  }

  private tableFor(entity: SyncEntity) {
    if (entity === 'farm') return this.database.farms;
    if (entity === 'groups') return this.database.groups;
    return this.database.entries;
  }

  private async scheduleNextRetry(): Promise<void> {
    if (typeof window === 'undefined') return;
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    const pending = await this.database.outbox.toArray();
    const next = pending.filter((item) => item.next_attempt_at)
      .map((item) => Date.parse(item.next_attempt_at!))
      .reduce<number | undefined>((earliest, time) => earliest === undefined || time < earliest ? time : earliest, undefined);
    if (next === undefined) return;
    const delay = Math.max(0, next - Date.now());
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = undefined;
      this.requestSync();
    }, delay);
  }
}

let sharedEngine: SyncEngine | undefined;
export function startSyncEngine(): SyncEngine {
  sharedEngine ??= new SyncEngine();
  sharedEngine.start();
  return sharedEngine;
}
export function requestSync(): Promise<void> | void {
  return sharedEngine?.syncNow();
}
