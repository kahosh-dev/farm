import { describe, expect, it } from 'vitest';
import { entrySchema, farmSchema, groupSchema } from './index';

const id = '8b0c4b63-d602-4e6c-bf95-4d6327567b3a';

describe('shared record schemas', () => {
  it('accepts an entry when every optional field is omitted or left blank', () => {
    expect(entrySchema.safeParse({ id, type: 'eggs', date: '2026-11-28', quantity: 12, unit: 'eggs' }).success).toBe(true);
    expect(entrySchema.safeParse({
      id, type: 'eggs', date: '2026-11-28', quantity: 12, unit: 'eggs', group_id: '',
      amount_kes: '', note: '', category: '', reason: '', feed_type: '', vaccine_name: '', next_due_date: '', sold_to: ''
    }).success).toBe(true);
  });

  it('accepts a group with optional notes omitted', () => {
    expect(groupSchema.safeParse({
      id, name: 'Red layers', species: 'chicken', kind: 'layers', start_count: 20, start_date: '2026-11-01',
      birth_or_hatch_date: '', notes: ''
    }).success).toBe(true);
  });

  it('requires a farm name without requiring optional contact details', () => {
    expect(farmSchema.safeParse({ name: 'Green Farm' }).success).toBe(true);
    expect(farmSchema.safeParse({ name: ' ' }).success).toBe(false);
  });
});
