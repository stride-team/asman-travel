// Local CI HTTPS terminator. It never proxies to a non-loopback host.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';

const [target, outputPort, keyPath, certPath] = process.argv.slice(2);
const upstream = new URL(target);
assert.equal(upstream.protocol, 'http:');
assert.equal(upstream.hostname, '127.0.0.1');
assert.equal(upstream.pathname, '/');
assert.ok(upstream.port && /^[1-9][0-9]{3,4}$/.test(outputPort));
const server = createServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (client, reply) => {
  const headers = {
    ...client.headers,
    'x-forwarded-proto': 'https',
    'x-forwarded-for': '127.0.0.1',
    connection: 'close',
  };
  const proxy = request({
    hostname: upstream.hostname, port: upstream.port,
    method: client.method, path: client.url, headers, timeout: 5000,
  }, response => {
    reply.writeHead(response.statusCode, response.headers);
    response.pipe(reply);
  });
  proxy.on('error', () => {
    if (!reply.headersSent) reply.writeHead(502);
    reply.end();
  });
  proxy.on('timeout', () => proxy.destroy());
  client.pipe(proxy);
});
server.listen(Number(outputPort), '127.0.0.1');
