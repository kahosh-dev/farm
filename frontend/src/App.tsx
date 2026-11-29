import { useCallback, useEffect, useRef, useState } from 'react';
import type { EntryType } from '@shamba/shared';
import { AppIcon, type IconName } from './components/AppIcon';
import { BackupPanel } from './components/BackupPanel';
import { InstallPrompt } from './components/InstallPrompt';
import { AccountPanel } from './components/AccountPanel';
import { useAccountRole, type AccountRole } from './auth/useAccountRole';
import { useFarmRecords } from './db/useFarmRecords';
import { EntryRepository } from './db/repositories';
import type { EntryRecord } from './db/localDb';
import { farmDb } from './db/localDb';
import { useLanguage } from './i18n/useLanguage';
import { useSyncStatus } from './sync/useSyncStatus';
import { usePwa } from './pwa/usePwa';
import { AnimalsScreen, EntryForm, MoneyScreen, TodayScreen } from './screens/Workflows';
import { ReportsScreen } from './screens/Reports';
import { Onboarding } from './screens/Onboarding';

type Section = 'today' | 'animals' | 'money' | 'reports';
type UndoAction = { label: string; undo: () => Promise<void> };
const navItems: { id: Section; icon: IconName; key: 'today' | 'animals' | 'money' | 'reports' }[] = [
  { id: 'today', icon: 'chicken', key: 'today' }, { id: 'animals', icon: 'cow', key: 'animals' },
  { id: 'money', icon: 'wallet', key: 'money' }, { id: 'reports', icon: 'analytics', key: 'reports' }
];

export default function App() {
  const { language, setLanguage, t } = useLanguage();
  const { online, pending } = useSyncStatus();
  const { offlineState, installAvailable, installed, install } = usePwa();
  const { farm, groups, entries, ready } = useFarmRecords();
  const storedAccountRole = useAccountRole();
  const [accountRoleOverride, setAccountRoleOverride] = useState<AccountRole>();
  const accountRole = accountRoleOverride ?? storedAccountRole;
  const [statusOpen, setStatusOpen] = useState(false);
  const [section, setSection] = useState<Section>('today');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [entryType, setEntryType] = useState<EntryType>();
  const [undoAction, setUndoAction] = useState<UndoAction>();
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState(false);
  const [setupComplete, setSetupComplete] = useState(false);
  const [setupChecked, setSetupChecked] = useState(false);
  const undoTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => { if (undoTimer.current !== undefined) window.clearTimeout(undoTimer.current); }, []);
  useEffect(() => {
    if (!ready || setupChecked) return;
    let active = true;
    void farmDb.settings.get('onboarding_complete').then((setting) => {
      if (active) { setSetupComplete(setting?.value === true || Boolean(farm)); setSetupChecked(true); }
    }).catch(() => { if (active) setSetupChecked(true); });
    return () => { active = false; };
  }, [ready, setupChecked, farm]);
  const announceUndo = (label: string, undo: () => Promise<void>) => {
    if (undoTimer.current !== undefined) window.clearTimeout(undoTimer.current);
    setUndoAction({ label, undo }); setUndoError(false);
    undoTimer.current = window.setTimeout(() => setUndoAction(undefined), 10_000);
  };
  const completeSetup = useCallback((role?: AccountRole) => { if (role) setAccountRoleOverride(role); setSetupComplete(true); }, []);
  const undoSave = async () => {
    if (!undoAction || undoBusy) return;
    setUndoBusy(true);
    try {
      await undoAction.undo(); setUndoAction(undefined);
      if (undoTimer.current !== undefined) window.clearTimeout(undoTimer.current);
    } catch { setUndoError(true); }
    finally { setUndoBusy(false); }
  };

  if (!ready || !setupChecked) return <main className="loading-screen" aria-live="polite">{t('loading')}</main>;
  if (!setupComplete) return <Onboarding language={language} setLanguage={setLanguage} t={t} existingFarm={farm} groups={groups} entries={entries} onComplete={completeSetup} onUndo={announceUndo} installed={installed} installAvailable={installAvailable} onInstall={() => void install()} />;

  const actions = <>
    <header className="topbar">
      <a className="brand" href="#today" onClick={(event) => { event.preventDefault(); setSection('today'); }} aria-label={t('appName')}><span className="brand-mark" aria-hidden="true">S</span><span>{farm?.name || t('appName')}</span></a>
      <div className="topbar-actions">
        <button className="language-toggle" onClick={() => setLanguage(language === 'en' ? 'sw' : 'en')} aria-label={`${t('language')}: ${language === 'en' ? t('english') : t('swahili')}`}>{language === 'en' ? 'EN' : 'SW'}</button>
        <button className="menu-button" onClick={() => setSettingsOpen((open) => !open)} aria-label={t('menu')} aria-expanded={settingsOpen}><span aria-hidden="true">☰</span></button>
      </div>
    </header>
    <button className={`sync-status ${pending === 0 && online ? 'status-complete' : ''}`} onClick={() => setStatusOpen((open) => !open)} aria-expanded={statusOpen} aria-label={`${pending > 0 ? t('waitingInternet') : online ? t('statusSaved') : t('statusSavedPhone')}. ${t('syncExplanation')}`}>
      {pending === 0 && online ? <span className="status-check" aria-hidden="true">✓</span> : <span className="status-dot" aria-hidden="true" />}
      <span>{pending > 0 ? `${t('waitingInternet')} (${pending})` : online ? t('statusSaved') : t('statusSavedPhone')}</span>
    </button>
    {statusOpen && <section className="status-explanation" aria-label={t('statusSavedPhone')}><div><p>{t('syncExplanation')}</p><p className="offline-readiness">{t(offlineState === 'ready' ? 'offlineAppReady' : offlineState === 'unavailable' ? 'offlineAppUnavailable' : 'offlineAppPreparing')}</p></div><button onClick={() => setStatusOpen(false)}>{t('close')}</button></section>}
    {settingsOpen && <section className="settings-popover" aria-label={t('settings')}>
      <div className="settings-title"><span aria-hidden="true">⚙️</span><strong>{t('settings')}</strong></div><p>{t('settingsHint')}</p>
      <div className="settings-languages"><button className={language === 'en' ? 'selected' : ''} onClick={() => setLanguage('en')}>🇬🇧 {t('english')}</button><button className={language === 'sw' ? 'selected' : ''} onClick={() => setLanguage('sw')}>🇰🇪 {t('swahili')}</button></div>
      <AccountPanel t={t} language={language} farm={farm} groups={groups} entries={entries} onConnected={setAccountRoleOverride} />
      <InstallPrompt t={t} installed={installed} installAvailable={installAvailable} onInstall={() => void install()} />
      <BackupPanel t={t} />
    </section>}
  </>;
  const addEntry = (type?: EntryType) => { setEntryType(type ?? 'eggs'); };

  return <div className="app-shell">
    {actions}
    <main className="main-content">
      {section === 'today' && <TodayScreen t={t} groups={groups} entries={entries} onAdd={addEntry} />}
      {section === 'animals' && <AnimalsScreen t={t} groups={groups} entries={entries} language={language} onUndo={announceUndo} canManageGroups={accountRole !== 'helper'} />}
      {section === 'money' && <MoneyScreen t={t} entries={entries} onAdd={addEntry} />}
      {section === 'reports' && <ReportsScreen t={t} entries={entries} groups={groups} language={language} />}
    </main>
    {undoAction && <div className="undo-toast" role="status"><span>{undoError ? t('entryNotSaved') : undoAction.label}</span><button onClick={() => void undoSave()} disabled={undoBusy}>{undoBusy ? t('saving') : t('undo')}</button></div>}
    <nav className="bottom-nav" aria-label={t('mainNavigation')}>
      {navItems.map((item) => <button key={item.id} className={`nav-item ${section === item.id ? 'current' : ''}`} onClick={() => { setSection(item.id); setSettingsOpen(false); }} aria-current={section === item.id ? 'page' : undefined}>
        <AppIcon name={item.icon} label="" aria-hidden="true" /><span>{t(item.key)}</span>
      </button>)}
    </nav>
    {entryType && <div className="sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEntryType(undefined); }}><EntryForm t={t} groups={groups} initialType={entryType} onCancel={() => setEntryType(undefined)} onSaved={(saved: EntryRecord) => { setEntryType(undefined); if (accountRole !== 'helper') announceUndo(t('entrySaved'), async () => { await new EntryRepository().remove(saved.id); }); }} /></div>}
  </div>;
}
