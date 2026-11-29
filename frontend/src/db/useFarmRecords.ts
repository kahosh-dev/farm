import { useEffect, useState } from 'react';
import { liveQuery, type Subscription } from 'dexie';
import { farmDb, type EntryRecord, type FarmRecord, type GroupRecord } from './localDb';

export function useFarmRecords() {
  const [farm, setFarm] = useState<FarmRecord>();
  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [entries, setEntries] = useState<EntryRecord[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const observable = liveQuery(async () => {
      const [farms, allGroups, allEntries] = await Promise.all([
        farmDb.farms.toArray(), farmDb.groups.toArray(), farmDb.entries.toArray()
      ]);
      return {
        farm: farms.find((item) => item.deleted_at == null),
        groups: allGroups.filter((item) => item.deleted_at == null).sort((a, b) => a.name.localeCompare(b.name)),
        entries: allEntries.filter((item) => item.deleted_at == null)
          .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
      };
    });
    const subscription: Subscription = observable.subscribe({
      next: (records) => { setFarm(records.farm); setGroups(records.groups); setEntries(records.entries); setReady(true); },
      error: () => setReady(true)
    });
    return () => subscription.unsubscribe();
  }, []);

  return { farm, groups, entries, ready };
}
