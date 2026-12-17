import React, { createContext, useContext, useEffect, useState } from 'react';
import { en } from './locales/en';
import { TranslationDict, zhCN } from './locales/zh-CN';
import { LANGUAGE_REGISTRY, LocaleCode } from './types';

const LOCALE_STORAGE_KEY = 'myefb_locale_v2';

const LOCALE_MAP: Partial<Record<LocaleCode, TranslationDict>> = {
  'zh-CN': zhCN,
  en,
};

interface I18nContextValue {
  locale: LocaleCode;
  dir: 'ltr' | 'rtl';
  t: TranslationDict;
  setLocale: (code: LocaleCode) => void;
  toggleZhEn: () => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLocale(): LocaleCode {
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY) as LocaleCode | null;
    if (saved && LOCALE_MAP[saved]) return saved;
  } catch {
    // ignore
  }
  return 'zh-CN';
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<LocaleCode>(() => detectInitialLocale());

  const meta = LANGUAGE_REGISTRY.find((l) => l.code === locale) || LANGUAGE_REGISTRY[0];
  const dir = meta.dir;
  const t = LOCALE_MAP[locale] || zhCN;

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore
    }
  }, [locale, dir]);

  const setLocale = (code: LocaleCode) => {
    if (LOCALE_MAP[code]) {
      setLocaleState(code);
    }
  };

  const toggleZhEn = () => {
    setLocaleState((prev) => (prev === 'zh-CN' ? 'en' : 'zh-CN'));
  };

  return (
    <I18nContext.Provider value={{ locale, dir, t, setLocale, toggleZhEn }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside I18nProvider');
  }
  return ctx;
}
