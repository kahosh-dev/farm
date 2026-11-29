import { useState } from 'react';
import type { EntryType, Language, Species } from '@shamba/shared';
import { EntryRepository, FarmRepository, GroupRepository } from '../db/repositories';
import { farmDb, type EntryRecord, type FarmRecord, type GroupRecord } from '../db/localDb';
import { todayInNairobi } from '../ledger/calculations';
import { AppIcon } from '../components/AppIcon';
import { BackupPanel } from '../components/BackupPanel';
import { InstallPrompt } from '../components/InstallPrompt';
import { AccountPanel } from '../components/AccountPanel';
import type { AccountRole } from '../auth/useAccountRole';
import type { TranslationKey } from '../i18n/translations';

type T = (key: TranslationKey) => string;
type Props = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: T;
  existingFarm?: FarmRecord;
  groups: GroupRecord[];
  entries: EntryRecord[];
  onComplete: (role?: AccountRole) => void;
  onUndo: (label: string, undo: () => Promise<void>) => void;
  installed: boolean;
  installAvailable: boolean;
  onInstall: () => void;
};

const firstEntryTypes: { type: EntryType; icon: 'eggs' | 'milk' | 'money-in' | 'money-out'; title: TranslationKey }[] = [
  { type: 'eggs', icon: 'eggs', title: 'eggs' }, { type: 'milk', icon: 'milk', title: 'milk' },
  { type: 'money_in', icon: 'money-in', title: 'moneyIn' }, { type: 'money_out', icon: 'money-out', title: 'moneyOut' }
];

export function Onboarding({ language, setLanguage, t, existingFarm, groups, entries, onComplete, onUndo, installed, installAvailable, onInstall }: Props) {
  const [step, setStep] = useState(0);
  const [farmName, setFarmName] = useState(existingFarm?.name ?? '');
  const [farmId, setFarmId] = useState(existingFarm?.id);
  const [groupId, setGroupId] = useState<string>();
  const [species, setSpecies] = useState<Species>('chicken');
  const [groupName, setGroupName] = useState('');
  const [count, setCount] = useState('5');
  const [startDate, setStartDate] = useState(todayInNairobi());
  const [entryType, setEntryType] = useState<EntryType>();
  const [quantity, setQuantity] = useState('1');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const kindForSpecies = species === 'chicken' ? 'layers' : species === 'cow' ? 'dairy_cow' : 'other';

  const complete = async () => {
    await farmDb.settings.put({ key: 'onboarding_complete', value: true });
    onComplete();
  };

  const saveFarmAndContinue = async () => {
    if (!farmName.trim()) { setError(t('farmName')); return; }
    setBusy(true); setError('');
    try {
      const previous = farmId ? existingFarm : undefined;
      const saved = await new FarmRepository().save({ name: farmName.trim() });
      setFarmId(saved.id);
      onUndo(t('entrySaved'), async () => {
        if (previous) await new FarmRepository().save(previous);
        else await new FarmRepository().remove();
      });
      setStep(1);
    } catch { setError(t('entryNotSaved')); } finally { setBusy(false); }
  };

  const saveGroupAndContinue = async () => {
    if (!groupName.trim() || Number(count) < 1 || !Number.isInteger(Number(count))) {
      setError(t('quantityNeeded')); return;
    }
    setBusy(true); setError('');
    try {
      const saved = await new GroupRepository().save({
        id: groupId, name: groupName.trim(), species, kind: kindForSpecies,
        start_count: Number(count), start_date: startDate
      });
      setGroupId(saved.id);
      onUndo(t('entrySaved'), async () => { await new GroupRepository().remove(saved.id); });
      setStep(2);
    } catch { setError(t('entryNotSaved')); } finally { setBusy(false); }
  };

  const saveFirstEntry = async () => {
    if (!entryType) { await complete(); return; }
    const usesAmount = entryType === 'money_in' || entryType === 'money_out';
    const amountNumber = Number(amount);
    const quantityNumber = Number(quantity);
    if (usesAmount && (!amount.trim() || !Number.isFinite(amountNumber))) { setError(t('amountNeeded')); return; }
    if (!usesAmount && (!quantity.trim() || !(quantityNumber > 0))) { setError(t('quantityNeeded')); return; }
    setBusy(true); setError('');
    try {
      const saved = await new EntryRepository().save({
        type: entryType, date: todayInNairobi(), group_id: groupId,
        ...(usesAmount ? { amount_kes: amountNumber } : { quantity: quantityNumber, unit: entryType === 'eggs' ? 'eggs' : 'litres' })
      });
      onUndo(t('entrySaved'), async () => { await new EntryRepository().remove(saved.id); });
      await complete();
    } catch { setError(t('entryNotSaved')); } finally { setBusy(false); }
  };

  return (
    <main className="onboarding-page">
      <div className="onboarding-topline"><span>{t('appName')}</span><span>{t('stepOf')} {Math.min(step + 1, 3)} / 3</span></div>
      <div className="onboarding-progress"><span style={{ width: `${((step + 1) / 3) * 100}%` }} /></div>
      <button className="skip-setup" onClick={() => void complete()}>{t('skipSetup')}</button>

      {step === 0 && <section className="onboarding-card" aria-labelledby="onboarding-title">
        <div className="onboarding-illustration"><AppIcon name="chicken" label={t('chicken')} /></div>
        <p className="section-kicker">{t('stepOf')} 1 / 3</p>
        <h1 id="onboarding-title">{t('farmName')}</h1>
        <label className="field-label" htmlFor="farm-name">{t('farmName')}</label>
        <input id="farm-name" className="form-input" value={farmName} onChange={(event) => setFarmName(event.target.value)} placeholder={t('farmNamePlaceholder')} autoComplete="organization" />
        <div className="onboarding-language"><span>{t('language')}</span><div>
          <button className={language === 'en' ? 'chosen' : ''} onClick={() => setLanguage('en')}>{t('english')}</button>
          <button className={language === 'sw' ? 'chosen' : ''} onClick={() => setLanguage('sw')}>{t('swahili')}</button>
        </div></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button full-button" onClick={() => void saveFarmAndContinue()} disabled={busy}>{t('continue')}</button>
      </section>}

      {step === 1 && <section className="onboarding-card" aria-labelledby="onboarding-title">
        <div className="onboarding-illustration"><AppIcon name={species === 'cow' ? 'cow' : 'chicken'} label={species === 'cow' ? t('cow') : t('chicken')} /></div>
        <p className="section-kicker">{t('stepOf')} 2 / 3</p>
        <h1 id="onboarding-title">{t('firstGroup')}</h1>
        <div className="species-picker">
          {(['chicken', 'cow'] as Species[]).map((item) => <button key={item} className={`species-card ${species === item ? 'selected' : ''}`} onClick={() => setSpecies(item)}>
            <AppIcon name={item === 'cow' ? 'cow' : 'chicken'} label={t(item)} /><span>{t(item)}</span>
          </button>)}
        </div>
        <label className="field-label" htmlFor="group-name">{t('groupName')}</label>
        <input id="group-name" className="form-input" value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder={t('groupNamePlaceholder')} />
        <div className="field-row">
          <label className="field-label" htmlFor="group-count">{t('numberOfAnimals')}</label>
          <input id="group-count" className="form-input number-input" type="number" inputMode="numeric" min="1" step="1" value={count} onChange={(event) => setCount(event.target.value)} />
        </div>
        <label className="field-label" htmlFor="start-date">{t('startDate')}</label>
        <input id="start-date" className="form-input" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="wizard-buttons"><button className="secondary-button" onClick={() => setStep(0)}>{t('back')}</button><button className="primary-button" onClick={() => void saveGroupAndContinue()} disabled={busy}>{t('continue')}</button></div>
      </section>}

      {step === 2 && <section className="onboarding-card" aria-labelledby="onboarding-title">
        <div className="onboarding-illustration"><AppIcon name={entryType === 'milk' ? 'milk' : entryType === 'money_in' ? 'money-in' : entryType === 'money_out' ? 'money-out' : 'eggs'} label={entryType ? t(entryType === 'money_in' ? 'moneyIn' : entryType === 'money_out' ? 'moneyOut' : entryType) : t('firstEntry')} /></div>
        <p className="section-kicker">{t('stepOf')} 3 / 3</p>
        <h1 id="onboarding-title">{t('firstEntry')}</h1>
        {!entryType ? <>
          <p className="field-hint">{t('chooseFirstEntry')}</p>
          <div className="onboarding-actions">{firstEntryTypes.map((item) => <button className="onboarding-action" key={item.type} onClick={() => setEntryType(item.type)}>
            <AppIcon name={item.icon} label="" aria-hidden="true" /><span>{t(item.title)}</span>
          </button>)}</div>
          <button className="text-button" onClick={() => void complete()}>{t('skipEntry')}</button>
        </> : <>
          {(entryType === 'money_in' || entryType === 'money_out') ? <><label className="field-label" htmlFor="first-amount">{t('amount')}</label><input id="first-amount" className="form-input big-number" type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(event) => setAmount(event.target.value)} autoFocus /></> : <>
            <label className="field-label" htmlFor="first-quantity">{t('quantity')}</label><input id="first-quantity" className="form-input big-number" type="number" inputMode="decimal" min="0.01" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} autoFocus />
          </>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="wizard-buttons"><button className="secondary-button" onClick={() => { setEntryType(undefined); setError(''); }}>{t('back')}</button><button className="primary-button" onClick={() => void saveFirstEntry()} disabled={busy}>{t('save')}</button></div>
        </>}
      </section>}
      <div className="onboarding-backup">
        <InstallPrompt t={t} installed={installed} installAvailable={installAvailable} onInstall={onInstall} />
        <AccountPanel t={t} language={language} farm={existingFarm} groups={groups} entries={entries} onConnected={onComplete} />
        <BackupPanel t={t} onRestored={onComplete} />
      </div>
    </main>
  );
}
