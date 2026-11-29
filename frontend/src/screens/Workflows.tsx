import { useMemo, useState, type FormEvent } from 'react';
import type { EntryType, Group, Species } from '@shamba/shared';
import { AppIcon, type IconName } from '../components/AppIcon';
import type { EntryRecord, GroupRecord } from '../db/localDb';
import { EntryRepository, GroupRepository } from '../db/repositories';
import { aliveCount, formatAge, countAge, groupStatus, moneySummary, periodBounds, productionTotalsByUnit, todayInNairobi, type Period } from '../ledger/calculations';
import type { TranslationKey } from '../i18n/translations';

type T = (key: TranslationKey) => string;
const entryTypes: EntryType[] = ['eggs', 'milk', 'feed', 'money_in', 'money_out', 'died', 'sold', 'added', 'vaccine', 'treatment'];
const entryIcon: Record<EntryType, IconName> = {
  eggs: 'eggs', milk: 'milk', feed: 'feed', money_in: 'money-in', money_out: 'money-out',
  died: 'mortality', sold: 'customers', added: 'survivors', vaccine: 'vaccine', treatment: 'vaccine'
};
const typeKey: Record<EntryType, TranslationKey> = {
  eggs: 'eggs', milk: 'milk', feed: 'feed', money_in: 'moneyIn', money_out: 'moneyOut',
  died: 'died', sold: 'sold', added: 'added', vaccine: 'vaccine', treatment: 'treatment'
};
const unitKeys = ['eggsUnit', 'trays', 'litres', 'kilograms', 'bags', 'animalsUnit'] as const;
const unitValues: Record<(typeof unitKeys)[number], string> = {
  eggsUnit: 'eggs', trays: 'trays', litres: 'litres', kilograms: 'kg', bags: 'bags', animalsUnit: 'animals'
};
const speciesKinds: Record<Species, string[]> = {
  chicken: ['layers', 'broilers', 'chicks', 'other'], cow: ['dairy_cow', 'calf', 'heifer', 'bull', 'other'], other: ['other']
};
const kindTranslation: Record<string, TranslationKey> = {
  layers: 'layers', broilers: 'broilers', chicks: 'chicks', dairy_cow: 'dairyCow', calf: 'calf', heifer: 'heifer', bull: 'bull', other: 'otherKind'
};
const money = (value: number) => new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(value);

export function TodayScreen({ t, groups, entries, onAdd }: { t: T; groups: GroupRecord[]; entries: EntryRecord[]; onAdd: (type?: EntryType) => void }) {
  const today = todayInNairobi();
  const todaysEntries = entries.filter((entry) => entry.date === today);
  const eggs = productionTotalsByUnit(todaysEntries, 'eggs', 'today', today);
  const milk = productionTotalsByUnit(todaysEntries, 'milk', 'today', today);
  const todayMoney = moneySummary(entries, 'today', today);
  const shortcut: EntryType[] = ['eggs', 'milk', 'feed', 'money_in', 'money_out', 'died', 'sold', 'vaccine'];
  return <>
    <section className="welcome-card">
      <div className="welcome-copy"><p className="eyebrow">{t('greeting')} 👋</p><h1>{t('farmToday')}</h1>
        <p className="date-label">{new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</p>
      </div><div className="welcome-art"><AppIcon name="chicken" label={t('chicken')} /></div><div className="welcome-sun" aria-hidden="true" />
    </section>
    <section className="section-block" aria-labelledby="quick-record-heading">
      <div className="section-heading"><div><span className="section-kicker">{t('today')}</span><h2 id="quick-record-heading">{t('quickRecord')}</h2></div></div>
      <div className="action-grid">{shortcut.map((type) => <button className="action-card" key={type} onClick={() => onAdd(type)}>
        <span className={`action-icon ${type === 'money_out' || type === 'milk' ? 'cream' : type === 'feed' || type === 'sold' ? 'gold' : type === 'died' ? 'pink' : 'mint'}`}><AppIcon name={entryIcon[type]} label="" aria-hidden="true" /></span><span>{t(typeKey[type])}</span>
      </button>)}</div>
    </section>
    <section className="section-block summary-block" aria-labelledby="summary-heading">
      <div className="section-heading"><h2 id="summary-heading">{t('todaySoFar')}</h2><span className="soft-badge">{t('periodToday')}</span></div>
      <div className="summary-grid">
        <SummaryCard icon="eggs" label={t('eggsCollected')} value={formatProductionTotals(eggs, t)} />
        <SummaryCard icon="milk" label={t('milkCollected')} value={formatProductionTotals(milk, t)} />
        <SummaryCard icon="money-in" label={t('moneyInToday')} value={money(todayMoney.moneyInKes)} />
        <SummaryCard icon="money-out" label={t('moneyOutToday')} value={money(todayMoney.moneyOutKes)} />
      </div>
    </section>
    <section className="todo-card"><div className="todo-icon"><span aria-hidden="true">🌱</span></div><div><h2>{t('animalsIn')}</h2><p>{groups.reduce((sum, group) => sum + aliveCount(group, entries, today), 0)} {t('animalsUnit')} · {todaysEntries.length} {t('recordsToday')}</p></div></section>
    <RecentEntries t={t} entries={todaysEntries.slice(0, 4)} groups={groups} />
  </>;
}

export function AnimalsScreen({ t, groups, entries, language, onUndo, canManageGroups = true }: { t: T; groups: GroupRecord[]; entries: EntryRecord[]; language: 'en' | 'sw'; onUndo: (label: string, undo: () => Promise<void>) => void; canManageGroups?: boolean }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState(''); const [species, setSpecies] = useState<Species>('chicken');
  const [kind, setKind] = useState('layers'); const [count, setCount] = useState(''); const [startDate, setStartDate] = useState(todayInNairobi());
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const saveGroup = async () => {
    setBusy(true); setError('');
    try {
      const saved = await new GroupRepository().save({ name: name.trim(), species, kind: kind as Group['kind'], start_count: Number(count), start_date: startDate });
      onUndo(t('entrySaved'), async () => { await new GroupRepository().remove(saved.id); });
      setAdding(false); setName(''); setCount('');
    } catch { setError(t('entryNotSaved')); } finally { setBusy(false); }
  };
  return <section className="workflow-page" aria-labelledby="animals-title">
    <div className="page-heading"><div><p className="section-kicker">{t('animals')}</p><h1 id="animals-title">{t('animals')}</h1></div>{canManageGroups && <button className="primary-button compact-button" onClick={() => setAdding((open) => !open)}><span aria-hidden="true">＋</span>{t('addGroup')}</button>}</div>
    {!canManageGroups && <p className="helper-permission-note">{t('helperGroupPermission')}</p>}
    {canManageGroups && adding && <form className="form-card" onSubmit={(event) => { event.preventDefault(); void saveGroup(); }}>
      <h2>{t('addGroup')}</h2>
      <label className="field-label" htmlFor="new-group-name">{t('groupName')}</label><input required id="new-group-name" className="form-input" value={name} onChange={(event) => setName(event.target.value)} />
      <label className="field-label" htmlFor="new-group-species">{t('chooseSpecies')}</label><select id="new-group-species" className="form-input" value={species} onChange={(event) => { const next = event.target.value as Species; setSpecies(next); setKind(speciesKinds[next][0]); }}><option value="chicken">{t('chicken')}</option><option value="cow">{t('cow')}</option><option value="other">{t('other')}</option></select>
      <label className="field-label" htmlFor="new-group-kind">{t('kind')}</label><select id="new-group-kind" className="form-input" value={kind} onChange={(event) => setKind(event.target.value)}>{speciesKinds[species].map((item) => <option key={item} value={item}>{t(kindTranslation[item])}</option>)}</select>
      <div className="field-row"><div><label className="field-label" htmlFor="new-group-count">{t('numberOfAnimals')}</label><input required min="0" step="1" inputMode="numeric" id="new-group-count" className="form-input" type="number" value={count} onChange={(event) => setCount(event.target.value)} /></div><div><label className="field-label" htmlFor="new-group-date">{t('startDate')}</label><input required id="new-group-date" className="form-input" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}<div className="wizard-buttons"><button type="button" className="secondary-button" onClick={() => setAdding(false)}>{t('close')}</button><button className="primary-button" disabled={busy}>{t('saveGroup')}</button></div>
    </form>}
    {groups.length === 0 ? <EmptyState title={t('noAnimalGroups')} body={t('noAnimalGroupsBody')} icon="chicken" /> : <div className="group-list">{groups.map((group) => {
      const today = todayInNairobi(); const countAlive = aliveCount(group, entries, today); const groupEntries = entries.filter((entry) => entry.group_id === group.id);
      const status = groupStatus(group, entries, today);
      const statusKey = status === 'active' ? 'activeStatus' : status === 'sold' ? 'soldStatus' : 'deadStatus';
      return <article className="group-card" key={group.id}><div className="group-card-icon"><AppIcon name={group.species === 'cow' ? 'cow' : 'chicken'} label="" aria-hidden="true" /></div><div className="group-card-copy"><h2>{group.name}</h2><p>{t(kindTranslation[group.kind] ?? 'otherKind')} · {countAlive} {t('animalsUnit')}</p><small>{t('startDate')}: {group.start_date} · {formatAge(countAge(group, today), language)}</small></div><span className="status-pill">{t(statusKey)}</span><div className="group-history"><strong>{t('groupHistory')}</strong>{groupEntries.length ? groupEntries.slice(0, 3).map((entry) => <p key={entry.id}>{t(typeKey[entry.type])} · {entry.date}{entry.quantity ? ` · ${entry.quantity} ${entry.unit ?? ''}` : ''}</p>) : <p>{t('noHistory')}</p>}</div></article>;
    })}</div>}
  </section>;
}

export function MoneyScreen({ t, entries, onAdd }: { t: T; entries: EntryRecord[]; onAdd: (type?: EntryType) => void }) {
  const [period, setPeriod] = useState<Period>('month'); const today = todayInNairobi();
  const summary = moneySummary(entries, period, today); const bounds = periodBounds(today, period);
  const records = useMemo(() => entries.filter((entry) => ['money_in', 'money_out'].includes(entry.type) && entry.date >= bounds.start && entry.date <= bounds.end), [entries, bounds.start, bounds.end]);
  return <section className="workflow-page" aria-labelledby="money-title">
    <div className="page-heading"><div><p className="section-kicker">{t('money')}</p><h1 id="money-title">{t('moneyOverview')}</h1></div><button className="primary-button compact-button" onClick={() => onAdd('money_in')}><span aria-hidden="true">＋</span>{t('addMoney')}</button></div>
    <div className="period-switch" role="group" aria-label={t('periodLabel')}>{(['today', 'week', 'month', 'year'] as Period[]).map((item) => <button key={item} className={period === item ? 'selected' : ''} onClick={() => setPeriod(item)}>{t(periodKey[item])}</button>)}</div>
    <div className="money-summary-card"><span>{t('moneyOverview')} · {t(periodKey[period])}</span><strong className={summary.balanceKes < 0 ? 'negative' : ''}>{money(summary.balanceKes)}</strong><p>{summary.balanceKes < 0 ? t('youSpentMore') : `${t('youMade')} ${money(summary.moneyInKes)}`}</p></div>
    <div className="summary-grid money-stat-grid"><SummaryCard icon="money-in" label={t('moneyInTotal')} value={money(summary.moneyInKes)} /><SummaryCard icon="money-out" label={t('moneyOutTotal')} value={money(summary.moneyOutKes)} /></div>
    <div className="money-actions"><button className="secondary-button" onClick={() => onAdd('money_in')}>＋ {t('moneyIn')}</button><button className="secondary-button" onClick={() => onAdd('money_out')}>－ {t('moneyOut')}</button></div>
    <section className="section-block"><div className="section-heading"><h2>{t('entries')}</h2><span className="soft-badge">{records.length}</span></div>{records.length ? <EntryList t={t} entries={records} /> : <p className="empty-inline">{t('noMoneyRecords')}</p>}</section>
  </section>;
}

export function EntryForm({ t, groups, initialType, onCancel, onSaved }: { t: T; groups: GroupRecord[]; initialType?: EntryType; onCancel: () => void; onSaved: (entry: EntryRecord) => void }) {
  const [type, setType] = useState<EntryType>(initialType ?? 'eggs'); const [groupId, setGroupId] = useState('');
  const [date, setDate] = useState(todayInNairobi()); const [quantity, setQuantity] = useState(''); const [unit, setUnit] = useState('eggs');
  const [amount, setAmount] = useState(''); const [category, setCategory] = useState(''); const [note, setNote] = useState(''); const [soldTo, setSoldTo] = useState('');
  const [feedType, setFeedType] = useState(''); const [vaccineName, setVaccineName] = useState(''); const [nextDueDate, setNextDueDate] = useState(''); const [reason, setReason] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const usesAmount = ['money_in', 'money_out', 'sold'].includes(type); const usesQuantity = !['money_in', 'money_out'].includes(type);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const saved = await new EntryRepository().save({
        type, date, ...(groupId ? { group_id: groupId } : {}),
        ...(usesQuantity && quantity ? { quantity: Number(quantity) } : {}), ...(usesQuantity && unit ? { unit } : {}),
        ...(usesAmount && amount ? { amount_kes: Number(amount) } : {}), ...(category ? { category } : {}), ...(note.trim() ? { note: note.trim() } : {}),
        ...(soldTo.trim() ? { sold_to: soldTo.trim() } : {}), ...(feedType ? { feed_type: feedType } : {}),
        ...(vaccineName ? { vaccine_name: vaccineName } : {}), ...(nextDueDate ? { next_due_date: nextDueDate } : {}), ...(reason.trim() ? { reason: reason.trim() } : {})
      });
      onSaved(saved);
    } catch { setError(t('entryNotSaved')); } finally { setBusy(false); }
  };
  return <form className="entry-form" onSubmit={(event) => void save(event)} aria-labelledby="entry-form-title">
    <div className="sheet-heading"><div><p className="section-kicker">{t('addRecord')}</p><h1 id="entry-form-title">{t(typeKey[type])}</h1></div><button type="button" className="icon-button" onClick={onCancel} aria-label={t('closeSheet')}>×</button></div>
    <label className="field-label" htmlFor="entry-type">{t('recordType')}</label><select id="entry-type" className="form-input" value={type} onChange={(event) => { const next = event.target.value as EntryType; setType(next); setUnit(next === 'eggs' ? 'eggs' : next === 'milk' ? 'litres' : next === 'feed' ? 'kg' : 'animals'); }}>{entryTypes.map((item) => <option key={item} value={item}>{t(typeKey[item])}</option>)}</select>
    <div className="field-row"><div><label className="field-label" htmlFor="entry-date">{t('date')}</label><input required className="form-input" id="entry-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></div><div><label className="field-label" htmlFor="entry-group">{t('group')}</label><select className="form-input" id="entry-group" value={groupId} onChange={(event) => setGroupId(event.target.value)}><option value="">{t('farmWide')}</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></div></div>
    {usesQuantity && <div className="field-row"><div><label className="field-label" htmlFor="entry-quantity">{t('quantity')}</label><input className="form-input" id="entry-quantity" type="number" inputMode="decimal" min={['added', 'died', 'sold'].includes(type) ? '1' : '0.01'} step={['added', 'died', 'sold'].includes(type) ? '1' : 'any'} value={quantity} onChange={(event) => setQuantity(event.target.value)} required={['added', 'died', 'sold', 'eggs', 'milk', 'feed'].includes(type)} /></div><div><label className="field-label" htmlFor="entry-unit">{t('unit')}</label><select className="form-input" id="entry-unit" value={unit} onChange={(event) => setUnit(event.target.value)}>{unitKeys.map((key) => <option key={key} value={unitValues[key]}>{t(key)}</option>)}</select></div></div>}
    {usesAmount && <label className="field-label" htmlFor="entry-amount">{t('amount')}</label>}{usesAmount && <input className="form-input" id="entry-amount" type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(event) => setAmount(event.target.value)} required={type !== 'sold'} />}
    {type === 'feed' && <><label className="field-label" htmlFor="entry-feed">{t('feedType')}</label><select className="form-input" id="entry-feed" value={feedType} onChange={(event) => setFeedType(event.target.value)}><option value="">{t('otherCategory')}</option>{(['greenFeed', 'hay', 'fodder', 'dairyMeal', 'silage', 'growerFeed', 'layerFeed', 'starterFeed'] as const).map((key) => <option key={key} value={t(key)}>{t(key)}</option>)}</select></>}
    {type === 'vaccine' && <><label className="field-label" htmlFor="vaccine-name">{t('vaccineName')}</label><select className="form-input" id="vaccine-name" value={vaccineName} onChange={(event) => setVaccineName(event.target.value)}>{(['newcastle', 'gumboro', 'fowlPox', 'deworming', 'footAndMouth', 'lumpySkin', 'anthrax'] as const).map((key) => <option key={key} value={t(key)}>{t(key)}</option>)}</select><label className="field-label" htmlFor="due-date">{t('nextDueDate')}</label><input className="form-input" id="due-date" type="date" value={nextDueDate} onChange={(event) => setNextDueDate(event.target.value)} /></>}
    {['died', 'sold', 'treatment'].includes(type) && <><label className="field-label" htmlFor="entry-reason">{type === 'sold' ? t('soldTo') : t('reason')}</label><input className="form-input" id="entry-reason" value={type === 'sold' ? soldTo : reason} onChange={(event) => type === 'sold' ? setSoldTo(event.target.value) : setReason(event.target.value)} /></>}
    {['money_in', 'money_out'].includes(type) && <><label className="field-label" htmlFor="entry-category">{t('category')}</label><input className="form-input" id="entry-category" value={category} onChange={(event) => setCategory(event.target.value)} /></>}
    <label className="field-label" htmlFor="entry-note">{t('note')}</label><textarea className="form-input form-textarea" id="entry-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="form-actions"><button type="button" className="secondary-button" onClick={onCancel}>{t('back')}</button><button className="primary-button" disabled={busy}>{busy ? t('saving') : t('save')}</button></div>
  </form>;
}

function RecentEntries({ t, entries, groups }: { t: T; entries: EntryRecord[]; groups: GroupRecord[] }) {
  return <section className="section-block"><div className="section-heading"><h2>{t('entries')}</h2></div>{entries.length ? <EntryList t={t} entries={entries} groups={groups} /> : <p className="empty-inline">{t('noEntries')}</p>}</section>;
}
function EntryList({ t, entries, groups = [] }: { t: T; entries: EntryRecord[]; groups?: GroupRecord[] }) {
  return <div className="entry-list">{entries.map((entry) => {
    const groupName = groups.find((group) => group.id === entry.group_id)?.name;
    const detail = entry.quantity ? `${entry.quantity} ${entry.unit ?? ''}` : entry.amount_kes !== undefined ? money(entry.amount_kes) : '';
    return <article className="entry-row" key={entry.id}><span className="entry-row-icon"><AppIcon name={entryIcon[entry.type]} label="" aria-hidden="true" /></span><div className="entry-row-copy"><strong>{t(typeKey[entry.type])}</strong><span>{groupName ?? entry.category ?? entry.note ?? t('farmWide')} · {entry.date}</span></div><strong className="entry-row-value">{entry.amount_kes !== undefined ? money(entry.amount_kes) : detail}</strong></article>;
  })}</div>;
}
function SummaryCard({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return <article className="summary-card"><div className="summary-card-top"><AppIcon name={icon} label="" aria-hidden="true" /><span>{label}</span></div><strong>{value}</strong></article>;
}
function EmptyState({ title, body, icon }: { title: string; body: string; icon: IconName }) {
  return <div className="empty-state-card"><span className="empty-illustration"><AppIcon name={icon} label="" aria-hidden="true" /></span><h2>{title}</h2><p>{body}</p></div>;
}
function formatProductionTotals(totals: Map<string, number>, t: T) {
  if (totals.size === 0) return t('noRecordYet');
  const unitTranslation: Record<string, TranslationKey> = { eggs: 'eggsUnit', trays: 'trays', litres: 'litres', kg: 'kilograms', bags: 'bags' };
  return Array.from(totals, ([unit, quantity]) => `${new Intl.NumberFormat().format(quantity)} ${unitTranslation[unit] ? t(unitTranslation[unit]) : unit}`).join(' · ');
}
const periodKey: Record<Period, TranslationKey> = { today: 'periodToday', week: 'periodWeek', month: 'periodMonth', year: 'periodYear' };
