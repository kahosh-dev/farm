import { useCallback, useEffect, useState } from 'react';

type InstallChoice = { outcome: 'accepted' | 'dismissed'; platform: string };
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
}

export function usePwa() {
  const [offlineState, setOfflineState] = useState<'preparing' | 'ready' | 'unavailable'>('preparing');
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent>();
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    let active = true;
    const displayMode = window.matchMedia('(display-mode: standalone)');
    const updateDisplayMode = () => setInstalled(displayMode.matches);
    const beforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const appInstalled = () => { setInstalled(true); setInstallPrompt(undefined); };
    updateDisplayMode();
    displayMode.addEventListener('change', updateDisplayMode);
    window.addEventListener('beforeinstallprompt', beforeInstall);
    window.addEventListener('appinstalled', appInstalled);

    if ('serviceWorker' in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register('/service-worker.js', { scope: '/' })
        .then(() => navigator.serviceWorker.ready)
        .then(() => { if (active) setOfflineState('ready'); })
        .catch(() => { if (active) setOfflineState('unavailable'); });
    } else {
      setOfflineState('unavailable');
    }
    return () => {
      active = false;
      displayMode.removeEventListener('change', updateDisplayMode);
      window.removeEventListener('beforeinstallprompt', beforeInstall);
      window.removeEventListener('appinstalled', appInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setInstallPrompt(undefined);
  }, [installPrompt]);

  return { offlineState, installAvailable: Boolean(installPrompt), installed, install };
}
