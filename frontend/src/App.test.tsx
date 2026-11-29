import { describe, expect, it } from 'vitest';
import { translate } from './i18n/translations';

describe('language dictionary', () => {
  it('provides core navigation and action labels in both languages', () => {
    expect(translate('en', 'today')).toBe('Today');
    expect(translate('sw', 'today')).toBe('Leo');
    expect(translate('sw', 'moneyIn')).toBe('Pesa iliyoingia');
    expect(translate('sw', 'statusSavedPhone')).toContain('Imehifadhiwa');
    expect(translate('en', 'signIn')).toBe('Sign in');
    expect(translate('sw', 'connectFarm')).toBe('Unganisha shamba hili');
    expect(translate('en', 'accountRetry')).toBe('Check again');
    expect(translate('sw', 'accountRetry')).toBe('Kagua tena');
  });
});
