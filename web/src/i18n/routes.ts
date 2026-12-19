/** Page locale is encoded in the URL; Russian keeps the existing unprefixed paths. */
export const locales = ['ru', 'ky', 'en'] as const;
export type Locale = typeof locales[number];

export const localeInfo = {
  ru: { prefix: '', native: 'Русский', format: 'ru-KG', og: 'ru_KG' },
  ky: { prefix: '/kg', native: 'Кыргызча', format: 'ky-KG', og: 'ky_KG' },
  en: { prefix: '/en', native: 'English', format: 'en-GB', og: 'en_GB' },
} as const satisfies Record<Locale, { prefix: string; native: string; format: string; og: string }>;

const localizablePatterns = [
  /^\/$/,
  /^\/(?:about|contacts|destinations|favorites|find|hot|hot-tours|journal|privacy|reviews|services|tour|tours|trip-planner)\/$/,
  /^\/destinations\/(?:turkey|egypt|asia|europe)\/$/,
  /^\/journal\/[a-z\d]+(?:-[a-z\d]+)*\/$/,
  /^\/services\/(?:trip-selection|hot-tours)\/$/,
  /^\/404\/$/,
  /^\/tours\/[a-z\d]+(?:-[a-z\d]+)*\/$/,
];

export function localeFromPath(pathname: string): Locale {
  if (/^\/kg(?:\/|$)/.test(pathname)) return 'ky';
  if (/^\/en(?:\/|$)/.test(pathname)) return 'en';
  return 'ru';
}

export function stripLocale(pathname: string): string {
  const path = pathname.replace(/^\/(?:kg|en)(?=\/|$)/, '') || '/';
  return path;
}

export function normalizePagePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') + '/';
}

export function canonicalPagePath(pathname: string): string {
  const route = normalizePagePath(stripLocale(pathname));
  if (route === '/hot/') return '/hot-tours/';
  if (route === '/find/') return '/trip-planner/';
  return route;
}

/** Prefix only internal page URLs. Asset paths, fragments and external URLs pass through. */
export function localizePath(path: string, locale: Locale): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  const delimiter = path.search(/[?#]/);
  const base = delimiter < 0 ? path : path.slice(0, delimiter);
  const suffix = delimiter < 0 ? '' : path.slice(delimiter);
  const canonicalPath = canonicalPagePath(base);
  if (!localizablePatterns.some((pattern) => pattern.test(canonicalPath))) return path;
  return localeInfo[locale].prefix + canonicalPath + suffix;
}

export function isLocalizedPage(pathname: string): boolean {
  const route = canonicalPagePath(pathname);
  if (route === '/404/' || route === '/journal/story/') return false;
  if (route !== '/tours/' && route.startsWith('/tours/')) return false;
  if (route !== '/journal/' && route.startsWith('/journal/') && !/^\/journal\/(?:budget|dates|hotel|packing|preparation)\/$/.test(route)) return false;
  return localizablePatterns.some((pattern) => pattern.test(route));
}

export const withLocale = (locale: Locale) => (path: string) => localizePath(path, locale);
