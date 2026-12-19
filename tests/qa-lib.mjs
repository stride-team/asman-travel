import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:3000');
assert.ok(['http:', 'https:'].includes(base.protocol), 'HTTP(S) origin required');
assert.ok(['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname), 'QA must use a disposable loopback server, never a deployed site');
assert.ok(base.pathname === '/' && !base.search && !base.hash && !base.username && !base.password, 'Set BASE_URL to an origin only');
export const url = path => {
  const target = new URL(path, base);
  assert.equal(target.origin, base.origin, 'QA request must remain on loopback origin');
  return target.toString();
};
export const out = resolve(process.env.QA_OUT || join(tmpdir(), 'asman-travel-qa'));
export const checks = [];
export async function verify(name, fn) {
  const start = Date.now();
  try {
    const detail = await fn();
    checks.push({ name, ok: true, elapsedMs: Date.now() - start, ...(detail ? { detail } : {}) });
    console.log('PASS', name, typeof detail === 'string' ? detail : '');
  } catch (error) {
    checks.push({ name, ok: false, elapsedMs: Date.now() - start, error: String(error.message ?? error) });
    console.error('FAIL', name, error.message ?? error);
  }
}
export async function finish(suite, info = {}) {
  await mkdir(out, { recursive: true });
  const failed = checks.filter(x => !x.ok).length;
  await writeFile(join(out, `${suite}.json`), JSON.stringify({ suite, total: checks.length, passed: checks.length - failed, failed, ...info, checks }, null, 2) + '\n');
  console.log(`${suite}: ${checks.length - failed}/${checks.length} checks passed. Report: ${join(out, `${suite}.json`)}`);
  if (failed) process.exitCode = 1;
}
export async function jsonRequest(path, { method = 'GET', body, cookie, csrf, origin, headers: extra } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if (csrf) headers['x-csrf-token'] = csrf;
  if (origin || (cookie && !['GET', 'HEAD'].includes(method))) headers.origin = origin || base.origin;
  if (extra) Object.assign(headers, extra);
  const response = await fetch(url(path), { method, headers, redirect: 'error', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, headers: response.headers, data };
}

export function operatorCredentials() {
  assert.equal(process.env.QA_DISPOSABLE_DB, '1', 'Operator credentials are exclusively for a disposable database');
  const username = process.env.QA_ADMIN_USER || '';
  const password = process.env.QA_ADMIN_PASSWORD || '';
  assert.ok(username && password.length >= 16, 'Missing disposable QA_ADMIN_USER / QA_ADMIN_PASSWORD');
  return { username, password };
}

export async function authenticate({ username, password }, { origin = base.origin } = {}) {
  const response = await jsonRequest('/api/v1/admin/auth/login', { method: 'POST', body: { username, password }, origin });
  const attributes = response.headers.get('set-cookie') || '';
  const cookie = attributes.split(';', 1)[0] || undefined;
  const csrf = response.data?.csrfToken || undefined;
  return { ...response, attributes, session: { cookie, csrf }, operator: response.data?.user };
}

export async function operatorSession() {
  const result = await authenticate(operatorCredentials());
  assert.equal(result.status, 200, 'Login for disposable database failed');
  assert.ok(result.session.cookie && result.session.csrf, 'Session or antiforgery token missing');
  assert.equal(result.operator?.role, 'admin');
  return result.session;
}

export async function browserLogin(page, credentials = operatorCredentials()) {
  await page.locator('#admin-auth [name=username]').fill(credentials.username);
  await page.locator('#admin-auth [name=password]').fill(credentials.password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.locator('#admin-logout').waitFor({ state: 'visible' });
}

export async function blockNonLoopback(context) {
  await context.route('**/*', route => {
    const parsed = new URL(route.request().url());
    return parsed.origin === base.origin || ['data:', 'blob:'].includes(parsed.protocol) ? route.continue() : route.abort();
  });
}
