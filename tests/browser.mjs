import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { base, finish, out, url, verify } from './qa-lib.mjs';

const require = createRequire(import.meta.url);
const axe = require.resolve('axe-core/axe.min.js');
const capture = process.argv.includes('--screenshots');
const collectOnly = process.argv.includes('--capture-only');
const shouldCapture = capture || collectOnly;
const quick = process.argv.includes('--quick');
const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };
const widths = quick ? [320, 390, 768, 1024, 1440] : [320, 360, 375, 390, 430, 768, 1024, 1280, 1440, 1920, 2560];
const pages = [
  ['home', '/'], ['destinations', '/destinations/'], ['turkey', '/destinations/turkey/'],
  ['egypt', '/destinations/egypt/'], ['asia', '/destinations/asia/'], ['europe', '/destinations/europe/'],
  ['tours', '/tours/'], ['tour-empty', '/tour/'], ['hot', '/hot-tours/'], ['find', '/trip-planner/'],
  ['favorites', '/favorites/'], ['services', '/services/'], ['service-hot', '/services/hot-tours/'],
  ['service-selection', '/services/trip-selection/'],
  ['about', '/about/'], ['reviews', '/reviews/'], ['journal', '/journal/'],
  ['guide-budget', '/journal/budget/'], ['guide-dates', '/journal/dates/'], ['guide-packing', '/journal/packing/'],
  ['guide-hotel', '/journal/hotel/'], ['guide-preparation', '/journal/preparation/'],
  ['contacts', '/contacts/'], ['privacy', '/privacy/'], ['admin', '/admin/'],
  ['404', '/not-found-asman-qa/', 404],
];
const noVehicles = /\b(?:lorem ipsum|car rental|rent a car)\b|аренд[аыу]\s+(?:авто|машин)|каталог\s+(?:авто|машин)|трансфер(?:ы|ов|ами)?(?:\s|[,.!?:;]|$)/iu;
const badAssetHosts = new Set();
const links = new Set();
const titles = new Map();
const brokenAssets = new Set();
const runtimeErrors = new Set();
const violations = [];
let responsive = 0;
let accessibility = 0;
let screenshots = 0;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: resolve(process.env.CHROMIUM_PATH) } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});
if (shouldCapture) await mkdir(join(out, 'screenshots'), { recursive: true });

async function pageContext(opts = {}) {
  const ctx = await browser.newContext({
    baseURL: base.origin, viewport: desktop, reducedMotion: 'reduce', serviceWorkers: 'block', ...opts,
  });
  if (!collectOnly && opts.javaScriptEnabled !== false) await ctx.addInitScript({ path: axe });
  await ctx.route('**/*', route => {
    const req = route.request();
    const parsed = new URL(req.url());
    if (parsed.origin === base.origin || ['data:', 'blob:'].includes(parsed.protocol)) return route.continue();
    badAssetHosts.add(`${req.resourceType()}: ${parsed.hostname}`);
    return route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', err => runtimeErrors.add(err.message));
  page.on('console', message => {
    if (message.type() === 'error' && !/^Failed to load resource:/.test(message.text())) runtimeErrors.add(message.text());
  });
  page.on('response', res => {
    const k = res.request().resourceType();
    if (res.status() >= 400 && ['stylesheet', 'script', 'image', 'font'].includes(k)) brokenAssets.add(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return { ctx, page };
}

async function go(page, path, status = 200) {
  const res = await page.goto(url(path), { waitUntil: 'networkidle', timeout: 15000 });
  assert.equal(res?.status(), status, `HTTP ${path}`);
  return res;
}

async function capturePage(id, page, label) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const image of document.images) image.loading = 'eager';
    await Promise.allSettled([...document.images].map(image => image.decode()));
  });
  await page.screenshot({ path: join(out, 'screenshots', `${id}-${label}.png`), fullPage: true, animations: 'disabled' });
  screenshots++;
}

async function checkAxe(page, id) {
  const result = await page.evaluate(async () => {
    if (!globalThis.axe) throw new Error('Axe preload unavailable');
    const data = await globalThis.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return data.violations.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  });
  accessibility++;
  for (const violation of result) violations.push({ page: id, ...violation });
  return result;
}

async function checkOverflow(page, id, view) {
  await page.setViewportSize(view);
  const data = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await document.fonts.ready;
    const max = document.documentElement.clientWidth;
    const excess = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - max;
    const offenders = excess > 2
      ? [...document.querySelectorAll('main *, header *, footer *')].filter(el => {
          const box = el.getBoundingClientRect();
          return box.width > 1 && (box.right > max + 2 || box.left < -2) && getComputedStyle(el).visibility !== 'hidden';
        }).slice(0, 7).map(el => el.localName + (el.id ? '#' + el.id : el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : ''))
      : [];
    return { excess, offenders };
  });
  responsive++;
  return data.excess > 2 ? `${id} ${view.width}×${view.height}: +${data.excess}px (${data.offenders.join(', ')})` : '';
}

try {
  const { ctx, page } = await pageContext();
  try {
    for (const [id, path, status, language = "ru"] of pages) {
      await verify(`Страница: ${path}`, async () => {
        await page.setViewportSize(desktop);
        const res = await go(page, path, status ?? 200);
        const meta = await page.evaluate(() => {
          const main = document.querySelector('main') || document.body;
          return {
            title: document.title,
            lang: document.documentElement.lang,
            mainCount: document.querySelectorAll('main').length,
            h1: [...document.querySelectorAll('h1')].map(el => el.textContent.trim()),
            description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
            robots: document.querySelector('meta[name="robots"]')?.getAttribute('content'),
            body: main.innerText,
            hrefs: [...document.querySelectorAll('a[href]')].map(el => el.getAttribute('href')),
            images: [...document.images].filter(img => img.loading !== 'lazy' && img.complete && img.naturalWidth === 0 && (img.currentSrc || img.src || !img.hidden)).map(img => img.currentSrc || img.src),
          };
        });
        assert.equal(meta.lang, language);
        assert.equal(meta.mainCount, 1);
        assert.equal(meta.h1.length, 1, `${id} should have one h1`);
        assert.ok(meta.h1[0]?.length >= 2, 'Main heading is empty');
        assert.ok(meta.title.length >= 8, 'Title missing');
        assert.ok(!meta.images.length, `Broken eager images: ${meta.images.join(' ')}`);
        if (!['admin', '404'].includes(id)) {
          assert.ok((meta.description || '').trim().length >= 20, 'Meaningful meta description required');
          assert.ok(!titles.has(meta.title), `Duplicate title with ${titles.get(meta.title)}`);
          titles.set(meta.title, id);
        }
        if (id === 'admin') assert.match(meta.robots || res.headers()['x-robots-tag'] || '', /noindex/i);
        if (!['admin', '404'].includes(id)) assert.doesNotMatch(meta.body, noVehicles, `Unconfirmed service or placeholder: ${id}`);
        if (id === 'home') assert.match(meta.body, /Улетишь\s+дешевле,?\s+чем\s+думаешь/i);
        if (id === 'contacts') {
          assert.ok(meta.hrefs.some(h => h.includes('instagram.com/asmantravel_jld')));
          assert.ok(meta.hrefs.some(h => h.includes('2gis.kg') && h.includes('70000001096954919')));
          assert.ok(!meta.hrefs.some(h => h.startsWith('tel:') || h.includes('wa.me')), 'No phone/WhatsApp numbers are confirmed for this brief');
        }
        if (id === 'reviews') assert.equal(await page.locator('[itemtype$="Review"], [itemprop="reviewRating"]').count(), 0, 'No genuine client testimonials or ratings supplied');
        for (const href of meta.hrefs) {
          if (href.startsWith('/') && !href.startsWith('//')) links.add(href.split('#', 1)[0]);
        }
        if (shouldCapture) await capturePage(id, page, 'desktop');
        if (!collectOnly) {
          await verify(`Ширины: ${id}`, async () => {
            const errors = [];
            for (const width of widths) {
              const error = await checkOverflow(page, id, { width, height: width < 768 ? 844 : 900 });
              if (error) errors.push(error);
            }
            const landscapeError = await checkOverflow(page, id, { width: 844, height: 390 });
            if (landscapeError) errors.push(landscapeError);
            assert.equal(errors.length, 0, errors.join('\n'));
          });
        }
        await page.setViewportSize(mobile);
        if (shouldCapture) await capturePage(id, page, 'mobile');
        if (!collectOnly && (!quick || ['home', 'tours', 'find', 'admin'].includes(id))) {
          await verify(`WCAG axe: ${id} 390px`, async () => {
            const problems = await checkAxe(page, id + '-mobile');
            assert.equal(problems.length, 0, problems.map(v => `${v.id} (${v.impact}; ${v.nodes.map(n => n.target.join(' ')).slice(0,4).join(', ')})`).join('\n'));
          });
        }
        if (!collectOnly && (!quick || ['home', 'tours', 'find', 'admin'].includes(id))) {
          await page.setViewportSize(desktop);
          await verify(`WCAG axe: ${id} 1440px`, async () => {
            const problems = await checkAxe(page, id + '-desktop');
            assert.equal(problems.length, 0, problems.map(v => `${v.id} (${v.impact}; ${v.nodes.map(n => n.target.join(' ')).slice(0,4).join(', ')})`).join('\n'));
          });
        }
        return meta.h1[0];
      });
    }
  } finally { await ctx.close(); }

  if (!collectOnly) {
    await verify('Внутренние ссылки и ресурсы отдаются локально', async () => {
      const bad = [];
      const valid = [...links].filter(href => !href.startsWith('/api/') && !href.includes('not-found-asman-qa'));
      for (let i = 0; i < valid.length; i += 8) {
        await Promise.all(valid.slice(i, i+8).map(async href => {
          const response = await fetch(url(href), { redirect: 'manual' });
          if (response.status === 200) return;
          if ([301, 302, 307, 308].includes(response.status)) {
            const target = new URL(response.headers.get('location'), base);
            if (target.origin === base.origin && (await fetch(target, { redirect: 'error' })).status === 200) return;
          }
          bad.push(`${href} ${response.status}`);
        }));
      }
      assert.equal(bad.length, 0, bad.join(', '));
      assert.equal(brokenAssets.size, 0, [...brokenAssets].join(', '));
      return `${valid.length} unique internal targets`;
    });

    await verify('Клавиатурное меню на мобильном', async () => {
      const { page, ctx } = await pageContext({ viewport: mobile });
      try {
        await go(page, '/');
        await page.keyboard.press('Tab');
        const first = await page.locator(':focus').getAttribute('href');
        assert.ok(first?.startsWith('#'), 'First focus should offer a skip link');
        const menu = page.locator('header details summary').first();
        await menu.focus();
        await page.keyboard.press('Enter');
        assert.equal(await menu.locator('..').getAttribute('open'), '');
        await page.keyboard.press('Escape');
        assert.equal(await menu.locator('..').getAttribute('open'), null);
        assert.equal(await menu.evaluate(el => el === document.activeElement), true);
        await menu.click();
        await page.getByRole('navigation', { name: /мобильная/i }).getByRole('link', { name: 'Туры', exact: true }).click();
        assert.equal(new URL(page.url()).pathname, '/tours/');
      } finally { await ctx.close(); }
    });

    await verify('Глобус в режиме уменьшенного движения переключает карту и направление', async () => {
      const { page, ctx } = await pageContext({ viewport: mobile });
      try {
        await go(page, '/');
        const button = page.locator('[data-globe-destination="egypt"]');
        await button.focus();
        await page.keyboard.press('Enter');
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('[data-globe-destination="turkey"]').getAttribute('aria-pressed'), 'false');
        assert.equal(await page.locator('[data-globe-link]').getAttribute('href'), '/destinations/egypt/');
        assert.equal(await page.locator('[data-asman-globe]').getAttribute('data-globe-mode'), 'map');
        const bodyMotion = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
        assert.equal(bodyMotion, 'auto', 'Reduced-motion mode must not force animated scrolling');
      } finally { await ctx.close(); }
    });

    await verify('Сайт без JavaScript оставляет чтение и контакты', async () => {
      const { page, ctx } = await pageContext({ viewport: mobile, javaScriptEnabled: false });
      try {
        await go(page, '/');
        await page.getByRole('heading', { level: 1 }).waitFor();
        await page.locator('header details summary').first().click();
        await page.getByRole('navigation', { name: /мобильная/i }).getByRole('link', { name: 'Контакты', exact: true }).click();
        assert.equal(new URL(page.url()).pathname, '/contacts/');
        assert.ok(await page.getByRole('link', { name: /Instagram/i }).count() >= 1);
      } finally { await ctx.close(); }
    });

    await verify('Нет ошибок JavaScript и неожиданных внешних загрузок', async () => {
      assert.equal(runtimeErrors.size, 0, [...runtimeErrors].join('; '));
      assert.equal(badAssetHosts.size, 0, [...badAssetHosts].join('; '));
    });
  }
} finally {
  await browser.close();
  await finish(collectOnly ? 'screenshots' : 'browser', {
    responsive, accessibility, screenshots, internalLinks: links.size,
    chromium: browser.version(), violations, brokenAssets: [...brokenAssets], runtimeErrors: [...runtimeErrors],
  });
}
