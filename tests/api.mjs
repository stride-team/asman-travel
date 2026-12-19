import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checks, finish, jsonRequest, verify } from './qa-lib.mjs';

const token = process.env.QA_ADMIN_TOKEN || '';
const database = process.env.QA_DISPOSABLE_DB === '1';
assert.ok(!database || token.length >= 32, 'A test-only QA_ADMIN_TOKEN is required for disposable DB tests');
const smokeMode = database ? 'database' : 'no-database';

const trace = randomUUID().slice(0, 8);
const slug = `asman-qa-${trace}`;
const lead = {
  name: `Синтетическая заявка QA ${trace}`,
  phone: '+12025550142',
  region: 'turkey',
  budget: '100000 KGS',
  dates: 'Гибкие даты (QA)',
  travelers: 2,
  consent: true,
  comment: 'Изолированный QA; не контактировать.',
  website: '',
};
const t = new Date(Date.now() + 21 * 86_400_000).toISOString();
const sample = {
  slug,
  title: `ТЕСТ QA • только локально ${trace}`,
  region: 'turkey',
  destination: 'Тестовое направление',
  summary: 'Синтетическая запись. Не реальное предложение.',
  description: 'Создано только в одноразовой базе QA.',
  departureCity: 'Бишкек',
  departureDate: t.slice(0, 10),
  nights: 7,
  travelersMax: 4,
  priceAmount: null,
  priceCurrency: '',
  priceUnit: '',
  mealPlan: '',
  hotelStars: null,
  image: '/media/turkey.webp',
  hot: true,
  published: false,
  expiresAt: t.split('.')[0] + 'Z',
  source: '',
};
const admin = { token };
const tours = '/api/admin/tours';
let created = false;
let allowMutations = false;
let inserted;

await verify('Сервер отдаёт процессный healthcheck', async () => {
  const r = await jsonRequest('/healthz');
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'ok');
});
await verify('Готовность PostgreSQL и правдивый флаг формы', async () => {
  assert.equal((await jsonRequest('/readyz')).status, database ? 200 : 503);
  const config = await jsonRequest('/api/v1/config');
  assert.equal(config.status, 200);
  assert.equal(config.data.leadsEnabled, database);
});
await verify('Пустая база не демонстрирует вымышленных туров', async () => {
  for (const params of ['', '?hot=true', '?region=asia']) {
    const r = await jsonRequest('/api/tours' + params);
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.tours, []);
  }
  assert.equal((await jsonRequest('/api/tours/asman-missing-tour')).status, 404);
});
await verify('Админ-данные недоступны без права доступа', async () => {
  for (const path of [tours, '/api/admin/leads']) {
    const r = await jsonRequest(path);
    assert.ok([401, 503].includes(r.status), `${path}: ${r.status}`);
    assert.equal(r.data?.tours, undefined);
    assert.equal(r.data?.leads, undefined);
  }
});
if (!database) {
  await verify('Без базы валидная заявка не выдаёт ложный успех', async () => {
    const r = await jsonRequest('/api/leads', { method: 'POST', body: lead });
    assert.equal(r.status, 503);
    assert.equal(typeof r.data.error?.message, 'string');
    assert.equal(r.data.id, undefined);
  });
} else {
  await verify('Пустые админ-таблицы одноразовой БД', async () => {
    const [a,l] = await Promise.all([jsonRequest(tours, admin), jsonRequest('/api/admin/leads', admin)]);
    assert.equal(a.status, 200);
    assert.equal(l.status, 200);
    assert.deepEqual(a.data.tours, []);
    assert.deepEqual(l.data.leads, []);
    assert.equal((await jsonRequest('/api/admin/leads', { token: 'qa-incorrect-credential' })).status, 401);
    allowMutations = true;
  });
  if (allowMutations) {
    try {
      await verify('CMS сохраняет черновик без публичного доступа', async () => {
        const r = await jsonRequest(tours, { ...admin, method: 'POST', body: sample });
        created = r.status >= 200 && r.status < 300;
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal((await jsonRequest(`/api/tours/${slug}`)).status, 404);
        assert.equal((await jsonRequest(tours, admin)).data.tours[0].slug, slug);
      });
      if (created) {
        await verify('Для публикации требуется подтверждение источника', async () => {
          const r = await jsonRequest(`${tours}/${slug}`, { ...admin, method: 'PUT', body: { ...sample, published: true } });
          assert.equal(r.status, 422, JSON.stringify(r.data));
          assert.ok(r.data.error?.fields?.source);
          assert.equal((await jsonRequest(`/api/tours/${slug}`)).status, 404);
        });
        await verify('Подтверждённый тур появляется в выдаче и фильтруется', async () => {
          const r = await jsonRequest(`${tours}/${slug}`, { ...admin, method: 'PUT', body: { ...sample, published: true, source: 'Синтетический QA (не для публикации)' } });
          assert.equal(r.status, 200, JSON.stringify(r.data));
          const yes = await jsonRequest('/api/tours?hot=true&region=turkey&travelers=2');
          assert.deepEqual(yes.data.tours?.map(x => x.slug), [slug]);
          assert.equal(yes.data.tours[0].priceAmount, null);
          assert.ok(!Object.hasOwn(yes.data.tours[0], 'source'), 'Internal source must not be disclosed in public DTO');
          const no = await jsonRequest('/api/tours?region=egypt&travelers=2');
          assert.deepEqual(no.data.tours, []);
          const item = await jsonRequest(`/api/tours/${slug}`);
          assert.equal(item.status, 200);
          assert.equal(item.data.tour.slug, slug);
        });
        await verify('Заявка без согласия отклоняется с полевым сообщением', async () => {
          const invalid = await jsonRequest('/api/leads', { method: 'POST', body: { ...lead, consent: false } });
          assert.equal(invalid.status, 422, JSON.stringify(invalid.data));
          assert.ok(invalid.data.error?.fields?.consent);
          assert.deepEqual((await jsonRequest('/api/admin/leads', admin)).data.leads, []);
        });
        await verify('Реальная запись в PostgreSQL и защищённая выдача CMS', async () => {
          const r = await jsonRequest('/api/leads', { method: 'POST', body: { ...lead, tourSlug: slug } });
          assert.equal(r.status, 201, JSON.stringify(r.data));
          assert.ok(Number.isSafeInteger(r.data.id) && r.data.id > 0);
          inserted = r.data.id;
          const l = await jsonRequest('/api/admin/leads', admin);
          const entry = l.data.leads?.find(x => x.id === inserted);
          assert.ok(entry);
          assert.equal(entry.name, lead.name);
          assert.equal(entry.tourSlug, slug);
          assert.equal(entry.status, 'new');
        });
        await verify('Снятие с публикации скрывает тур и не уничтожает лид', async () => {
          const r = await jsonRequest(`${tours}/${slug}`, { ...admin, method: 'PUT', body: { ...sample, published: false } });
          assert.equal(r.status, 200, JSON.stringify(r.data));
          assert.deepEqual((await jsonRequest('/api/tours')).data.tours, []);
          assert.equal((await jsonRequest(`/api/tours/${slug}`)).status, 404);
          if (inserted) assert.ok((await jsonRequest('/api/admin/leads', admin)).data.leads?.some(x => x.id === inserted));
        });
      }
    } finally {
      if (created) {
        await verify('Синтетическая карточка удалена из тестового каталога', async () => {
          const r = await jsonRequest(`${tours}/${slug}`, { ...admin, method: 'DELETE' });
          assert.ok([200, 204].includes(r.status), `Unexpected delete response: ${r.status}`);
          assert.deepEqual((await jsonRequest(tours, admin)).data.tours, []);
        });
      }
    }
  }
}
assert.ok(checks.length >= 5);
await finish(`api-${smokeMode}`);
