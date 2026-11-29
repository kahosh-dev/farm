import { useEffect, useState } from 'react';
import { liveQuery, type Subscription } from 'dexie';
import { farmDb } from '../db/localDb';

export function useSyncStatus() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const onlineHandler = () => setOnline(true);
    const offlineHandler = () => setOnline(false);
    window.addEventListener('online', onlineHandler);
    window.addEventListener('offline', offlineHandler);
    let subscription: Subscription | undefined;
    subscription = liveQuery(() => farmDb.outbox.count()).subscribe({
      next: setPending,
      error: () => undefined
    });
    return () => {
      window.removeEventListener('online', onlineHandler);
      window.removeEventListener('offline', offlineHandler);
      subscription?.unsubscribe();
    };
  }, []);

  return { online, pending };
}
