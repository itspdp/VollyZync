/**
 * Bilingual EN / HI (Conversational Devanagari) dictionary manager.
 */
const STORAGE_KEY = 'vz_lang_v2';
const dicts = { en: {}, hi: {} };
let currentLang = 'en';
const listeners = new Set();

export async function initI18n(defaultLang = 'en', baseUrl = '.') {
  const saved = localStorage.getItem(STORAGE_KEY);
  currentLang = (saved === 'hi' || saved === 'en') ? saved : (defaultLang === 'hi' ? 'hi' : 'en');
  const [enRes, hiRes] = await Promise.all([
    fetch(`${baseUrl}/js/i18n/en.json`).then((r) => r.json()).catch(() => ({})),
    fetch(`${baseUrl}/js/i18n/hi.json`).then((r) => r.json()).catch(() => ({}))
  ]);
  dicts.en = enRes || {};
  dicts.hi = hiRes || {};
  document.documentElement.lang = currentLang;
  return currentLang;
}

export function getLang() { return currentLang; }

export function setLang(lang) {
  const next = lang === 'hi' ? 'hi' : 'en';
  if (next === currentLang) return;
  currentLang = next;
  localStorage.setItem(STORAGE_KEY, next);
  document.documentElement.lang = next;
  for (const fn of listeners) fn(next);
}

export function toggleLang() { setLang(currentLang === 'en' ? 'hi' : 'en'); }

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function t(key, vars = null) {
  const raw = dicts[currentLang]?.[key] ?? dicts.en?.[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}
