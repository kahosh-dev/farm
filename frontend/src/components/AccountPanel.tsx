import { useEffect, useState, type FormEvent } from 'react';
import type { Language } from '@shamba/shared';
import { farmDb, type FarmRecord, type GroupRecord, type EntryRecord } from '../db/localDb';
import { requestSync } from '../sync/engine';
import { AccountApiError, createHelperAccount, getAccountSession, getHelpers, registerAccount, signIn, signOut, type AccountFarm, type AccountSession, type AccountUser } from '../auth/client';
import { AccountLinkError, linkLocalFarmToAccount, saveAccountProfile } from '../auth/connectFarm';
import type { TranslationKey } from '../i18n/translations';

type T = (key: TranslationKey) => string;
type View = 'checking' | 'signed_out' | 'connected' | 'connect' | 'mismatch' | 'offline';
type Props = { t: T; language: Language; farm?: FarmRecord; groups: GroupRecord[]; entries: EntryRecord[]; onConnected?: (role: AccountUser['role']) => void };

export function AccountPanel({ t, language, farm, groups, entries, onConnected }: Props) {
  const [view, setView] = useState<View>('checking');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [account, setAccount] = useState<AccountUser>();
  const [remoteFarm, setRemoteFarm] = useState<AccountFarm>();
  const [pendingSession, setPendingSession] = useState<AccountSession>();
  const [ownerBound, setOwnerBound] = useState<string>();
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [farmName, setFarmName] = useState(farm?.name ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionCheck, setSessionCheck] = useState(0);
  const [helpers, setHelpers] = useState<AccountUser[]>([]);
  const [helperFormOpen, setHelperFormOpen] = useState(false);
  const [helperName, setHelperName] = useState('');
  const [helperContact, setHelperContact] = useState('');
  const [helperPassword, setHelperPassword] = useState('');
  const [helperError, setHelperError] = useState('');
  const [helperNotice, setHelperNotice] = useState('');
  const [createdHelper, setCreatedHelper] = useState<{ user: AccountUser; password: string }>();
  const [showHelperPassword, setShowHelperPassword] = useState(false);
  const [helperBusy, setHelperBusy] = useState(false);
  const hasLocalData = Boolean(farm) || groups.length > 0 || entries.length > 0;

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      const binding = await farmDb.settings.get('account_owner_id');
      const boundId = typeof binding?.value === 'string' ? binding.value : undefined;
      if (active) setOwnerBound(boundId);
      try {
        const session = await getAccountSession();
        if (!active) return;
        setAccount(session.user); setRemoteFarm(session.farm);
        if (boundId && boundId !== session.user.owner_id) setView('mismatch');
        else if (boundId === session.user.owner_id) {
          await saveAccountProfile(session.user);
          if (!active) return;
          setView('connected'); onConnected?.(session.user.role);
        }
        else if (hasLocalData) { setPendingSession(session); setView('connect'); }
        else {
          await linkLocalFarmToAccount(session.user, session.farm);
          if (!active) return;
          setOwnerBound(session.user.owner_id); setView('connected'); void requestSync(); onConnected?.(session.user.role);
        }
      } catch (failure) {
        if (!active) return;
        if (failure instanceof AccountApiError && failure.status === 401) setView('signed_out');
        else { setView('offline'); setError(errorMessage(failure, t)); }
      }
    };
    void restoreSession();
    return () => { active = false; };
  }, [hasLocalData, onConnected, sessionCheck, t]);

  useEffect(() => {
    if (view !== 'connected' || account?.role !== 'owner') return;
    let active = true;
    void getHelpers().then((items) => { if (active) setHelpers(items); }).catch((failure) => {
      if (active) setHelperError(errorMessage(failure, t));
    });
    return () => { active = false; };
  }, [account, t, view]);

  const connect = async (session = pendingSession) => {
    if (!session) return;
    setBusy(true); setError('');
    try {
      await linkLocalFarmToAccount(session.user, session.farm);
      setAccount(session.user); setRemoteFarm(session.farm); setOwnerBound(session.user.owner_id);
      setPendingSession(undefined); setView('connected');
      await requestSync(); onConnected?.(session.user.role);
    } catch (failure) { setError(errorMessage(failure, t)); }
    finally { setBusy(false); }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (mode === 'register') {
        if (ownerBound) { setError(t('accountAlreadyLinked')); return; }
        const session = await registerAccount({ name: name.trim(), contact: contact.trim(), password, farmName: farmName.trim(), language });
        await linkLocalFarmToAccount(session.user, session.farm);
        setAccount(session.user); setRemoteFarm(session.farm); setOwnerBound(session.user.owner_id); setView('connected');
        await requestSync(); onConnected?.(session.user.role);
      } else {
        const session = await signIn(contact.trim(), password);
        setAccount(session.user); setRemoteFarm(session.farm);
        if (ownerBound && ownerBound !== session.user.owner_id) {
          setView('mismatch'); setError(t('accountDifferentFarm'));
        } else if (ownerBound === session.user.owner_id) {
          await saveAccountProfile(session.user);
          setView('connected'); await requestSync(); onConnected?.(session.user.role);
        } else if (hasLocalData) {
          setPendingSession(session); setView('connect');
        } else {
          await linkLocalFarmToAccount(session.user, session.farm);
          setOwnerBound(session.user.owner_id); setView('connected'); await requestSync(); onConnected?.(session.user.role);
        }
      }
    } catch (failure) { setError(errorMessage(failure, t)); }
    finally { setBusy(false); }
  };

  const submitHelper = async (event: FormEvent) => {
    event.preventDefault(); setHelperBusy(true); setHelperError(''); setHelperNotice('');
    try {
      const created = await createHelperAccount({ name: helperName.trim(), contact: helperContact.trim(), password: helperPassword, language });
      setHelpers((current) => [...current.filter((helper) => helper.id !== created.id), created]);
      setCreatedHelper({ user: created, password: helperPassword }); setShowHelperPassword(false);
      setHelperName(''); setHelperContact(''); setHelperPassword(''); setHelperFormOpen(false);
      setHelperNotice(t('helperCreated'));
    } catch (failure) { setHelperError(errorMessage(failure, t)); }
    finally { setHelperBusy(false); }
  };

  const logOut = async () => {
    setBusy(true); setError('');
    try { await signOut(); setAccount(undefined); setRemoteFarm(undefined); setPendingSession(undefined); setView('signed_out'); }
    catch (failure) { setError(errorMessage(failure, t)); }
    finally { setBusy(false); }
  };

  return <section className="account-panel" aria-labelledby="account-title">
    <div className="account-panel-heading"><p className="section-kicker">{t('accountAndSync')}</p><h2 id="account-title">{t('farmAccount')}</h2></div>
    {view === 'checking' && <p className="account-message" aria-live="polite">{t('accountChecking')}</p>}
    {view === 'connected' && account && <div className="account-connected">
      <div><strong>{account.name}</strong><span>{account.contact} · {t(account.role === 'owner' ? 'accountOwner' : 'accountHelper')}</span><small>{remoteFarm?.name ?? farm?.name}</small></div>
      <p role="status">{t('accountConnected')}</p>
      <button className="secondary-button" onClick={() => void logOut()} disabled={busy}>{busy ? t('saving') : t('signOutEverywhere')}</button>
      {account.role === 'owner' && <section className="helper-management" aria-label={t('helperAccounts')}>
        <div><h3>{t('helperAccounts')}</h3><p>{t('helperManagementHint')}</p></div>
        {helpers.length > 0 ? <ul className="helper-list">{helpers.map((helper) => <li key={helper.id}><strong>{helper.name}</strong><span>{helper.contact}</span></li>)}</ul> : <p className="helper-empty">{t('noHelpers')}</p>}
        {helperNotice && <p className="helper-success" role="status">{helperNotice}</p>}
        {createdHelper && <div className="helper-credential">
          <strong>{createdHelper.user.name} · {createdHelper.user.contact}</strong>
          <span>{t('helperInitialPassword')}</span>
          <code>{showHelperPassword ? createdHelper.password : '••••••••'}</code>
          <button type="button" className="text-button" onClick={() => setShowHelperPassword((shown) => !shown)}>{t(showHelperPassword ? 'hidePassword' : 'showPassword')}</button>
        </div>}
        {helperError && <p className="form-error" role="alert">{helperError}</p>}
        {helperFormOpen ? <form className="helper-form" onSubmit={(event) => void submitHelper(event)}>
          <label className="field-label" htmlFor="helper-name">{t('accountName')}</label>
          <input id="helper-name" className="form-input" autoComplete="name" minLength={2} maxLength={80} required value={helperName} onChange={(event) => setHelperName(event.target.value)} />
          <label className="field-label" htmlFor="helper-contact">{t('accountContact')}</label>
          <input id="helper-contact" className="form-input" autoComplete="username" minLength={3} maxLength={120} required value={helperContact} onChange={(event) => setHelperContact(event.target.value)} />
          <label className="field-label" htmlFor="helper-password">{t('accountPassword')}</label>
          <input id="helper-password" className="form-input" type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={helperPassword} onChange={(event) => setHelperPassword(event.target.value)} />
          <div className="helper-form-actions"><button type="button" className="secondary-button" onClick={() => setHelperFormOpen(false)}>{t('close')}</button><button className="primary-button" disabled={helperBusy}>{helperBusy ? t('saving') : t('createHelper')}</button></div>
        </form> : <button className="secondary-button" onClick={() => { setHelperNotice(''); setHelperError(''); setCreatedHelper(undefined); setShowHelperPassword(false); setHelperFormOpen(true); }}>{t('addHelper')}</button>}
      </section>}
    </div>}
    {view === 'connect' && pendingSession && <div className="account-connection-prompt">
      <p>{t('connectLocalRecords')} <strong>{pendingSession.farm.name}</strong></p>
      <p className="account-local-count">{groups.length} {t('animalGroups')} · {entries.length} {t('entries')}</p>
      <button className="primary-button" onClick={() => void connect()} disabled={busy}>{busy ? t('saving') : t('connectFarm')}</button>
      <button className="text-button" onClick={() => void logOut()} disabled={busy}>{t('notNowSignOut')}</button>
    </div>}
    {view === 'mismatch' && <div className="account-warning" role="alert"><p>{t('accountDifferentFarm')}</p><p>{t('accountDifferentFarmHelp')}</p><button className="secondary-button" onClick={() => void logOut()} disabled={busy}>{t('signOutEverywhere')}</button></div>}
    {view === 'offline' && <div className="account-offline-retry"><p className="account-message" role="status">{t('accountCheckFailed')}</p><button className="secondary-button" onClick={() => setSessionCheck((attempt) => attempt + 1)} disabled={busy}>{t('accountRetry')}</button></div>}
    {view === 'signed_out' && <>
      <form className="account-form" onSubmit={(event) => void submit(event)}>
        {mode === 'register' && <>
          <label className="field-label" htmlFor="account-name">{t('accountName')}</label>
          <input id="account-name" className="form-input" autoComplete="name" minLength={2} maxLength={80} required value={name} onChange={(event) => setName(event.target.value)} />
        </>}
        <label className="field-label" htmlFor="account-contact">{t('accountContact')}</label>
        <input id="account-contact" className="form-input" autoComplete="username" minLength={3} maxLength={120} required value={contact} onChange={(event) => setContact(event.target.value)} />
        <label className="field-label" htmlFor="account-password">{t('accountPassword')}</label>
        <input id="account-password" className="form-input" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={mode === 'register' ? 8 : 1} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
        {mode === 'register' && <>
          <label className="field-label" htmlFor="account-farm-name">{t('farmName')}</label>
          <input id="account-farm-name" className="form-input" autoComplete="organization" minLength={1} maxLength={120} required value={farmName} onChange={(event) => setFarmName(event.target.value)} />
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy}>{busy ? t('saving') : t(mode === 'register' ? 'createAccount' : 'signIn')}</button>
      </form>
      <button className="text-button account-mode-toggle" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
        {t(mode === 'login' ? 'needAccount' : 'alreadyHaveAccount')}
      </button>
    </>}
    {error && view !== 'signed_out' && <p className="form-error" role="alert">{error}</p>}
  </section>;
}

function errorMessage(error: unknown, t: T): string {
  if (error instanceof AccountLinkError) {
    if (error.code === 'different_account') return t('accountAlreadyLinked');
    if (error.code === 'helper_has_local_farm_data') return t('accountHelperUseOwner');
    return t('accountFarmMissing');
  }
  if (error instanceof AccountApiError) {
    if (error.code === 'sign_in_failed') return t('accountSignInFailed');
    if (error.code === 'contact_in_use') return t('accountContactInUse');
    if (error.code === 'invalid_request') return t('accountInvalidDetails');
  }
  return t('accountCheckFailed');
}
