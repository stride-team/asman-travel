import { describe, expect, it } from 'vitest';
import { canonicalPagePath, isLocalizedPage, localeFromPath, localizePath } from '../src/i18n/routes';
import { localizedStaticPaths } from '../src/i18n/localized-pages';

describe('Asman public locales', () => {
  it('recognizes locale from complete URL segments only', () => {
    expect(localeFromPath('/kg/journal/')).toBe('ky');
    expect(localeFromPath('/en')).toBe('en');
    expect(localeFromPath('/english/')).toBe('ru');
  });

  it('maps aliases to the exact canonical suffix in the same locale', () => {
    expect(canonicalPagePath('/kg/hot')).toBe('/hot-tours/');
    expect(localizePath('/en/find?region=asia#form', 'ky')).toBe('/kg/trip-planner/?region=asia#form');
    expect(localizePath('/kg/services/trip-selection/', 'ru')).toBe('/services/trip-selection/');
  });

  it('preserves the details route when switching locale and leaves assets alone', () => {
    expect(localizePath('/tours/egypt-family/', 'en')).toBe('/en/tours/egypt-family/');
    expect(localizePath('/journal/my-story/', 'ky')).toBe('/kg/journal/my-story/');
    expect(localizePath('/media/egypt.webp', 'en')).toBe('/media/egypt.webp');
    expect(localizePath('//instagram.com/asmantravel_jld/', 'ky')).toBe('//instagram.com/asmantravel_jld/');
  });

  it('does not suggest indexed alternates for placeholder details or 404', () => {
    expect(isLocalizedPage('/kg/journal/budget/')).toBe(true);
    expect(isLocalizedPage('/en/journal/story/')).toBe(false);
    expect(isLocalizedPage('/tours/live-offer/')).toBe(false);
    expect(isLocalizedPage('/en/404/')).toBe(false);
  });

  it('generates translated editorial, catalog, utility and story shells', () => {
    const paths = localizedStaticPaths().map(route => route.params.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toEqual(expect.arrayContaining(['404', 'destinations/egypt', 'services/hot-tours', 'journal/story', 'journal/preparation', 'favorites', 'hot-tours', 'trip-planner']));
  });
});
