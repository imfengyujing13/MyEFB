export type LocaleCode = 'zh-CN' | 'en' | 'es' | 'pt' | 'ar';

export interface LanguageMeta {
  code: LocaleCode;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
  ready: boolean;
}

export const LANGUAGE_REGISTRY: LanguageMeta[] = [
  { code: 'zh-CN', label: 'Chinese (Simplified)', nativeLabel: '中文', dir: 'ltr', ready: true },
  { code: 'en', label: 'English', nativeLabel: 'EN', dir: 'ltr', ready: true },
  { code: 'es', label: 'Spanish', nativeLabel: 'ES', dir: 'ltr', ready: false },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'PT', dir: 'ltr', ready: false },
  { code: 'ar', label: 'Arabic', nativeLabel: 'AR', dir: 'rtl', ready: false },
];
