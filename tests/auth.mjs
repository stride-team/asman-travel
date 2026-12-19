import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { authenticate, base, blockNonLoopback, browserLogin, finish, jsonRequest, operatorCredentials, url, verify } from './qa-lib.mjs';

const credentials = operatorCredentials();
const auth = '/api/v1/admin/auth';
const adminApi = '/api/v1/admin';
const wrongOrigin = 'https://unrelated.invalid';
const secure = process.argv.includes('--secure-cookie');
const makeAccount = role => ({
  username: 'qa-' + role + '-' + randomUUID().slice(0, 8),
  password: randomBytes(24).toString('hex'), role,
});

function checkCookie(attributes, cookieName, secureFlag) {
  assert.ok(attributes.startsWith(cookieName + '='), 'Session cookie name/prefix is incorrect');
  assert.ok(/;\s*HttpOnly\b/i.test(attributes), 'Sensitive session cookie must be HttpOnly');
  assert.ok(/;\s*SameSite=Strict\b/i.test(attributes), 'SameSite must be Strict');
  assert.ok(/;\s*Path=\/(?:;|$)/i.test(attributes), 'Session cookie path must be /');
  assert.equal(/;\s*Secure\b/i.test(attributes), secureFlag, 'Secure attribute must match intended mode');
  assert.ok(!/;\s*Domain=/i.test(attributes), 'Session cookie must be host-only');
}

if (secure) {
  assert.equal(base.protocol, 'https:');
  await verify('Production: CA-проверенный HTTPS, Secure __Host HttpOnly и SameSite=Strict', async () => {
    const result = await authenticate(credentials);
    assert.equal(result.status, 200);
    checkCookie(result.attributes, '__Host-asman_session', true);
    assert.equal(result.operator.role, 'admin');
    assert.equal((await jsonRequest(auth + '/session', result.session)).status, 200);
    const logout = await jsonRequest(auth + '/logout', { ...result.session, method: 'POST' });
    assert.equal(logout.status, 204);
    assert.equal((await jsonRequest(auth + '/session', result.session)).status, 401);
  });
  await finish('auth-secure-cookie', { transport: 'disposable HTTPS reverse proxy' });
} else {
  assert.equal(base.protocol, 'http:');
  let owner, ownerID, editor, manager, editorSession, managerSession;
  const editorCred = makeAccount('editor');
  const managerCred = makeAccount('manager');

  await verify('Сессия: нет доступа без входа; неверный пароль и посторонний Origin отклоняются', async () => {
    assert.equal((await jsonRequest(auth + '/session')).status, 401);
    const invalid = await authenticate({ ...credentials, password: randomBytes(24).toString('hex') });
    assert.equal(invalid.status, 401);
    assert.ok(!invalid.session.cookie);
    assert.equal((await authenticate(credentials, { origin: wrongOrigin })).status, 403);
  });
  await verify('Dev loopback: cookie HttpOnly и SameSite=Strict, профиль возвращается без хэша', async () => {
    const result = await authenticate(credentials);
    assert.equal(result.status, 200);
    owner = result.session;
    ownerID = result.operator.id;
    checkCookie(result.attributes, 'asman_dev_session', false);
    assert.equal(result.operator.role, 'admin');
    assert.equal(result.operator.username, credentials.username.toLowerCase());
    assert.equal(result.operator.active, true);
    assert.ok(!Object.keys(result.operator).some(k => /password|hash/i.test(k)), 'Profile leaks password data');
    assert.ok(owner.csrf && owner.csrf.length >= 16, 'Antiforgery token not issued');
    const session = await jsonRequest(auth + '/session', owner);
    assert.equal(session.status, 200);
    assert.equal(session.data.user.id, result.operator.id);
    assert.ok(!Object.keys(session.data).some(k => /session.token|password|hash/i.test(k)), 'Session response contains an unexpected token');
  });
  await verify('CSRF: запись с отсутствующим/неверным токеном или Origin запрещена', async () => {
    assert.ok(owner);
    for (const options of [
      { cookie: owner.cookie },
      { ...owner, csrf: 'incorrect' },
      { ...owner, origin: wrongOrigin },
    ]) {
      const blocked = await jsonRequest(adminApi + '/users', { ...options, method: 'POST', body: editorCred });
      assert.equal(blocked.status, 403);
    }
    const list = await jsonRequest(adminApi + '/users', owner);
    assert.equal(list.status, 200);
    assert.ok(!list.data.users.some(u => u.username === editorCred.username));
    const self = await jsonRequest(adminApi + '/users/' + ownerID, { ...owner, method: 'PATCH', body: { active: false } });
    assert.equal(self.status, 403, 'Admin must not be able to disable the last administrator');
  });
  await verify('Администратор создаёт отдельных пользователей; разные права на API', async () => {
    assert.ok(owner);
    for (const record of [editorCred, managerCred]) {
      const created = await jsonRequest(adminApi + '/users', { ...owner, method: 'POST', body: record });
      assert.equal(created.status, 201);
      assert.equal(created.data.user.role, record.role);
      assert.ok(!Object.keys(created.data.user).some(k => /password|hash/i.test(k)));
      if (record.role === 'editor') editor = created.data.user;
      else manager = created.data.user;
    }
    const a = await authenticate(editorCred);
    const b = await authenticate(managerCred);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    editorSession = a.session;
    managerSession = b.session;
    for (const [session, expected] of [[editorSession, [200, 200, 200, 403, 403]], [managerSession, [403, 403, 403, 200, 403]]]) {
      const paths = ['/tours', '/content/articles', '/media', '/leads', '/users'];
      for (const [i, path] of paths.entries()) {
        assert.equal((await jsonRequest(adminApi + path, session)).status, expected[i], `${path} for ${expected[0] === 200 ? 'editor' : 'manager'}`);
      }
    }
  });
  if (process.env.QA_API_ONLY !== '1') await verify('Браузер: отдельные роли, сессия после перезагрузки и нет доступа к cookie из JavaScript', async () => {
    assert.ok(editor && manager);
    const browser = await chromium.launch({ headless: true,
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });
    try {
      for (const [record, shows, hides] of [
        [editorCred, 'Предложения', 'Заявки'], [managerCred, 'Заявки', 'Предложения'],
      ]) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
        try {
          await blockNonLoopback(context);
          const page = await context.newPage();
          page.setDefaultTimeout(7000);
          await page.goto(url('/admin/'));
          await browserLogin(page, record);
          const go = page.getByRole('button', { name: shows, exact: true });
          await go.waitFor({ state: 'visible' });
          assert.ok(!await page.getByRole('button', { name: hides, exact: true }).first().isVisible());
          assert.ok(!await page.getByRole('button', { name: 'Сотрудники', exact: true }).first().isVisible());
          let found = (await context.cookies()).find(v => v.name === 'asman_dev_session');
          assert.ok(found && found.httpOnly && found.sameSite === 'Strict', 'Browser did not store the hardened cookie');
          assert.deepEqual(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length]), ['', 0, 0]);
          await page.reload({ waitUntil: 'networkidle' });
          await go.waitFor({ state: 'visible' });
          await page.locator('#admin-logout').click();
          await page.getByRole('button', { name: 'Войти', exact: true }).waitFor({ state: 'visible' });
          found = (await context.cookies()).find(v => v.name === 'asman_dev_session');
          assert.equal(Boolean(found), false, 'Browser session cookie not cleared after logout');
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  });
  await verify('Отключение аккаунта отзывает уже выданную сессию', async () => {
    assert.ok(owner && editor && editorSession);
    assert.equal((await jsonRequest(auth + '/session', editorSession)).status, 200);
    const off = await jsonRequest(adminApi + '/users/' + editor.id, { ...owner, method: 'PATCH', body: { active: false } });
    assert.equal(off.status, 200);
    assert.equal(off.data.user.active, false);
    assert.equal((await jsonRequest(auth + '/session', editorSession)).status, 401);
    assert.equal((await authenticate(editorCred)).status, 401);
  });
  await verify('Явный выход отзывает сессию и очищает cookie', async () => {
    assert.ok(owner && managerSession);
    assert.equal((await jsonRequest(auth + '/session', managerSession)).status, 200);
    const out = await jsonRequest(auth + '/logout', { ...managerSession, method: 'POST' });
    assert.equal(out.status, 204);
    const records = out.headers.get('set-cookie') || '';
    assert.ok(records.startsWith('asman_dev_session=;') && /Max-Age=0|Expires=/i.test(records), 'Logout cookie was not cleared');
    assert.equal((await jsonRequest(auth + '/session', managerSession)).status, 401);
  });
  if (owner) await jsonRequest(auth + '/logout', { ...owner, method: 'POST' });
  await finish('auth', { isolatedDatabase: true });
}
