import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { base, browserLogin, finish, jsonRequest, operatorSession, url, verify } from './qa-lib.mjs';

assert.equal(process.env.QA_DISPOSABLE_DB, '1', 'Use an isolated disposable PostgreSQL database; media has no automatic deletion');
const admin = await operatorSession();
const collections = ['/api/admin/content/articles', '/api/admin/content/reviews', '/api/admin/media'];
for (const path of collections) {
  const result = await jsonRequest(path, admin);
  assert.equal(result.status, 200, 'CMS fixture API not available');
  assert.deepEqual(result.data.items, [], 'CMS flow requires a clean database');
}

const trace = randomUUID().slice(0, 8);
const article = 'qa-article-' + trace;
const review = 'qa-review-' + trace;
const articleName = 'Проверочный материал ' + trace;
const fixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABIAAAAMCAIAAADgcHrrAAAAGElEQVR4nGOMnbKBgXTARIaeUW2j2ogCAFE/AbkGTGrFAAAAAElFTkSuQmCC', 'base64');
const require = createRequire(import.meta.url);
const axe = require.resolve('axe-core/axe.min.js');
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});
const ctx = await browser.newContext({ baseURL: base.origin, viewport: { width: 320, height: 720 }, serviceWorkers: 'block' });
await ctx.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
await ctx.addInitScript({ path: axe });
const page = await ctx.newPage();
page.setDefaultTimeout(10000);
const errors = [];
page.on('pageerror', err => errors.push(err.message));
const button = name => page.getByRole('button', { name, exact: true });
const status = text => page.getByText(text, { exact: true }).waitFor({ state: 'visible' });
const editor = page.locator('#admin-content-form');

async function fillContent(slug, title) {
  await editor.locator('[name=slug]').fill(slug);
  await editor.locator('[name=title]').fill(title);
  await editor.locator('[name=body]').fill('Синтетический текст для проверки, не предложение агентства.');
  await editor.locator('[name=source]').fill('Изолированный тест CMS');
}

async function checkA11y() {
  const issue = await page.evaluate(async () =>
    (await globalThis.axe.run({ runOnly: {
      type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    } })).violations.map(v => v.id + ': ' + v.nodes.map(node => node.target.join(' ')).join(', ')));
  assert.deepEqual(issue, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

let entered = false;
try {
  await verify('Кабинет: защита API и доступность экрана управления', async () => {
    assert.equal((await jsonRequest('/api/admin/content/articles')).status, 401);
    const response = await page.goto(url('/admin/'));
    assert.equal(response.status(), 200);
    assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/);
    await browserLogin(page);
    entered = true;
    await checkA11y();
  });
  if (entered) {
    await verify('Материалы: черновик скрыт, публикация и снятие работают', async () => {
      await button('Материалы').click();
      await status('В этом разделе пока нет материалов.');
      await fillContent(article, articleName);
      await page.locator('#admin-content-save').click();
      await status('Черновик материала сохранён.');
      assert.equal((await jsonRequest('/api/v1/articles/' + article)).status, 404);
      const publicStory = '/journal/' + article + '/';
      assert.equal((await fetch(url(publicStory))).status, 404);
      await page.locator('#admin-content-publish').click();
      await status('Материал опубликован.');
      const publicly = await jsonRequest('/api/v1/articles/' + article);
      assert.equal(publicly.status, 200);
      assert.equal(publicly.data.item.title, articleName);
      assert.ok(!Object.hasOwn(publicly.data.item, 'source'));
      assert.ok(!Object.hasOwn(publicly.data.item, 'permissionConfirmed'));
      const publicPage = await ctx.newPage();
      try {
        assert.equal((await publicPage.goto(url(publicStory)))?.status(), 200);
        await publicPage.getByRole('heading', { level: 1, name: articleName }).waitFor({ state: 'visible' });
      } finally { await publicPage.close(); }
      await page.locator('#admin-content-unpublish').click();
      await status('Материал снят с публикации.');
      assert.equal((await jsonRequest('/api/v1/articles/' + article)).status, 404);
      assert.equal((await fetch(url(publicStory))).status, 404);
      await checkA11y();
    });
    await verify('Отзывы: публикация требует разрешения, удаление подтверждается', async () => {
      await page.locator('#admin-collection').selectOption('reviews');
      await status('В этом разделе пока нет материалов.');
      await fillContent(review, 'Синтетический отзыв ' + trace);
      await page.locator('#admin-content-publish').click();
      await status('Подтвердите разрешение клиента.');
      assert.equal((await jsonRequest('/api/v1/reviews/' + review)).status, 404);
      await page.locator('#admin-content-permission').check();
      await page.locator('#admin-content-publish').click();
      await status('Материал опубликован.');
      assert.equal((await jsonRequest('/api/v1/reviews/' + review)).status, 200);
      page.once('dialog', dialog => dialog.accept());
      await page.locator('#admin-content-delete').click();
      await status('Материал удалён.');
      assert.equal((await jsonRequest('/api/v1/reviews/' + review)).status, 404);
    });
    await verify('Изображения: загрузка тестового PNG, путь, ответ и доступность', async () => {
      await button('Изображения').click();
      await status('Пока нет загруженных изображений.');
      await page.locator('#admin-media-file').setInputFiles({
        name: 'cms-test-' + trace + '.png', mimeType: 'image/png', buffer: fixture,
      });
      await page.locator('#admin-media-upload').click();
      await status('Фото загружено. Скопируйте путь из первой карточки.');
      const path = await page.locator('#admin-photo-path-0').inputValue();
      assert.match(path, /^\/media\/[a-f0-9]{32}\.png$/);
      const result = await fetch(url(path));
      assert.equal(result.status, 200);
      assert.equal(result.headers.get('content-type'), 'image/png');
      assert.ok((await result.arrayBuffer()).byteLength > 15);
      await checkA11y();
    });
    await verify('Выход очищает интерфейс и не оставляет токен в хранилищах', async () => {
      await button('Выйти').click();
      await button('Войти').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#admin-media-list').textContent(), '');
      assert.equal(await page.locator('#admin-content-list').textContent(), '');
      assert.equal(await page.locator('#admin-auth [name=password]').inputValue(), '');
      assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, '']);
      assert.deepEqual(errors, []);
    });
  }
} finally {
  for (const [type, slug] of [['articles', article], ['reviews', review]]) {
    await jsonRequest('/api/admin/content/' + type + '/' + slug, { ...admin, method: 'DELETE' }).catch(() => {});
  }
  await browser.close();
  await finish('cms-flow', { scope: 'local disposable PostgreSQL', viewport: 320 });
}
