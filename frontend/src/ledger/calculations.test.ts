import { describe, expect, it } from 'vitest';
import type { Entry, Group } from '@shamba/shared';
import {
  aliveCount, countAge, filterEntriesByPeriod, formatAge, groupStatus,
  moneySummary, periodBounds, productionTotalsByUnit, rawAliveCount, todayInNairobi
} from './calculations';

const group: Group = {
  id: '5e31279a-341b-4ee2-89a6-5d802c6a279b', name: 'Red layers', species: 'chicken', kind: 'layers',
  start_count: 10, start_date: '2026-11-01'
};

function entry(id: string, values: Partial<Entry> & Pick<Entry, 'type' | 'date'>): Entry {
  return { id, ...values } as Entry;
}

describe('farm ledger calculations', () => {
  it('computes living animals from the start count and dated changes', () => {
    const records = [
      entry('71ae1b9a-8664-4af6-8528-8628cc847741', { type: 'died', date: '2026-11-10', group_id: group.id, quantity: 3 }),
      entry('ae8a0e36-9892-4164-9be8-157ca08c1454', { type: 'added', date: '2026-11-11', group_id: group.id, quantity: 2 }),
      entry('b74c6c01-8e6b-4e18-a0b0-16c127cb30f6', { type: 'sold', date: '2026-11-15', group_id: group.id, quantity: 4 })
    ];
    expect(aliveCount(group, records, '2026-11-09')).toBe(10);
    expect(aliveCount(group, records, '2026-11-10')).toBe(7);
    expect(aliveCount(group, records, '2026-11-12')).toBe(9);
    expect(aliveCount(group, records, '2026-11-15')).toBe(5);
    expect(rawAliveCount(group, records, '2026-11-15')).toBe(5);
  });

  it('marks a fully sold or dead group closed from the date its last animal leaves', () => {
    const sold = entry('e489c32a-9946-4f9a-bdf4-9ae383d8dd90', { type: 'sold', date: '2026-11-18', group_id: group.id, quantity: 10 });
    const died = entry('f6151b2a-b318-4e58-945a-270f18c2ae10', { type: 'died', date: '2026-11-19', group_id: group.id, quantity: 10 });
    expect(groupStatus(group, [sold], '2026-11-17')).toBe('active');
    expect(groupStatus(group, [sold], '2026-11-18')).toBe('sold');
    expect(groupStatus(group, [sold], '2026-11-18')).not.toBe('active');
    expect(groupStatus(group, [died], '2026-11-19')).toBe('dead');
    expect(aliveCount(group, [entry('bc01ff7d-5df3-45bb-ac36-397e1aca2f09', { type: 'sold', date: '2026-11-18', group_id: group.id, quantity: 99 })], '2026-11-18')).toBe(0);
  });

  it('calculates plain ages in months and Swahili wording', () => {
    const young = { ...group, birth_or_hatch_date: '2026-08-15' };
    const age = countAge(young, '2026-11-28');
    expect(age).toMatchObject({ years: 0, months: 3 });
    expect(formatAge(age)).toBe('3 months');
    expect(formatAge(age, 'sw')).toBe('Miezi 3');
    expect(formatAge(countAge({ ...group, birth_or_hatch_date: '2026-11-25' }, '2026-11-28'))).toBe('3 days');
  });

  it('keeps units separate and only converts grams to kilograms', () => {
    const records = [
      entry('50a1879b-8043-4a60-b4ce-049373201b43', { type: 'feed', date: '2026-11-28', quantity: 500, unit: 'g' }),
      entry('12e4c859-6c4b-48e7-a748-12197679e7ba', { type: 'feed', date: '2026-11-28', quantity: 1, unit: 'kg' }),
      entry('378294dd-8329-45f3-a27c-aac602d0b95d', { type: 'feed', date: '2026-11-28', quantity: 2, unit: 'bags' }),
      entry('a47b5076-a054-47b7-bf03-a6fd9a4145f0', { type: 'eggs', date: '2026-11-28', quantity: 1, unit: 'tray' }),
      entry('93d73c93-1d22-4f1e-8d45-2a2e585830ba', { type: 'eggs', date: '2026-11-28', quantity: 12, unit: 'eggs' })
    ];
    expect(Object.fromEntries(productionTotalsByUnit(records, 'feed', 'month', '2026-11-28'))).toEqual({ kg: 1.5, bags: 2 });
    expect(Object.fromEntries(productionTotalsByUnit(records, 'eggs', 'today', '2026-11-28'))).toEqual({ tray: 1, eggs: 12 });
  });

  it('summarizes money in KES without adding units or counting sale rows twice', () => {
    const records = [
      entry('1cdb5157-f765-45c7-886b-64b6a7b6fa4b', { type: 'money_in', date: '2026-11-28', amount_kes: 550 }),
      entry('96d6d1b8-b97a-4402-9f1b-8f2d271e4a10', { type: 'money_out', date: '2026-11-28', amount_kes: 200 }),
      entry('2ed99672-c33c-45a8-99d5-6cf43f058e47', { type: 'sold', date: '2026-11-28', amount_kes: 550 })
    ];
    expect(moneySummary(records, 'month', '2026-11-28')).toEqual({ moneyInKes: 550, moneyOutKes: 200, balanceKes: 350, result: 'profit' });
    expect(moneySummary(records.slice(1), 'today', '2026-11-28').result).toBe('loss');
  });

  it('uses Monday-based weeks, includes period edges, and gets the date in Nairobi time', () => {
    expect(periodBounds('2026-11-28', 'week')).toEqual({ start: '2026-11-23', end: '2026-11-29' });
    const records = [
      entry('ae950bbb-6cf7-4fb4-9cf8-2ad8a3b86765', { type: 'eggs', date: '2026-11-23', quantity: 1, unit: 'eggs' }),
      entry('011cb95b-78d2-46dd-ac4b-bdd0281681cc', { type: 'eggs', date: '2026-11-30', quantity: 1, unit: 'eggs' })
    ];
    expect(filterEntriesByPeriod(records, 'week', '2026-11-28')).toHaveLength(1);
    expect(todayInNairobi(new Date('2026-11-28T21:30:00.000Z'))).toBe('2026-11-29');
  });
});
