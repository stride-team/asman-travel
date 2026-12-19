import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { base, browserLogin, finish, jsonRequest, operatorSession, url, verify } from './qa-lib.mjs';

const db = process.env.QA_DISPOSABLE_DB === '1';
const trace = randomUUID().slice(0, 8);
const slug = `asman-e2e-${trace}`;
const tourTitle = `Тестовый экспресс ${trace}`;
const guestName = `Тестовый турист ${trace}`;
const future = new Date(Date.now() + 18 * 86_400_000).toISOString().slice(0, 10);
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});
const errors = [];
const requests = [];
const ctx = await browser.newContext({ baseURL: base.origin, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
await ctx.route('**/*', route => {
  const parsed = new URL(route.request().url());
  return parsed.origin === base.origin || ['data:', 'blob:'].includes(parsed.protocol) ? route.continue() : route.abort();
});
async function setupPage() {
  const p = await ctx.newPage();
  p.setDefaultTimeout(10000);
  p.on('pageerror', error => errors.push(error.message));
  p.on('request', request => requests.push([request.method(), new URL(request.url()).pathname]));
  return p;
}
const traveler = await setupPage();
const visible = locator => locator.waitFor({ state: 'visible' });
const hidden = locator => locator.waitFor({ state: 'hidden' });
const waitApi = (p, path, method) => p.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === method);
const visit = async (p, path, status = 200) => {
  const r = await p.goto(url(path), { waitUntil: 'networkidle', timeout: 15000 });
  assert.equal(r?.status(), status, `HTTP ${path}`);
};
let admin;
let mayWrite = false;
let attemptedTour = false;
let createdLead;
let manager;

try {
  if (!db) {
    await verify('Нет БД: каталог и горящие туры показывают честное пустое состояние', async () => {
      for (const path of ['/tours/', '/hot-tours/']) {
        await visit(traveler, path);
        await visible(traveler.locator('[data-catalog-state]'));
        assert.equal(await traveler.locator('[data-tour-list] article').count(), 0);
        assert.match(await traveler.locator('[data-catalog-state]').innerText(), /нет|пока|не опубликова/i);
      }
      await visit(traveler, '/tours/asman-e2e-nonexistent/', 404);
    });
    await verify('Нет БД: форма не собирает данные и не выдаёт ложный успех', async () => {
      await visit(traveler, '/trip-planner/?region=turkey&travelers=3&budget=100000');
      const unavailable = traveler.locator('[data-planner-unavailable]');
      await visible(unavailable);
      await hidden(traveler.locator('[data-planner-form]'));
      await hidden(traveler.locator('[data-planner-done]'));
      assert.ok(await unavailable.locator('a[href="/contacts/"], a[href="https://www.instagram.com/asmantravel_jld/"]').first().isVisible());
      assert.equal(requests.filter(([m, path]) => m === 'POST' && path === '/api/v1/leads').length, 0);
    });
  } else {
    await verify('Редактор пустого каталога открывается под учётной записью', async () => {
      assert.equal((await jsonRequest('/readyz')).status, 200);
      admin = await operatorSession();
      const initial = await jsonRequest('/api/admin/tours', admin);
      assert.equal(initial.status, 200);
      assert.deepEqual(initial.data.tours, [], 'Real browser tests require a clean disposable catalog');
      manager = await setupPage();
      await manager.setViewportSize({ width: 1280, height: 900 });
      await visit(manager, '/admin/');
      await browserLogin(manager);
      await manager.getByRole('button', { name: 'Предложения', exact: true }).click();
      mayWrite = true;
    });
    if (mayWrite) {
      await verify('Редактор публикует подтверждённое предложение без вымышленной цены', async () => {
        const form = manager.locator('#admin-tour-form');
        if (!await form.isVisible()) await manager.getByRole('button', { name: /нов[оеый]+ (?:предложение|тур)|добавить (?:предложение|тур)/i }).first().click();
        await visible(form);
        await form.locator('[name="title"]').fill(tourTitle);
        await form.locator('[name="slug"]').fill(slug);
        await form.locator('[name="region"]').selectOption('turkey');
        await form.locator('[name="destination"]').fill('Изолированный тест направления');
        await form.locator('[name="departureCity"]').fill('Бишкек');
        await form.locator('[name="departureDate"]').fill(future);
        await form.locator('[name="nights"]').fill('7');
        await form.locator('[name="travelersMax"]').fill('4');
        await form.locator('[name="source"]').fill('Подтверждение QA: не реальное предложение');
        await form.locator('[name="hot"]').check();
        const stored = waitApi(manager, '/api/v1/admin/tours', 'POST');
        attemptedTour = true;
        await manager.locator('#admin-publish').click();
        const response = await stored;
        assert.equal(response.status(), 201, await response.text());
        const publicly = await jsonRequest(`/api/tours/${slug}`);
        assert.equal(publicly.status, 200);
        assert.equal(publicly.data.tour.priceAmount, null);
      });
      if (attemptedTour && (await jsonRequest(`/api/tours/${slug}`)).status === 200) {
        await verify('Поиск, фильтр, избранное и карточка опубликованного тура', async () => {
          await visit(traveler, '/tours/?region=egypt');
          await visible(traveler.locator('[data-catalog-state]'));
          assert.equal(await traveler.locator('[data-tour-list] article').count(), 0);
          await visit(traveler, '/hot-tours/');
          const card = traveler.locator('[data-tour-list] article').filter({ hasText: tourTitle });
          await visible(card);
          assert.match(await card.innerText(), /По запросу/i);
          const favorite = card.getByRole('button', { name: /Избранное/i });
          await favorite.click();
          assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
          await traveler.reload({ waitUntil: 'networkidle' });
          await visible(card);
          assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
          await visit(traveler, '/favorites/');
          await visible(card);
          const detail = card.locator(`a[href="/tours/${slug}/"]`).first();
          await detail.click();
          assert.equal(new URL(traveler.url()).pathname, `/tours/${slug}/`);
          await visible(traveler.getByRole('heading', { name: tourTitle, level: 1 }));
        });
        await verify('Восемь шагов: предзаполнение, валидация и запись заявки с ID', async () => {
          await visit(traveler, `/trip-planner/?region=turkey&departureCity=Bishkek&dates=${future}&nights=7&adults=2&children=1&budget=100000&currency=KGS&travelStyle=family&tour=${slug}`);
          const form = traveler.locator('[data-planner-form]');
          await visible(form);
          assert.equal(await form.locator('input[name="region"]:checked').inputValue(), 'turkey');
          const next = form.locator('[data-next]');
          async function to(step) { await next.click(); await visible(form.locator(`[data-step="${step}"]`)); }
          await to('city');
          assert.equal(await form.locator('[name="departureCity"]').inputValue(), 'Bishkek');
          await to('dates');
          assert.equal(await form.locator('[name="dates"]').inputValue(), future);
          await to('nights');
          assert.equal(await form.locator('[name="nights"]').inputValue(), '7');
          await to('party');
          assert.equal(await form.locator('[name="adults"]').inputValue(), '2');
          const child = form.locator('[name="children"]');
          assert.equal(await child.inputValue(), '1');
          await child.fill('29');
          await next.click();
          await visible(form.locator('[data-step=party]'));
          assert.ok(await form.locator('[name=adults]').evaluate(el => !el.validity.valid));
          await child.fill('1');
          await to('budget');
          assert.equal(await form.locator('[name="budget"]').inputValue(), '100000');
          assert.equal(await form.locator('[name="currency"]').inputValue(), 'KGS');
          await to('style');
          assert.equal(await form.locator('[name="travelStyle"]').inputValue(), 'family');
          await to('contact');
          const submit = form.locator('[data-submit]');
          await submit.click();
          assert.equal(await form.locator('[name="name"]').evaluate(input => input.validity.valueMissing && !!input.validationMessage && input === document.activeElement), true);
          assert.equal(requests.filter(([m, path]) => m === 'POST' && path === '/api/v1/leads').length, 0);
          await form.locator('[name="name"]').fill(guestName);
          await form.locator('[name="phone"]').fill('+12025550142');
          await form.locator('[name="comment"]').fill('Синтетическая QA-запись. Не связываться.');
          await submit.click();
          assert.equal(await form.locator('[name="consent"]').evaluate(input => input.validity.valueMissing && !!input.validationMessage && input === document.activeElement), true);
          assert.equal(requests.filter(([m, path]) => m === 'POST' && path === '/api/v1/leads').length, 0);
          await form.locator('[name="consent"]').check();
          const saved = waitApi(traveler, '/api/v1/leads', 'POST');
          await submit.click();
          const response = await saved;
          assert.equal(response.status(), 201, await response.text());
          createdLead = (await response.json()).id;
          assert.ok(Number.isSafeInteger(createdLead) && createdLead > 0);
          await visible(traveler.locator('[data-planner-done]'));
          assert.ok((await traveler.locator('[data-lead-reference]').innerText()).includes(String(createdLead)));
          assert.equal(requests.filter(([m, path]) => m === 'POST' && path === '/api/v1/leads').length, 1);
        });
        if (createdLead) {
          await verify('В CMS видна настоящая заявка, статус сохраняется, выход прячет данные', async () => {
            await manager.getByRole('button', { name: 'Заявки', exact: true }).click();
            const person = manager.getByRole('heading', { name: guestName, exact: true });
            await visible(person);
            const card = manager.locator(`#admin-lead-list [data-lead-id="${createdLead}"]`);
            for (const [label, value] of Object.entries({
              'Город вылета': 'Bishkek', 'Ночей': '7', 'Взрослых': '2',
              'Детей': '1', 'Туристов': '3', 'Валюта': 'KGS', 'Код тура': slug,
            })) {
              const field = card.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('+ dd');
              assert.equal((await field.textContent())?.trim(), value, `CMS lead field: ${label}`);
            }
            assert.match(await card.locator('dt').filter({ hasText: 'Вид отдыха' }).locator('+ dd').textContent(), /семейн/i);
            await card.locator('select[name="status"]').selectOption('contacted');
            const changed = waitApi(manager, `/api/v1/admin/leads/${createdLead}`, 'PATCH');
            await card.getByRole('button', { name: 'Сохранить статус', exact: true }).click();
            assert.equal((await changed).status(), 200);
            const leads = (await jsonRequest('/api/admin/leads', admin)).data.leads;
            const row = leads?.find(x => x.id === createdLead);
            assert.equal(row?.name, guestName);
            assert.equal(row?.tourSlug, slug);
            assert.equal(row?.status, 'contacted');
            assert.equal(row?.departureCity, 'Bishkek');
            assert.equal(row?.nights, 7);
            assert.equal(row?.adults, 2);
            assert.equal(row?.children, 1);
            assert.equal(row?.travelers, 3);
            assert.equal(row?.currency, 'KGS');
            assert.equal(row?.travelStyle, 'family');
            const logout = waitApi(manager, '/api/v1/admin/auth/logout', 'POST');
            await manager.locator('#admin-logout').click();
            assert.equal((await logout).status(), 204);
            await hidden(manager.locator('#admin-lead-list'));
            assert.deepEqual(await manager.evaluate(() => [sessionStorage.length, document.cookie]), [0, '']);
            assert.ok(!(await ctx.cookies()).some(cookie => cookie.name.includes('asman') && cookie.name.includes('session')));
          });
        }
      }
    }
  }
  await verify('Нет необработанных исключений JavaScript в кликах и отправке', async () => assert.deepEqual(errors, []));
} finally {
  if (attemptedTour && admin) {
    const existing = (await jsonRequest('/api/admin/tours', admin)).data.tours?.find(x => x.slug === slug);
    if (existing) {
      await verify('Тестовый тур удалён из изолированной редакции', async () => {
        const deleted = await jsonRequest(`/api/admin/tours/${slug}`, { ...admin, method: 'DELETE' });
        assert.ok([200, 204].includes(deleted.status));
        assert.equal((await jsonRequest(`/api/tours/${slug}`)).status, 404);
      });
    }
  }
  await ctx.close();
  await browser.close();
  await finish(db ? 'flow-database' : 'flow-no-database', { isolatedDatabase: db });
}
