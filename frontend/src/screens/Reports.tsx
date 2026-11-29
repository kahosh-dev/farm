import { useState } from 'react';
import type { Language } from '@shamba/shared';
import { AppIcon, type IconName } from '../components/AppIcon';
import type { EntryRecord, GroupRecord } from '../db/localDb';
import { aliveCount, filterEntriesByPeriod, moneySummary, periodBounds, productionTotalsByUnit, todayInNairobi, type Period } from '../ledger/calculations';
import type { TranslationKey } from '../i18n/translations';

type T = (key: TranslationKey) => string;
const periods: Period[] = ['today', 'week', 'month', 'year'];
const periodKey: Record<Period, TranslationKey> = { today: 'periodToday', week: 'periodWeek', month: 'periodMonth', year: 'periodYear' };
const currency = (value: number) => new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(value);

export function ReportsScreen({ t, entries, groups, language }: { t: T; entries: EntryRecord[]; groups: GroupRecord[]; language: Language }) {
  const [period, setPeriod] = useState<Period>('month');
  const today = todayInNairobi();
  const periodEntries = filterEntriesByPeriod(entries, period, today);
  const money = moneySummary(entries, period, today);
  const eggs = productionTotalsByUnit(entries, 'eggs', period, today);
  const milk = productionTotalsByUnit(entries, 'milk', period, today);
  const feed = productionTotalsByUnit(entries, 'feed', period, today);
  const animalCount = groups.reduce((sum, group) => sum + aliveCount(group, entries, today), 0);
  const maxFlow = Math.max(money.moneyInKes, money.moneyOutKes, 1);
  const bounds = periodBounds(today, period);

  return <section className="workflow-page reports-page" aria-labelledby="reports-title">
    <div className="page-heading"><div><p className="section-kicker">{t('reports')}</p><h1 id="reports-title">{t('farmSummary')}</h1></div></div>
    <div className="period-switch" role="group" aria-label={t('periodLabel')}>
      {periods.map((item) => <button key={item} className={period === item ? 'selected' : ''} aria-pressed={period === item} onClick={() => setPeriod(item)}>{t(periodKey[item])}</button>)}
    </div>
    <p className="report-date-range">{bounds.start === bounds.end ? bounds.start : `${bounds.start} — ${bounds.end}`}</p>

    <div className="report-highlight"><span>{t('animalsOnFarm')}</span><strong>{new Intl.NumberFormat(language === 'sw' ? 'sw-KE' : 'en-KE').format(animalCount)}</strong><small>{groups.length} {t('animalGroups')}</small></div>
    <section className="section-block" aria-labelledby="production-title">
      <div className="section-heading"><div><span className="section-kicker">{t('periodLabel')}</span><h2 id="production-title">{t('production')}</h2></div></div>
      <div className="report-metric-grid">
        <MetricCard icon="eggs" title={t('eggsCollected')} value={formatTotals(eggs, t)} />
        <MetricCard icon="milk" title={t('milkCollected')} value={formatTotals(milk, t)} />
        <MetricCard icon="feed" title={t('feed')} value={formatTotals(feed, t)} />
        <MetricCard icon="analytics" title={t('records')} value={String(periodEntries.length)} />
      </div>
    </section>

    <section className="section-block" aria-labelledby="money-report-title">
      <div className="section-heading"><div><span className="section-kicker">{t('periodLabel')}</span><h2 id="money-report-title">{t('money')}</h2></div><span className="soft-badge">KES</span></div>
      <div className="report-money-card">
        <div className="report-money-total"><span>{t('balance')}</span><strong className={money.balanceKes < 0 ? 'negative' : ''}>{currency(money.balanceKes)}</strong></div>
        <div className="money-bar-row"><span>{t('moneyInTotal')}</span><div className="money-bar-track"><span className="money-bar income" style={{ width: `${Math.max(2, money.moneyInKes / maxFlow * 100)}%` }} /></div><strong>{currency(money.moneyInKes)}</strong></div>
        <div className="money-bar-row"><span>{t('moneyOutTotal')}</span><div className="money-bar-track"><span className="money-bar expense" style={{ width: `${Math.max(2, money.moneyOutKes / maxFlow * 100)}%` }} /></div><strong>{currency(money.moneyOutKes)}</strong></div>
      </div>
    </section>

    <section className="section-block" aria-labelledby="period-records-title">
      <div className="section-heading"><h2 id="period-records-title">{t('recentRecords')}</h2><span className="soft-badge">{periodEntries.length}</span></div>
      {periodEntries.length ? <div className="entry-list">{periodEntries.slice(0, 6).map((entry) => <article className="entry-row" key={entry.id}>
        <span className="entry-row-icon"><AppIcon name={recordIcon[entry.type]} label="" aria-hidden="true" /></span>
        <div className="entry-row-copy"><strong>{t(recordTranslation[entry.type])}</strong><span>{entry.category ?? entry.note ?? entry.date}</span></div>
        <strong className="entry-row-value">{entry.amount_kes !== undefined ? currency(entry.amount_kes) : entry.quantity !== undefined ? `${entry.quantity} ${entry.unit ?? ''}` : entry.date}</strong>
      </article>)}</div> : <p className="empty-inline">{t('noEntries')}</p>}
    </section>
  </section>;
}

function MetricCard({ icon, title, value }: { icon: IconName; title: string; value: string }) {
  return <article className="summary-card report-metric"><div className="summary-card-top"><AppIcon name={icon} label="" aria-hidden="true" /><span>{title}</span></div><strong>{value}</strong></article>;
}
function formatTotals(totals: Map<string, number>, t: T) {
  if (!totals.size) return t('noRecordYet');
  const keys: Record<string, TranslationKey> = { eggs: 'eggsUnit', trays: 'trays', litres: 'litres', kg: 'kilograms', bags: 'bags', animals: 'animalsUnit' };
  return Array.from(totals, ([unit, quantity]) => `${new Intl.NumberFormat().format(quantity)} ${keys[unit] ? t(keys[unit]) : unit}`).join(' · ');
}
const recordTranslation: Record<EntryRecord['type'], TranslationKey> = {
  eggs: 'eggs', milk: 'milk', feed: 'feed', money_in: 'moneyIn', money_out: 'moneyOut',
  added: 'added', died: 'died', sold: 'sold', vaccine: 'vaccine', treatment: 'treatment'
};
const recordIcon: Record<EntryRecord['type'], IconName> = {
  eggs: 'eggs', milk: 'milk', feed: 'feed', money_in: 'money-in', money_out: 'money-out',
  added: 'survivors', died: 'mortality', sold: 'customers', vaccine: 'vaccine', treatment: 'vaccine'
};
