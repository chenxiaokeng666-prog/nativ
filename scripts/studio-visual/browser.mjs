// Drives an installed Chrome or Edge over the DevTools protocol with Node's own WebSocket.
// The profile is a temp folder, only 127.0.0.1 is reachable, and the browser started here is
// always closed with its profile removed.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export class BrowserError extends Error {}

const vars = process.env;
const winRoots = [vars.PROGRAMFILES, vars['PROGRAMFILES(X86)'], vars.LOCALAPPDATA].filter(Boolean);
const PLACES = {
  win32: winRoots.flatMap((d) => [
    path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]),
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium']
};

export function findBrowser() {
  const chosen = vars.STUDIO_VISUAL_BROWSER;
  if (chosen) {
    if (fs.existsSync(chosen)) return chosen;
    throw new BrowserError(`STUDIO_VISUAL_BROWSER points to ${chosen}, which does not exist.`);
  }
  const found = (PLACES[process.platform] || []).find((f) => fs.existsSync(f));
  if (found) return found;
  throw new BrowserError('No Chrome or Edge found; install one or set STUDIO_VISUAL_BROWSER.');
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForEndpoint(port, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new BrowserError('The browser exited before it was ready.');
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      return (await res.json()).webSocketDebuggerUrl;
    } catch { await sleep(150); }
  }
  throw new BrowserError('The browser did not open its DevTools port in time.');
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve(ws));
    ws.addEventListener('error', () => reject(new BrowserError('DevTools connection failed.')));
  });
}

// One DevTools connection; send() answers with the result or throws.
function makeSession(ws) {
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    const entry = waiting.get(msg.id);
    if (!entry) return;
    waiting.delete(msg.id);
    if (msg.error) entry.reject(new BrowserError(msg.error.message));
    else entry.resolve(msg.result);
  });
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++next;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
}

// Only the process started here is stopped, by its own id.
function killTree(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGKILL');
  }
}

async function removeProfile(dir) {
  for (let i = 0; i < 20; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { await sleep(250); }
  }
  console.error(`Could not remove the temp profile ${dir}.`);
}

function browserArgs(profile, port) {
  return [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*', '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-component-update', '--disable-background-networking', '--disable-sync',
    '--disable-extensions', '--disable-default-apps', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
    '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=127.0.0.1;localhost', 'about:blank'];
}

// Starts the browser and returns { newPage(), close() }. Call close() in a finally block.
export async function launchBrowser(exe = findBrowser()) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-visual-profile-'));
  const port = await freePort();
  const child = spawn(exe, browserArgs(profile, port), { stdio: 'ignore' });
  let ws = null;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try { ws?.close(); } catch { /* already closed */ }
    killTree(child);
    await sleep(300);
    await removeProfile(profile);
  };
  const onSignal = () => { close().finally(() => process.exit(130)); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    ws = await connect(await waitForEndpoint(port, child));
  } catch (err) {
    await close();
    throw err;
  }
  const send = makeSession(ws);
  return { close, newPage: () => newPage(send) };
}

async function newPage(browserSend) {
  const { targetId } = await browserSend('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browserSend('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browserSend(method, params, sessionId);
  await send('Page.enable');
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new BrowserError(`Page script failed: ${r.exceptionDetails.text}`);
    return r.result.value;
  };
  return { send, evaluate, close: () => browserSend('Target.closeTarget', { targetId }) };
}
