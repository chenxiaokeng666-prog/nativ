// In-process server for the canvas check: the built Studio page, fixture API answers,
// the bundled fonts, an idle event stream and any extra pages. Listens on 127.0.0.1 only.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
export const FONT_DIR = path.join(root, 'data', 'fonts');
export const FIXTURE_DIR = path.join(root, 'tests', 'fixtures', 'studio-canvas');
const FONTS = new Set(['inter-latin-variable.woff2', 'jetbrains-mono-latin-variable.woff2']);

// Base answers merged with the screen's own file; a missing screen file means base only.
export async function loadAnswers(screen, fixtureDir = FIXTURE_DIR) {
  const base = await import(pathToFileURL(path.join(fixtureDir, 'base.mjs')).href);
  const answers = { ...base.baseAnswers() };
  const file = path.join(fixtureDir, 'screens', `${screen}.mjs`);
  if (!fs.existsSync(file)) return answers;
  const mod = await import(pathToFileURL(file).href);
  return { ...answers, ...mod.default };
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function sendFont(res, name) {
  if (!FONTS.has(name)) return send(res, 404, 'text/plain', 'Not found');
  send(res, 200, 'font/woff2', fs.readFileSync(path.join(FONT_DIR, name)));
}

function openStream(res, streams) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
    Connection: 'keep-alive' });
  res.write('event: heartbeat\ndata: {}\n\n');
  streams.add(res);
  res.on('close', () => streams.delete(res));
}

// opts: { html, answers, pages }. pages maps a path to html and may change while running.
export async function startVisualServer({ html, answers, pages = new Map() }) {
  const missing = new Set();
  const streams = new Set();
  const handle = (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    if (p === '/' || p === '/index.html') return send(res, 200, 'text/html; charset=utf-8', html);
    if (pages.has(p)) return send(res, 200, 'text/html; charset=utf-8', pages.get(p));
    if (p.startsWith('/fonts/')) return sendFont(res, p.slice(7));
    if (p === '/favicon.ico') return send(res, 204, 'image/x-icon', '');
    if (p === '/api/events') return openStream(res, streams);
    const answer = answers[p];
    if (answer === undefined) {
      if (!missing.has(p)) console.log(`no fixture answer for ${p}`);
      missing.add(p);
      return send(res, 404, 'application/json', JSON.stringify({ ok: false, error: 'no fixture' }));
    }
    const body = typeof answer === 'function' ? answer(url) : answer;
    send(res, 200, 'application/json', JSON.stringify(body));
  };
  const server = http.createServer(handle);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const close = () => new Promise((resolve) => {
    for (const s of streams) s.destroy();
    server.close(() => resolve());
    server.closeAllConnections();
  });
  return { origin, missing, pages, close };
}
