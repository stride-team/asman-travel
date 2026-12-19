import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { base, blockNonLoopback, finish, url, verify } from './qa-lib.mjs';

const database = process.env.QA_DISPOSABLE_DB === '1';
// Additional locales ship only when deliberately enabled in a separate review build.
const optIn = process.env.QA_EXPECT_LOCALES === '1';
const langs = optIn ? [['ru', ''], ['ky', '/kg'], ['en', '/en']] : [['ru', '']];
const canonicalPaths = { '/find/': '/trip-planner/', '/hot/': '/hot-tours/' };
const editorial = [
  '/', '/destinations/', '/destinations/turkey/', '/destinations/egypt/',
  '/destinations/asia/', '/destinations/europe/', '/contacts/', '/about/',
  '/services/', '/privacy/', '/journal/', '/journal/budget/', '/journal/dates/',
  '/journal/packing/', '/journal/hotel/', '/journal/preparation/', '/reviews/',
  '/services/trip-selection/', '/services/hot-tours/',
];
const dynamic = ['/tours/', '/hot/', '/hot-tours/', '/tour/', '/find/', '/trip-planner/', '/favorites/'];
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});
const context = await browser.newContext({
  baseURL: base.origin, viewport: { width: 390, height: 844 },
  reducedMotion: 'reduce', serviceWorkers: 'block',
});
await blockNonLoopback(context);
const page = await context.newPage();
page.setDefaultTimeout(7000);
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));
async function visit(path, lang) {
  const response = await page.goto(url(path), { waitUntil: 'domcontentloaded', timeout: 12000 });
  assert.equal(response?.status(), 200, path);
  assert.equal(await page.locator('html').getAttribute('lang'), lang, path);
  assert.equal(new URL(page.url()).pathname, path.split('?', 1)[0], path);
}
try {
  if (!database) {
    const localized = new Map();
    // Record actual title/heading text for each locale; merely changing lang= is insufficient.
    for (const [lang, prefix] of langs) {
      await verify(`${lang}: локализованы все ${editorial.length + dynamic.length} открытых страниц`, async () => {
        for (const suffix of [...editorial, ...dynamic]) {
          const route = prefix + suffix;
          await visit(route, lang);
          const h1 = (await page.locator('h1').allTextContents()).map(t => t.trim()).filter(Boolean);
          const title = (await page.title()).trim();
          const description = await page.locator('meta[name=description]').first().getAttribute('content', { timeout: 1500 });
          assert.equal(h1.length, 1, `${route}: needs a single main heading`);
          assert.ok(title.length >= 8 && (description || '').length >= 15, `${route}: missing title/description`);
          if (lang === 'ru') localized.set(suffix, new Set([title + '\n' + h1[0]]));
          else {
            const seen = localized.get(suffix);
            assert.ok(seen && !seen.has(title + '\n' + h1[0]), `${route}: repeated another locale's page copy`);
            seen.add(title + '\n' + h1[0]);
          }
          const canonical = await page.locator('link[rel=canonical]').getAttribute('href', { timeout: 1500 }).catch(() => null);
          // Standalone QA builds pass SITE_URL; donor artifacts without SITE_URL legitimately omit SEO URLs.
          if (canonical && !['/tour/'].includes(suffix)) {
            const canonicalSuffix = canonicalPaths[suffix] || suffix;
            assert.equal(new URL(canonical).pathname, prefix + canonicalSuffix, `${route}: wrong canonical`);
            for (const [locale, folder] of (optIn ? langs : [])) {
              const alt = await page.locator(`link[rel=alternate][hreflang="${locale}"]`).getAttribute('href', { timeout: 1500 });
              assert.equal(new URL(alt).pathname, folder + canonicalSuffix, `${route}: misplaced ${locale} alternate`);
            }
          }
          const width = await page.evaluate(async () => {
            await document.fonts.ready;
            return [document.documentElement.scrollWidth, document.documentElement.clientWidth];
          });
          assert.ok(width[0] <= width[1] + 2, `${route}: unexpected horizontal overflow (${width})`);
        }
      });
    }
    if (!optIn) {
      await verify('Публичная сборка только на русском; нет переключателя и hreflang', async () => {
        for (const path of ['/', '/tours/', '/journal/', '/contacts/']) {
          await visit(path, 'ru');
          for (const selector of ['[data-language-switcher]', 'a[hreflang]', 'link[hreflang]', 'meta[property="og:locale:alternate"]']) {
            assert.equal(await page.locator(selector).count(), 0, `${path}: exposed dormant language UI/metadata (${selector})`);
          }
        }
        const sitemap = await (await fetch(url('/sitemap.xml'))).text();
        assert.doesNotMatch(sitemap, /\/(?:kg|en)\//, 'Sitemap contains dormant locales');
        assert.doesNotMatch(sitemap, /\/admin\//, 'Sitemap contains staff entrypoint');
        for (const path of ['/en/', '/kg/', '/en/trip-planner/', '/kg/journal/']) {
          const response = await page.goto(url(path), { waitUntil: 'domcontentloaded' });
          assert.equal(response?.status(), 404, `${path}: optional language accidentally published`);
          assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
        }
      });
    }
    for (const [lang, prefix] of langs.filter(([lang]) => lang !== 'ru')) {
      await verify(`${lang}: язык меняется на том же маршруте; меню сохраняет язык`, async () => {
        await visit(prefix + '/contacts/', lang);
        const localTour = page.locator(`header a[href="${prefix}/tours/"]`).first();
        assert.ok(await localTour.count(), 'Localized tours link missing from navigation');
        const nextPrefix = lang === 'ky' ? '/en' : '/kg';
        const choose = page.locator('details[data-language-switcher] > summary').filter({ visible: true }).first();
        if (!await choose.count()) await page.locator('header .site-menu > summary').first().click();
        await choose.click();
        const targetLanguage = lang === 'ky' ? 'en' : 'ky';
        const sibling = page.locator(`a[data-language-link][hreflang="${targetLanguage}"][href="${nextPrefix}/contacts/"]`).filter({ visible: true });
        await sibling.first().click();
        assert.equal(new URL(page.url()).pathname, nextPrefix + '/contacts/');
        assert.equal(await page.locator('html').getAttribute('lang'), targetLanguage);
      });
    }
  }
  for (const [lang, prefix] of langs) {
    await verify(`${lang}: форма ${database ? 'с доступной БД и корректным предзаполнением' : 'без БД не собирает данные'}`, async () => {
      await visit(prefix + '/trip-planner/?region=egypt&adults=2&children=1', lang);
      const form = page.locator('[data-planner-form]');
      if (!database) {
        await page.locator('[data-planner-unavailable]').waitFor({ state: 'visible' });
        assert.ok(!await form.isVisible());
      } else {
        await form.waitFor({ state: 'visible' });
        assert.equal(await form.locator('[name=region]:checked').inputValue(), 'egypt');
        for (const step of ['city','dates','nights','party','budget','style','contact']) {
          await form.locator('[data-next]').click();
          await form.locator(`[data-step=${step}]`).waitFor({ state: 'visible' });
          if (step === 'party') {
            assert.equal(await form.locator('[name=adults]').inputValue(), '2');
            assert.equal(await form.locator('[name=children]').inputValue(), '1');
          }
        }
        assert.ok(await form.locator('[name=consent]').isVisible(), 'Consent required in every language');
        assert.ok((await form.locator('[name=consent]').evaluate(el => el.labels?.[0]?.textContent?.trim().length)) > 10, 'Missing translated consent label');
        assert.ok(await form.locator(`[data-step=contact] a[href="${prefix}/privacy/"]`).count(), 'Consent does not use localized privacy policy');
      }
    });
  }
  await verify('Нет исключений JavaScript при навигации по опубликованным маршрутам', async () => {
    assert.deepEqual(pageErrors, []);
  });
} finally {
  await context.close();
  await browser.close();
  await finish(database ? 'locales-database' : 'locales-no-database', { languages: langs.map(([lang]) => lang) });
}
