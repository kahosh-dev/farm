import type { Entry, Group, Language } from '@shamba/shared';

export type GroupStatus = 'active' | 'sold' | 'dead';
export type Period = 'today' | 'week' | 'month' | 'year';
export type DateRange = { start: string; end: string };
export type EntryLike = Entry & { deleted_at?: string | null; created_at?: string };

const terminalCountTypes = new Set(['died', 'sold']);
const blockedAfterClosure = new Set(['eggs', 'milk', 'feed', 'vaccine']);
const quantityForCount = (entry: EntryLike) => entry.quantity ?? 1;
const dayMillis = 24 * 60 * 60 * 1000;

function dayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function dateString(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function groupEvents(group: Group, entries: EntryLike[], asOf: string): EntryLike[] {
  return entries
    .filter((entry) => entry.deleted_at == null && entry.group_id === group.id &&
      ['added', 'died', 'sold'].includes(entry.type) && entry.date >= group.start_date && entry.date <= asOf)
    .sort((left, right) => left.date.localeCompare(right.date) ||
      (left.created_at ?? '').localeCompare(right.created_at ?? '') || left.id.localeCompare(right.id));
}

export function rawAliveCount(group: Group, entries: EntryLike[], asOf: string): number {
  if (asOf < group.start_date) return 0;
  return groupEvents(group, entries, asOf).reduce((count, entry) => {
    if (entry.type === 'added') return count + quantityForCount(entry);
    if (terminalCountTypes.has(entry.type)) return count - quantityForCount(entry);
    return count;
  }, group.start_count);
}

/** The displayed count is never negative, even if imported records need review. */
export function aliveCount(group: Group, entries: EntryLike[], asOf: string): number {
  return Math.max(0, rawAliveCount(group, entries, asOf));
}

export function groupStatus(group: Group, entries: EntryLike[], asOf: string): GroupStatus {
  if (asOf < group.start_date) return 'active';
  let count = group.start_count;
  let terminalStatus: GroupStatus = 'active';
  for (const entry of groupEvents(group, entries, asOf)) {
    const before = count;
    if (entry.type === 'added') {
      count += quantityForCount(entry);
      if (count > 0) terminalStatus = 'active';
    } else if (terminalCountTypes.has(entry.type)) {
      count = Math.max(0, count - quantityForCount(entry));
      if (before > 0 && count === 0) terminalStatus = entry.type === 'sold' ? 'sold' : 'dead';
    }
  }
  return count > 0 ? 'active' : terminalStatus;
}

export function isEntryBlockedForGroup(group: Group, entries: EntryLike[], type: Entry['type'], date: string): boolean {
  return blockedAfterClosure.has(type) && groupStatus(group, entries, date) !== 'active';
}

export function countAge(group: Group, asOf: string): { years: number; months: number; weeks: number; days: number; totalDays: number } {
  const birthDate = group.birth_or_hatch_date || group.start_date;
  const totalDays = Math.max(0, Math.floor((dayNumber(asOf) - dayNumber(birthDate)) / dayMillis));
  let months = (Number(asOf.slice(0, 4)) - Number(birthDate.slice(0, 4))) * 12 + Number(asOf.slice(5, 7)) - Number(birthDate.slice(5, 7));
  if (Number(asOf.slice(8, 10)) < Number(birthDate.slice(8, 10))) months -= 1;
  months = Math.max(0, months);
  return { years: Math.floor(months / 12), months: months % 12, weeks: Math.floor(totalDays / 7), days: totalDays, totalDays };
}

export function formatAge(age: ReturnType<typeof countAge>, language: Language = 'en'): string {
  if (age.totalDays === 0) return language === 'sw' ? 'Siku 0' : '0 days';
  if (age.years > 0) {
    if (language === 'sw') return `${age.years === 1 ? 'Mwaka' : 'Miaka'} ${age.years}${age.months ? `, miezi ${age.months}` : ''}`;
    return `${age.years} ${age.years === 1 ? 'year' : 'years'}${age.months ? `, ${age.months} ${age.months === 1 ? 'month' : 'months'}` : ''}`;
  }
  if (age.months > 0) {
    if (language === 'sw') return `${age.months === 1 ? 'Mwezi' : 'Miezi'} ${age.months}`;
    return `${age.months} ${age.months === 1 ? 'month' : 'months'}`;
  }
  if (age.weeks > 0) {
    if (language === 'sw') return `Wiki ${age.weeks}`;
    return `${age.weeks} ${age.weeks === 1 ? 'week' : 'weeks'}`;
  }
  return language === 'sw' ? `Siku ${age.totalDays}` : `${age.totalDays} ${age.totalDays === 1 ? 'day' : 'days'}`;
}

export function periodBounds(referenceDate: string, period: Period): DateRange {
  const timestamp = dayNumber(referenceDate);
  const date = new Date(timestamp);
  if (period === 'today') return { start: referenceDate, end: referenceDate };
  if (period === 'week') {
    const weekday = (date.getUTCDay() + 6) % 7;
    const start = timestamp - weekday * dayMillis;
    return { start: dateString(start), end: dateString(start + 6 * dayMillis) };
  }
  if (period === 'month') {
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
    return { start: dateString(start), end: dateString(end) };
  }
  return { start: `${date.getUTCFullYear()}-01-01`, end: `${date.getUTCFullYear()}-12-31` };
}

export function filterEntriesByPeriod<T extends EntryLike>(entries: T[], period: Period, referenceDate: string): T[] {
  const { start, end } = periodBounds(referenceDate, period);
  return entries.filter((entry) => entry.deleted_at == null && entry.date >= start && entry.date <= end);
}

export function toKilograms(quantity: number, unit: string): { quantity: number; unit: string } {
  if (unit.toLocaleLowerCase('en') === 'g' || unit.toLocaleLowerCase('en') === 'gram' || unit.toLocaleLowerCase('en') === 'grams') {
    return { quantity: quantity / 1000, unit: 'kg' };
  }
  return { quantity, unit };
}

/** Adds only matching units together; grams are normalized to kilograms. */
export function productionTotalsByUnit(entries: EntryLike[], type: Entry['type'], period: Period, referenceDate: string): Map<string, number> {
  const totals = new Map<string, number>();
  for (const entry of filterEntriesByPeriod(entries, period, referenceDate)) {
    if (entry.type !== type || entry.quantity === undefined || !entry.unit?.trim()) continue;
    const normalized = toKilograms(entry.quantity, entry.unit.trim());
    totals.set(normalized.unit, (totals.get(normalized.unit) ?? 0) + normalized.quantity);
  }
  return totals;
}

export interface MoneySummary {
  moneyInKes: number;
  moneyOutKes: number;
  balanceKes: number;
  result: 'profit' | 'loss' | 'even';
}

export function moneySummary(entries: EntryLike[], period: Period, referenceDate: string): MoneySummary {
  let moneyInKes = 0;
  let moneyOutKes = 0;
  for (const entry of filterEntriesByPeriod(entries, period, referenceDate)) {
    if (entry.type === 'money_in') moneyInKes += entry.amount_kes ?? 0;
    if (entry.type === 'money_out') moneyOutKes += entry.amount_kes ?? 0;
  }
  const balanceKes = moneyInKes - moneyOutKes;
  return { moneyInKes, moneyOutKes, balanceKes, result: balanceKes > 0 ? 'profit' : balanceKes < 0 ? 'loss' : 'even' };
}

/** Nairobi date independent from the device's own timezone. */
export function todayInNairobi(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
