import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import assert from 'node:assert/strict';

// Run with `npx tsx tests/test-studio-fonts.mjs`.
import { startStudioServer } from '../src/server/studio-server.ts';

setTimeout(() => {
  console.error('Studio fonts suite exceeded 60s.');
  process.exit(1);
}, 60_000).unref();

const FONTS = {
  'inter-latin-variable.woff2': [48256, 'MQDndehhbNJhG+7PojpCY9cDdYZ4m0PwNSNqLm+9TGI='],
  'jetbrains-mono-latin-variable.woff2': [40404, 'GL5FJyS/3CNsB0ypSiSaf0GoZ1LH0EqyWM6e1WUfan4='],
};
const LICENSES = { 'OFL-inter.txt': 4477, 'OFL-jetbrains-mono.txt': 4524 };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('base64');

// Raw request so "..", encoded slashes and odd methods reach the server unchanged.
function raw(base, method, target) {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, method, path: target }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-fonts-'));
fs.mkdirSync(path.join(dir, '.ai'));
const studio = await startStudioServer({
  port: 0,
  cwd: dir,
  connections: { dev: null, prod: null },
  html: () => '<!doctype html><title>t</title>',
});
try {
  for (const [name, [size, hash]] of Object.entries(FONTS)) {
    const onDisk = fs.readFileSync(new URL(`../data/fonts/${name}`, import.meta.url));
    assert.equal(onDisk.length, size, `${name} size`);
    assert.equal(sha(onDisk), hash, `${name} hash`);
    const res = await fetch(`${studio.url}/fonts/${name}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'font/woff2');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(sha(Buffer.from(await res.arrayBuffer())), hash, `${name} served bytes`);
  }
  for (const [name, size] of Object.entries(LICENSES)) {
    const stat = fs.statSync(new URL(`../data/fonts/${name}`, import.meta.url));
    assert.equal(stat.size, size, `${name} size`);
  }
  for (const bad of ['other.woff2', '../package.json', '%2e%2e/package.json',
    'inter-latin-variable.woff2%2F..%2Fx', '%2Finter-latin-variable.woff2', '']) {
    const status = await raw(studio.url, 'GET', `/fonts/${bad}`);
    assert.equal(status, 404, `/fonts/${bad} must be 404, got ${status}`);
  }
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const status = await raw(studio.url, method, '/fonts/inter-latin-variable.woff2');
    assert.equal(status, 405, `${method} must be 405`);
  }
  const page = await fetch(`${studio.url}/`);
  const csp = page.headers.get('content-security-policy') ?? '';
  assert.match(csp, /default-src 'self'/);
  assert.ok(!/font-src/.test(csp), 'CSP must not add a font-src');
  console.log('Studio fonts: all checks passed');
} finally {
  await studio.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
