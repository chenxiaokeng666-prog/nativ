// Runs the built Studio server in-process on a real or untidy project and reads the words on screen.
// Read-only: no session key, GET only, provider checks injected, nothing in the project is written.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  textIssues, agentIssues, tileIssues, disagreements, missingFacts, probeIssues
} from './text-rules.mjs';
import { REGIONS, regionName } from './collect.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = (file) => import(pathToFileURL(file).href);

// Runs in every page before its own scripts: collects errors, other hosts and non-GET requests.
export const PROBE = `(() => {
  const p = window.__probe = { errors: [], foreign: [], writes: [] };
  const own = location.origin;
  const note = (url, method) => {
    const full = new URL(url, own);
    if (full.origin !== own) p.foreign.push(full.href);
    if (method && method !== 'GET') p.writes.push(method + ' ' + full.pathname);
  };
  const err = console.error.bind(console);
  console.error = (...a) => { p.errors.push(a.map(String).join(' ').slice(0, 160)); err(...a); };
  addEventListener('error', (e) => p.errors.push(String(e.message).slice(0, 160)));
  addEventListener('unhandledrejection', (e) => p.errors.push(String(e.reason).slice(0, 160)));
  const f = window.fetch;
  window.fetch = (u, o) => { note(u instanceof Request ? u.url : u, (o && o.method) || 'GET'); return f(u, o); };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { note(u, m); return open.apply(this, arguments); };
})();`;

// Studio selectors a screen is read on; same mapping as the canvas comparison (collect.mjs).
export function regionSelectors(screen) {
  const name = regionName(screen);
  const keys = name === 'frame' ? ['sidebar', 'main', 'right'] : [name];
  return keys.map((k) => REGIONS[k].studio);
}

// Runs in the page; mono and data-raw text is hidden while the words are read.
const READER = String.raw`(sels) => {
  const regions = sels.map((s) => document.querySelector(s)).filter(Boolean);
  if (!regions.length) return { text: '', cards: [], tiles: [], facts: [], loading: 'no region',
    probe: window.__probe };
  const all = (q) => regions.flatMap((r) => [...r.querySelectorAll(q)]);
  const flat = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const cards = all('.agent-card, .agent-row, .agent-chip').map((el) => {
    const text = el.innerText;
    const who = el.querySelector('.agent-name, .who');
    return { name: flat((who || el).innerText.split('\n')[0]), text, task: (/task-\d+/.exec(text) || [])[0] || '' };
  });
  const hidden = [];
  for (const el of all('*')) {
    const mono = /mono/i.test(getComputedStyle(el).fontFamily);
    if (!mono && !el.hasAttribute('data-raw')) continue;
    hidden.push([el, el.style.display]);
    el.style.display = 'none';
  }
  const tiles = all('section.tile').map((el) => {
    const title = flat(el.querySelector('h3')?.innerText);
    return { title, text: el.innerText.split('\n').slice(1).join('\n') };
  });
  const text = regions.map((r) => r.innerText).join('\n');
  hidden.forEach(([el, d]) => { el.style.display = d; });
  const facts = all('[data-fact]').map((el) => ({
    label: el.getAttribute('data-fact'), value: flat(el.textContent) }));
  const busy = all('.skeleton, .skel, [aria-busy="true"]')[0];
  const word = /\bLoading\b/.exec(text);
  return { text, cards, tiles, facts, loading: busy ? busy.className || 'busy' : (word ? word[0] : ''),
    probe: window.__probe };
}`;

function modelList(id, slow) {
  const model = { id: 'claude-sonnet-4-5', label: 'Sonnet 4.5', efforts: null, tier: 2 };
  const access = { id, state: 'connected', via: 'subscription', expiresAt: null,
    checkedAt: new Date().toISOString() };
  return async () => {
    if (slow) await sleep(slow);
    return { models: [model], source: 'cli', fetchedAt: access.checkedAt, access, locked: false };
  };
}

// Provider checks that start nothing and write nothing; one provider answers slowly.
function providerDeps(slowId, slowMs) {
  return {
    readOnly: true, fresh: true, env: {}, exists: () => false, keySource: () => null,
    check: (root, id) => modelList(id, id === slowId ? slowMs : 0)()
  };
}

function listFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, out);
    else out.push(`${full}:${fs.statSync(full).size}:${fs.statSync(full).mtimeMs}`);
  }
  return out;
}

// Starts the real server code on 127.0.0.1 for the project folder. Returns the page address.
export async function startStudio({ distDir, project, slowProvider = null }) {
  const studio = await load(path.join(distDir, 'server', 'studio-server.js'));
  const session = await load(path.join(distDir, 'server', 'studio-session.js'));
  const routes = await load(path.join(distDir, 'server', 'routes', 'settings-routes.js'));
  const ui = await load(path.join(distDir, 'server', 'studio-ui.js'));
  const inner = studio.createStudioServer({ cwd: project, connections: { dev: null, prod: null },
    html: () => ui.renderStudioHtml({ version: '1.0.0' }), human: session.createStudioSession({ headless: true }) });
  const deps = providerDeps(slowProvider, 3000);
  const refused = [];
  const json = (res, body) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    if (req.method !== 'GET') {
      refused.push(`${req.method} ${p}`);
      res.writeHead(405).end();
      return;
    }
    if (p === '/api/pipeline/providers') return json(res, await routes.handleProviders(project, false, deps, {}, true));
    if (p === '/api/pipeline/settings') return json(res, await routes.handleSettingsChecked(project, deps));
    inner.emit('request', req, res);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const before = listFiles(project).sort().join('\n');
  const close = async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
  };
  const written = () => (listFiles(project).sort().join('\n') === before ? [] : ['the project folder changed']);
  return { origin: `http://127.0.0.1:${server.address().port}`, refused, written, close };
}

// A clean copy of the main checkout's plan and activity; nothing else (no .env, no keys) is copied.
export function copyProject(mainRoot) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-real-'));
  fs.cpSync(path.join(mainRoot, '.ai'), path.join(dir, '.ai'), { recursive: true, dereference: true });
  const events = path.join(mainRoot, '.nativ', 'events');
  if (fs.existsSync(events)) fs.cpSync(events, path.join(dir, '.nativ', 'events'), { recursive: true });
  return { dir, workers: {}, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// Waits up to 20 seconds for the screen to stop loading, then reads it.
export async function readScreen(page, screen = 'home') {
  const expr = `(${READER})(${JSON.stringify(regionSelectors(screen))})`;
  let read = await page.evaluate(expr);
  for (let i = 0; i < 80 && read.loading; i++) {
    await sleep(250);
    read = await page.evaluate(expr);
  }
  return read;
}

// Lines for one screen: words, agent cards, tiles, and what the page did.
export function screenIssues(screen, read, workers, refused = []) {
  const probe = { ...read.probe, loading: read.loading, writes: [...read.probe.writes, ...refused] };
  return [
    ...textIssues(screen, read.text), ...agentIssues(screen, read.cards, workers),
    ...tileIssues(screen, read.tiles), ...probeIssues(screen, probe)
  ];
}

// Across screens: each fact is read on every screen, must be there and must agree.
export function factIssues(reads) {
  const all = [];
  const lines = [];
  for (const { screen, read } of reads) {
    const facts = read.facts.map((f) => ({ screen, ...f }));
    all.push(...facts);
    lines.push(...missingFacts(screen, facts));
  }
  return [...lines, ...disagreements(all).map((l) => `all: ${l}`)];
}
