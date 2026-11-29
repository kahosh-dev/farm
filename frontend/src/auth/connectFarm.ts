import { enqueueChange, farmDb, isoNow, type FarmDatabase, type FarmRecord } from '../db/localDb';
import type { AccountFarm, AccountUser } from './client';

export class AccountLinkError extends Error {
  constructor(public readonly code: 'different_account' | 'helper_has_local_farm_data' | 'farm_unavailable') {
    const messages = {
      different_account: 'This phone is already linked to a different account.',
      helper_has_local_farm_data: 'A helper account cannot upload animal groups from this phone. Use the farm owner account to connect these records.',
      farm_unavailable: 'The account does not have a farm yet. Ask the farm owner for help.'
    };
    super(messages[code]);
    this.name = 'AccountLinkError';
  }
}

export async function saveAccountProfile(user: AccountUser, database: FarmDatabase = farmDb): Promise<void> {
  await database.settings.put({ key: 'account_profile', value: { id: user.id, owner_id: user.owner_id, name: user.name, contact: user.contact, role: user.role, language: user.language } });
}

export async function linkLocalFarmToAccount(
  user: AccountUser,
  remoteFarm: AccountFarm | null,
  database: FarmDatabase = farmDb
): Promise<void> {
  if (!remoteFarm) throw new AccountLinkError('farm_unavailable');
  await database.transaction('rw', database.farms, database.groups, database.entries, database.outbox, database.settings, async () => {
    const binding = await database.settings.get('account_owner_id');
    if (typeof binding?.value === 'string' && binding.value !== user.owner_id) throw new AccountLinkError('different_account');
    const [allFarms, groups, entries] = await Promise.all([
      database.farms.toArray(), database.groups.toArray(), database.entries.toArray()
    ]);
    if (user.role === 'helper' && (groups.length > 0 || entries.length > 0)) {
      throw new AccountLinkError('helper_has_local_farm_data');
    }
    const localFarm = allFarms.find((farm) => farm.deleted_at == null);
    const now = isoNow();
    const shouldUploadLocalFarm = user.role === 'owner' && Boolean(localFarm);
    const linkedFarm: FarmRecord = {
      id: remoteFarm.id,
      owner_id: user.owner_id,
      name: shouldUploadLocalFarm ? localFarm!.name : remoteFarm.name,
      location: shouldUploadLocalFarm ? localFarm!.location : remoteFarm.location ?? undefined,
      phone: shouldUploadLocalFarm ? localFarm!.phone : remoteFarm.phone ?? undefined,
      created_at: shouldUploadLocalFarm ? localFarm!.created_at : now,
      updated_at: shouldUploadLocalFarm ? now : localFarm?.updated_at ?? now,
      deleted_at: null,
      ...(localFarm?.id === remoteFarm.id && localFarm.server_seq !== undefined ? { server_seq: localFarm.server_seq } : {})
    };

    await database.farms.clear();
    await database.farms.put(linkedFarm);
    await database.outbox.where('entity').equals('farm').delete();
    if (shouldUploadLocalFarm) await enqueueChange(database, 'farm', linkedFarm, 'upsert', linkedFarm);

    for (const group of groups) await database.groups.put({ ...group, owner_id: user.owner_id });
    for (const entry of entries) await database.entries.put({ ...entry, owner_id: user.owner_id });
    const queued = await database.outbox.toArray();
    for (const item of queued) {
      if (item.entity === 'groups' || item.entity === 'entries') {
        await database.outbox.put({ ...item, payload: { ...item.payload, owner_id: user.owner_id } });
      }
    }
    await database.settings.put({ key: 'account_owner_id', value: user.owner_id });
    await saveAccountProfile(user, database);
    await database.settings.put({ key: 'onboarding_complete', value: true });
  });
}
