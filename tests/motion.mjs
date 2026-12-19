import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { base, blockNonLoopback, finish, out, url, verify } from './qa-lib.mjs';

const args = ['--no-sandbox', '--disable-dev-shm-usage'];
const browser = await chromium.launch({ headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const hooks = {
  globe: '[data-asman-globe]', toggle: name => `[data-globe-destination="${name}"]`,
  link: '[data-globe-link]', canvas: '[data-globe-canvas]', stage: '[data-globe-stage]',
};
let actual3d = false;
const capture = process.argv.includes('--screenshots');
const captureStage = async (globe, name) => {
  if (!capture) return;
  const folder = join(out, 'screenshots');
  await mkdir(folder, { recursive: true });
  await globe.locator(hooks.stage).screenshot({ path: join(folder, name + '.png'), animations: 'disabled' });
};
async function inContext(options, action, targetBrowser = browser) {
  const context = await targetBrowser.newContext({ baseURL: base.origin, serviceWorkers: 'block', ...options });
  await blockNonLoopback(context);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await action(page);
  } finally { await context.close(); }
}
async function go(page, path = '/') {
  const response = await page.goto(url(path), { waitUntil: 'domcontentloaded', timeout: 12000 });
  assert.equal(response?.status(), 200);
}
async function turnGlobe(page, name) {
  const button = page.locator(hooks.toggle(name));
  await button.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(s => document.querySelector(s)?.getAttribute('aria-pressed') === 'true', hooks.toggle(name));
  assert.equal(await page.locator(hooks.globe + ' button[data-globe-destination][aria-pressed=true]').count(), 1, 'Each view exposes one selected destination');
  const href = await page.locator(hooks.link).getAttribute('href');
  assert.ok(href?.endsWith(`/destinations/${name}/`), 'Selected location links to its own content');
}

try {
  await verify('Тихий режим: видимая статическая карта и клавиатурный выбор', async () => {
    const copies = process.env.QA_EXPECT_LOCALES === '1' ? [['/', ''], ['/kg/', '/kg'], ['/en/', '/en']] : [['/', '']];
    for (const [path, prefix] of copies) {
      await inContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }, async page => {
        await go(page, path);
        const globe = page.locator(hooks.globe);
        await globe.locator(hooks.stage).scrollIntoViewIfNeeded();
        assert.ok(await globe.isVisible());
        await turnGlobe(page, 'egypt');
        assert.equal(await page.locator(hooks.link).getAttribute('href'), prefix + '/destinations/egypt/');
        assert.equal(await globe.getAttribute('data-globe-mode'), 'map');
        assert.ok(!await page.locator(hooks.canvas).first().isVisible(), 'Reduce Motion must not start 3D');
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto');
      });
    }
  });
  await verify('Без JavaScript глобус оставляет читаемый SVG и рабочую ссылку', async () => {
    await inContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false }, async page => {
      await go(page);
      const globe = page.locator(hooks.globe);
      await globe.locator(hooks.stage).scrollIntoViewIfNeeded();
      assert.ok(await globe.locator('svg.asman-globe__map').isVisible());
      const href = await globe.locator('[data-globe-nojs] a').first().getAttribute('href');
      assert.ok(await globe.locator('[data-globe-nojs] a').first().isVisible());
      assert.match(href || '', /^\/destinations\/(turkey|egypt|asia|europe)\/$/);
    });
  });
  await verify('Десктоп: настоящая отложенная Three.js сцена и выбор маршрута', async () => {
    let detail = 'WebGL2 unavailable on this test runtime; 2D behavior verified';
    await inContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' }, async page => {
      const bugs = [];
      const chunks = [];
      page.on('pageerror', error => bugs.push(error.message));
      page.on('request', request => { if (/asman-motion-renderer/.test(new URL(request.url()).pathname)) chunks.push(request.url()); });
      await go(page);
      const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
      assert.equal(await page.locator(hooks.globe).getAttribute('data-globe-mode'), 'map', 'Globe started before approaching the section');
      assert.equal(chunks.length, 0, 'The 3D renderer must not download before approaching the map');
      const globe = page.locator(hooks.globe);
      await globe.locator(hooks.stage).scrollIntoViewIfNeeded();
      if (webgl) {
        await page.locator(hooks.globe + '[data-globe-mode="3d"]').waitFor({ state: 'visible' });
        assert.ok(await page.locator(hooks.canvas).first().isVisible(), 'The Three.js scene did not render a canvas');
        assert.ok(chunks.length >= 1, 'The 3D renderer must be loaded as a separate chunk');
        await captureStage(globe, 'globe-3d-desktop');
        actual3d = true;
        detail = 'Real WebGL2 scene rendered via Chromium';
      } else {
        assert.notEqual(process.env.QA_REQUIRE_WEBGL, '1', 'WebGL2 required but unavailable in this runner');
        assert.ok(await globe.locator('svg.asman-globe__map').isVisible());
      }
      await turnGlobe(page, 'asia');
      await page.locator(hooks.link).click();
      await page.waitForURL(url('/destinations/asia/'));
      await page.goBack({ waitUntil: 'domcontentloaded' });
      await page.locator(hooks.globe).waitFor({ state: 'attached' });
      await page.locator(hooks.globe).locator(hooks.stage).scrollIntoViewIfNeeded();
      await turnGlobe(page, 'europe');
      assert.deepEqual(bugs, []);
    });
    return detail;
  });
  await verify('При отключённом WebGL десктоп сохраняет поиск направлений', async () => {
    const noGPU = await chromium.launch({ headless: true,
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: [...args, '--disable-webgl'],
    });
    try {
      await inContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' }, async page => {
        await go(page);
        const globe = page.locator(hooks.globe);
        await globe.locator(hooks.stage).scrollIntoViewIfNeeded();
        assert.equal(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2')), false);
        await turnGlobe(page, 'turkey');
        assert.equal(await globe.getAttribute('data-globe-mode'), 'map');
        assert.ok(!await page.locator(hooks.canvas).first().isVisible());
        await captureStage(globe, 'globe-svg-desktop');
      }, noGPU);
    } finally { await noGPU.close(); }
  });
} finally {
  await browser.close();
  await finish('motion', { actualWebGL2: actual3d });
}
