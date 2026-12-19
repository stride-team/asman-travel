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
export async function jsonRequest(path, { method = 'GET', body, token } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(url(path), { method, headers, redirect: 'error', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, headers: response.headers, data };
}
