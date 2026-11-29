import { useEffect, useState } from 'react';
import { liveQuery, type Subscription } from 'dexie';
import { farmDb } from '../db/localDb';
import type { AccountUser } from './client';

export type AccountRole = AccountUser['role'];

export function useAccountRole(): AccountRole | undefined {
  const [role, setRole] = useState<AccountRole>();
  useEffect(() => {
    const subscription: Subscription = liveQuery(async () => {
      const profile = await farmDb.settings.get('account_profile');
      if (typeof profile?.value !== 'object' || profile.value === null || !('role' in profile.value)) return undefined;
      const storedRole = profile.value.role;
      return storedRole === 'owner' || storedRole === 'helper' ? storedRole : undefined;
    }).subscribe({ next: setRole, error: () => setRole(undefined) });
    return () => subscription.unsubscribe();
  }, []);
  return role;
}
