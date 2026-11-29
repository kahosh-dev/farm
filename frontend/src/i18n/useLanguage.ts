import { useCallback, useState } from 'react';
import type { Language } from '@shamba/shared';
import { translate, type TranslationKey } from './translations';

const STORAGE_KEY = 'shamba-language';
function savedLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'sw' ? 'sw' : 'en';
  } catch {
    return 'en';
  }
}

export function useLanguage() {
  const [language, setLanguageState] = useState<Language>(savedLanguage);
  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* app remains usable if storage is unavailable */ }
  }, []);
  const t = useCallback((key: TranslationKey) => translate(language, key), [language]);
  return { language, setLanguage, t };
}
