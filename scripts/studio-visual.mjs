#!/usr/bin/env node
// Opens the canvas and the built Studio side by side in a real browser and saves the pictures.
// Usage: node scripts/studio-visual.mjs <screen|all> [--width N] [--theme dark|light] [--out <dir>]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderScreen, CANVAS_SCREENS, CanvasError } from './studio-visual/canvas.mjs';
import { launchBrowser, BrowserError, findBrowser } from './studio-visual/browser.mjs';
import { collectPage } from './studio-visual/collect.mjs';
import { compareItems, pageIssues, parseSpecRows, applyAllow, AllowError } from './studio-visual/compare.mjs';
import { startVisualServer, loadAnswers, FIXTURE_DIR } from './studio-visual/server.mjs';
import { PROBE, startStudio, copyProject, readScreen, screenIssues, factIssues } from './studio-visual/real.mjs';

const { NOW: CLOCK } = await import(pathToFileURL(path.join(FIXTURE_DIR, 'base.mjs')).href);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HASH = { frame: 'home', sidebar: 'home', right: 'home', 'tasks-flow': 'tasks',
  'tasks-worktrees': 'tasks', transcript: 'transcripts' };
const FONT_CSS = `@font-face{font-family:'Inter';src:url(/fonts/inter-latin-variable.woff2)
format('woff2');font-weight:100 900}@font-face{font-family:'JetBrains Mono';
src:url(/fonts/jetbrains-mono-latin-variable.woff2) format('woff2');font-weight:100 900}`;
const NO_MOTION = '*,*::before,*::after{animation:none!important;transition:none!important;'
  + 'caret-color:transparent!important}';

class UsageError extends Error {}

// The Tasks page keeps its tab in localStorage; these screens need a non-default tab.
const TASKS_TAB = { 'tasks-flow': 'flow', 'tasks-worktrees': 'worktrees' };

export function studioSeedScript(screen) {
  const tab = TASKS_TAB[screen];
  if (!tab) return null;
  return `try { localStorage.setItem('nativ-studio:tasks-tab', ${JSON.stringify(tab)}); } catch {}`;
}

const ALLOW_DIR = path.join(FIXTURE_DIR, 'allow');

function parseArgs(argv) {
  const opts = { screen: null, width: 1440, theme: 'dark', check: false, messy: false, real: false, report: false,
    canvas: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '--messy') opts.messy = true;
    else if (a === '--report') opts.report = true;
    else if (a === '--real') opts.real = true;
    else if (['--width', '--theme', '--canvas', '--out'].includes(a)) {
      if (i + 1 >= argv.length) throw new UsageError(`${a} needs a value.`);
      opts[a.slice(2)] = argv[++i];
    } else if (a.startsWith('--')) throw new UsageError(`Unknown option ${a}.`);
    else opts.screen = a;
  }
  opts.width = Number(opts.width);
  if (!Number.isInteger(opts.width) || opts.width < 300) throw new UsageError('--width must be a number.');
  if (!['dark', 'light'].includes(opts.theme)) throw new UsageError('--theme must be dark or light.');
  const known = Object.keys(CANVAS_SCREENS);
  if (opts.screen !== 'all' && !known.includes(opts.screen)) {
    throw new UsageError(`Give a screen: all, ${known.join(', ')}.`);
  }
  return opts;
}

function mainCheckoutCanvas() {
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return path.join(path.resolve(root, common, '..'), '.ai', 'design', 'bento');
  } catch { return null; }
}

function findCanvasDir(given) {
  const tries = given ? [path.resolve(given)]
    : [path.join(process.cwd(), '.ai', 'design', 'bento'), path.join(root, '.ai', 'design', 'bento'),
      mainCheckoutCanvas()];
  const found = tries.find((d) => d && fs.existsSync(d));
  if (found) return found;
  throw new CanvasError('The canvas folder .ai/design/bento was not found; pass --canvas <dir>.');
}

// Panel width from #bento-breakpoints; null is full width.
function panelWidth(screen, width) {
  if (width <= 720) return null;
  if (screen === 'sidebar') return width >= 1600 ? 240 : width >= 1400 ? 220 : null;
  if (screen === 'right') return width >= 1600 ? 360 : width >= 1100 ? 320 : null;
  return null;
}

// The canvas has no rail, so the sidebar is not compared with it at rail widths.
function hasCanvasSide(screen, width) {
  return !(screen === 'sidebar' && width > 720 && width < 1400);
}

// Canvas page with the bundled fonts in place of the removed font links.
function canvasPage(dir, screen, width) {
  const html = renderScreen(dir, screen, { panelWidth: panelWidth(screen, width) });
  return html.replace('</head>', `<style>${FONT_CSS}</style>\n</head>`);
}

// Page clock stops at the fixture time so dates and "x minutes ago" never change.
const clockScript = `(() => { const N = ${CLOCK}; const R = Date;
  class D extends R { constructor(...a) { if (a.length) super(...a); else super(N); }
    static now() { return N; } }
  window.Date = D; })();`;

async function openPage(browser, opts, url, isStudio, hash, screen = '') {
  const page = await browser.newPage();
  const { send } = page;
  await send('Emulation.setDeviceMetricsOverride',
    { width: opts.width, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await send('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-color-scheme', value: opts.theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: clockScript });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE });
  const seed = isStudio ? studioSeedScript(screen) : null;
  if (seed) await send('Page.addScriptToEvaluateOnNewDocument', { source: seed });
  await send('Page.navigate', { url: url + (isStudio ? `#${hash}` : '') });
  await settle(page, isStudio, opts.theme);
  return page;
}

async function settle(page, isStudio, theme) {
  const ready = isStudio
    ? `document.fonts.ready.then(() => document.getElementById('live-label')?.textContent === 'Live')`
    : 'document.fonts.ready.then(() => true)';
  for (let i = 0; i < 80; i++) {
    const ok = await page.evaluate(`document.readyState === 'complete' ? (${ready}) : false`)
      .catch(() => false);
    if (ok) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  await page.evaluate(`(() => { const s = document.createElement('style'); s.textContent = ${
    JSON.stringify(NO_MOTION)}; document.head.append(s);
    document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)}); })()`);
  await new Promise((r) => setTimeout(r, 700));
}

async function shoot(page, width) {
  const height = await page.evaluate(`Math.max(document.documentElement.scrollHeight,
    document.body.scrollHeight, 900)`);
  const { data } = await page.send('Page.captureScreenshot', { format: 'png',
    captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
  return { data, height };
}

const img = (b64) => `<img src="data:image/png;base64,${b64}">`;
const pairPage = (a, b) => `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#888;
display:flex;gap:8px;align-items:flex-start}img{display:block}</style>${a ? img(a) : ''}${img(b)}`;

async function onePair(browser, server, opts, screen, dir, out) {
  const name = `${screen}-${opts.width}-${opts.theme}`;
  const hash = HASH[screen] || screen;
  let canvas = null;
  let canvasRead = null;
  if (opts.theme === 'dark' && hasCanvasSide(screen, opts.width)) {
    server.pages.set('/canvas.html', canvasPage(dir, screen, opts.width));
    const cp = await openPage(browser, opts, `${server.origin}/canvas.html`, false, '');
    canvas = await shoot(cp, opts.width);
    canvasRead = await collectPage(cp, screen, 'canvas');
    await cp.close();
  }
  const sp = await openPage(browser, opts, `${server.origin}/`, true, hash, screen);
  const studio = await shoot(sp, opts.width);
  const studioRead = await collectPage(sp, screen, 'studio');
  await sp.close();
  fs.writeFileSync(path.join(out, `${name}-studio.png`), Buffer.from(studio.data, 'base64'));
  if (canvas) fs.writeFileSync(path.join(out, `${name}-canvas.png`), Buffer.from(canvas.data, 'base64'));
  server.pages.set('/pair.html', pairPage(canvas?.data, studio.data));
  const pp = await browser.newPage();
  await pp.send('Emulation.setDeviceMetricsOverride', { width: opts.width * 2 + 8, height: 900,
    deviceScaleFactor: 1, mobile: false });
  await pp.send('Page.navigate', { url: `${server.origin}/pair.html` });
  await new Promise((r) => setTimeout(r, 600));
  const both = await shoot(pp, opts.width * (canvas ? 2 : 1) + (canvas ? 8 : 0));
  await pp.close();
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(both.data, 'base64'));
  return { name, canvasRead, studioRead };
}

function loadAllow(screen) {
  const file = path.join(ALLOW_DIR, `${screen}.json`);
  if (!fs.existsSync(file)) return [];
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function specRows(dir) {
  const spec = path.resolve(dir, '..', '..', 'ui_specs.md');
  return fs.existsSync(spec) ? parseSpecRows(fs.readFileSync(spec, 'utf8')) : [];
}

// Differences for one pair, as text lines. Light has no canvas, so only the page checks.
function differences(result, opts, screen, rows) {
  const { canvasRead, studioRead } = result;
  if (studioRead.missing) return [`The ${screen} region is not on the Studio page.`];
  const own = pageIssues(studioRead.items, studioRead.page, { contrast: opts.theme === 'light' })
    .map((d) => d.line);
  if (!canvasRead) return own;
  if (canvasRead.missing) return [`The ${screen} region is not on the canvas page.`, ...own];
  const diffs = compareItems(canvasRead.items, studioRead.items);
  const left = applyAllow(diffs, loadAllow(screen), rows, opts.width);
  return [...left.map((d) => d.line), ...own];
}

function writeIndex(out, names) {
  const items = names.map((n) => `<h2>${n}</h2><img src="${n}.png" style="max-width:100%">`).join('\n');
  fs.writeFileSync(path.join(out, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Canvas check</title>${items}\n`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dir = findCanvasDir(opts.canvas);
  const exe = findBrowser();
  const dist = path.join(root, 'dist', 'server', 'studio-ui.js');
  if (!fs.existsSync(dist)) throw new UsageError('dist is missing; run npm run build first.');
  const { renderStudioHtml } = await import(pathToFileURL(dist).href);
  const out = path.resolve(opts.out || path.join(os.tmpdir(), 'nativ-studio-visual'));
  fs.mkdirSync(out, { recursive: true });
  const screens = opts.screen === 'all' ? Object.keys(CANVAS_SCREENS) : [opts.screen];
  const names = [];
  const failures = [];
  const rows = specRows(dir);
  const browser = await launchBrowser(exe);
  try {
    if (opts.messy || opts.real) failures.push(...await realRun(browser, opts, screens, out));
    else for (const screen of screens) {
      const answers = await loadAnswers(screen);
      const server = await startVisualServer({ html: renderStudioHtml({ version: '1.0.0' }), answers });
      try {
        const result = await onePair(browser, server, opts, screen, dir, out);
        names.push(result.name);
        const lines = differences(result, opts, screen, rows);
        lines.forEach((l) => console.log(`${screen} ${opts.width} ${opts.theme}: ${l}`));
        failures.push(...lines);
      } finally {
        await server.close();
      }
    }
  } finally {
    await browser.close();
  }
  writeIndex(out, names);
  console.log(`${failures.length} differences. Pictures written to ${out}`);
  if ((opts.check || opts.messy || opts.real) && !opts.report && failures.length) process.exitCode = 1;
}

// The untidy temp project (--messy) or a clean copy of the main checkout's records (--real).
async function makeProject(opts) {
  if (!opts.messy) {
    const canvas = mainCheckoutCanvas();
    return copyProject(canvas ? path.resolve(canvas, '..', '..', '..') : root);
  }
  const file = path.join(root, 'tests', 'fixtures', 'studio-real', 'project.mjs');
  const mod = await import(pathToFileURL(file).href);
  return mod.buildMessyProject(path.join(root, 'dist'));
}

// The real Studio server on that project; the words, agents, tiles and facts of each screen are checked.
async function realRun(browser, opts, screens, out) {
  const label = opts.messy ? 'messy' : 'real';
  const project = await makeProject(opts);
  const studio = await startStudio({ distDir: path.join(root, 'dist'), project: project.dir,
    slowProvider: opts.messy ? 'gemini-cli' : null });
  const found = [];
  const reads = [];
  try {
    for (const screen of screens) {
      const page = await openPage(browser, opts, `${studio.origin}/`, true, HASH[screen] || screen, screen);
      const read = await readScreen(page, screen);
      const shot = await shoot(page, opts.width);
      await page.close();
      fs.writeFileSync(path.join(out, `${label}-${screen}-${opts.width}-${opts.theme}.png`),
        Buffer.from(shot.data, 'base64'));
      reads.push({ screen, read });
      found.push(...screenIssues(screen, read, project.workers, studio.refused));
    }
    if (opts.screen === 'all') found.push(...factIssues(reads));
    found.push(...studio.written());
  } finally {
    await studio.close();
    project.remove();
  }
  found.forEach((l) => console.log(`${label} ${l}`));
  return found;
}

// The Studio server code keeps timers alive, so the process ends here once the work is done.
function runMain() {
  main().then(() => process.exit(process.exitCode ?? 0)).catch((err) => {
    const known = err instanceof AllowError || err instanceof CanvasError
      || err instanceof BrowserError || err instanceof UsageError;
    console.error(known ? err.message : (err.stack || String(err)));
    process.exit(known ? 2 : 1);
  });
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) runMain();
