// Turns a canvas (.dc.html) file into a plain static page with its own sample data.
// The component logic runs in node:vm with no require, process, file system or network.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export class CanvasError extends Error {}

const VOID = new Set(['meta', 'link', 'input', 'br', 'img', 'hr', 'source', 'col', 'wbr']);
const RAW = new Set(['style', 'script']);
const CUSTOM = new Set(['x-dc', 'helmet', 'sc-for', 'sc-if', 'dc-import']);
const PRESENCE = new Set(['disabled', 'checked', 'selected', 'hidden', 'readonly', 'required']);
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const TAG_RE = new RegExp('<(\\/?)([A-Za-z][\\w:-]*)((?:\\s+[^\\s=>\\/"\']+'
  + '(?:\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s>"\']+))?)*)\\s*(\\/?)>', 'y');
const ATTR_RE = /([^\s=>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
const BIND_RE = /\{\{([^}]*)\}\}/g;
const DC_BASE = `class DCLogic {
  constructor(props) { this.props = props || {}; this.state = {}; }
  setState(next) {
    const patch = typeof next === 'function' ? next(this.state) : next;
    this.state = Object.assign({}, this.state, patch);
  }
}`;

// Screen name to canvas file and the state that shows it.
export const CANVAS_SCREENS = {
  frame: { file: 'Bento-Home.dc.html' },
  sidebar: { file: 'BentoSidebar.dc.html' },
  right: { file: 'BentoRight.dc.html' },
  home: { file: 'Bento-Home.dc.html' },
  agents: { file: 'Bento-Agents.dc.html' },
  tasks: { file: 'Bento-Tasks.dc.html', state: { view: 'board' } },
  'tasks-flow': { file: 'Bento-Tasks.dc.html', state: { view: 'flow' } },
  'tasks-worktrees': { file: 'Bento-Tasks.dc.html', state: { view: 'trees' } },
  review: { file: 'Bento-Review.dc.html' },
  benchmarks: { file: 'Bento-Benchmarks.dc.html' },
  models: { file: 'Bento-Models.dc.html' },
  transcript: { file: 'Bento-Transcript.dc.html' },
  customize: { file: 'Bento-Customize.dc.html' }
};

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function parseAttrs(text) {
  const attrs = [];
  for (const m of text.matchAll(ATTR_RE)) {
    attrs.push([m[1], m[2] ?? m[3] ?? m[4] ?? null]);
  }
  return attrs;
}

// Builds a small tree of elements and text; style and script bodies stay raw.
export function parseHtml(src, file) {
  const root = { tag: '#root', attrs: [], children: [] };
  const stack = [root];
  let pos = 0;
  const top = () => stack[stack.length - 1];
  while (pos < src.length) {
    const lt = src.indexOf('<', pos);
    const end = lt === -1 ? src.length : lt;
    if (end > pos) top().children.push({ text: src.slice(pos, end) });
    if (lt === -1) break;
    pos = lt;
    if (src.startsWith('<!--', pos)) {
      const close = src.indexOf('-->', pos);
      if (close === -1) throw new CanvasError(`${file}: unclosed comment`);
      pos = close + 3;
      continue;
    }
    if (/^<![a-z]/i.test(src.slice(pos, pos + 3))) {
      pos = src.indexOf('>', pos) + 1;
      continue;
    }
    TAG_RE.lastIndex = pos;
    const m = TAG_RE.exec(src);
    if (!m) {
      top().children.push({ text: '<' });
      pos += 1;
      continue;
    }
    pos = TAG_RE.lastIndex;
    const [, closing, rawName, attrText, selfClose] = m;
    const tag = rawName.toLowerCase();
    if (closing) {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at < 1) throw new CanvasError(`${file}: closing tag </${tag}> has no opening tag`);
      stack.length = at;
      continue;
    }
    const node = { tag, attrs: parseAttrs(attrText), children: [] };
    top().children.push(node);
    if (selfClose || VOID.has(tag)) continue;
    if (RAW.has(tag)) {
      const close = src.toLowerCase().indexOf(`</${tag}>`, pos);
      if (close === -1) throw new CanvasError(`${file}: <${tag}> is never closed`);
      node.children.push({ text: src.slice(pos, close) });
      pos = close + tag.length + 3;
      continue;
    }
    stack.push(node);
  }
  if (stack.length > 1) {
    throw new CanvasError(`${file}: <${top().tag}> is never closed`);
  }
  return root;
}

function find(node, tag, out = []) {
  for (const c of node.children || []) {
    if (c.tag === tag) out.push(c);
    find(c, tag, out);
  }
  return out;
}

// Sandbox: only the base class and the language built-ins exist inside it.
function startComponent(file, script, props, stateOverride, timeoutMs) {
  const context = vm.createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false }
  });
  const opts = { timeout: timeoutMs, filename: file };
  try {
    vm.runInContext(DC_BASE, context, opts);
    context.__props = vm.runInContext(`(${JSON.stringify(props)})`, context, opts);
    vm.runInContext(`globalThis.__C = (function(){ ${script}\n; return Component; })()`, context, opts);
    vm.runInContext('globalThis.__inst = new __C(__props)', context, opts);
    const known = vm.runInContext('Object.keys(__inst.state)', context, opts);
    for (const key of Object.keys(stateOverride)) {
      if (!known.includes(key)) {
        throw new CanvasError(`${file}: no state named "${key}" (has: ${known.join(', ') || 'none'})`);
      }
    }
    context.__patch = vm.runInContext(`(${JSON.stringify(stateOverride)})`, context, opts);
    vm.runInContext('__inst.setState(__patch)', context, opts);
    return {
      vals: vm.runInContext('__inst.renderVals()', context, opts),
      state: JSON.parse(vm.runInContext('JSON.stringify(__inst.state)', context, opts))
    };
  } catch (err) {
    if (err instanceof CanvasError) throw err;
    throw new CanvasError(`${file}: component logic failed: ${err.message}`);
  }
}

function lookup(file, tag, expr, scopes) {
  const name = expr.trim();
  if (name === 'true' || name === 'false') return name === 'true';
  if (!/^[\w$]+(\.[\w$]+)*$/.test(name)) {
    throw new CanvasError(`${file}: <${tag}> has an unsupported binding {{${expr}}}`);
  }
  const [first, ...rest] = name.split('.');
  const scope = [...scopes].reverse().find((s) => s && typeof s === 'object' && first in s);
  if (!scope || BAD_KEYS.has(first)) {
    throw new CanvasError(`${file}: <${tag}> binding {{${name}}} is not a value of the component`);
  }
  let value = scope[first];
  for (const key of rest) {
    if (BAD_KEYS.has(key) || value === null || typeof value !== 'object' || !(key in value)) {
      throw new CanvasError(`${file}: <${tag}> binding {{${name}}} is not a value of the component`);
    }
    value = value[key];
  }
  return value;
}

function plain(file, tag, name, value) {
  if (typeof value === 'function' || (value !== null && typeof value === 'object')) {
    throw new CanvasError(`${file}: <${tag}> binding {{${name}}} is not text`);
  }
  return value === null || value === undefined ? '' : String(value);
}

// Replaces each double-brace binding in a string; other text is kept as it is.
function fill(file, tag, text, scopes, escape) {
  return text.replace(BIND_RE, (_all, expr) => {
    const value = lookup(file, tag, expr, scopes);
    const out = plain(file, tag, expr.trim(), value);
    return escape ? esc(out) : out;
  });
}

function renderAttrs(file, node, scopes) {
  let out = '';
  for (const [name, raw] of node.attrs) {
    if (/^on[A-Z]/.test(name) || name.startsWith('hint-')) continue;
    if (raw === null) {
      out += ` ${name}`;
      continue;
    }
    const whole = raw.match(/^\s*\{\{([^}]*)\}\}\s*$/);
    const value = whole ? lookup(file, node.tag, whole[1], scopes) : undefined;
    if (typeof value === 'boolean' && PRESENCE.has(name)) {
      if (value) out += ` ${name}`;
      continue;
    }
    out += ` ${name}="${esc(fill(file, node.tag, raw, scopes, false))}"`;
  }
  return out;
}

function attr(file, node, name) {
  const found = node.attrs.find(([n]) => n === name);
  if (!found || found[1] === null) {
    throw new CanvasError(`${file}: <${node.tag}> needs a ${name} attribute`);
  }
  return found[1];
}

function single(file, node, name, scopes) {
  const m = attr(file, node, name).match(/^\s*\{\{([^}]*)\}\}\s*$/);
  if (!m) throw new CanvasError(`${file}: <${node.tag}> ${name} must be one {{binding}}`);
  return lookup(file, node.tag, m[1], scopes);
}

function isExternal(url) {
  return /^(https?:)?\/\//i.test((url || '').trim());
}
function readCanvas(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new CanvasError(`${file}: cannot read the canvas file (${err.code || err.message})`);
  }
  const tree = parseHtml(text, file);
  const scripts = find(tree, 'script').filter((s) => s.attrs.some(([n]) => n === 'data-dc-script'));
  const xdc = find(tree, 'x-dc')[0];
  if (!xdc) throw new CanvasError(`${file}: no <x-dc> element`);
  const title = find(tree, 'title')[0];
  return { tree, xdc, script: scripts[0], title: title && title.children[0]?.text };
}

function propsFor(file, script, given) {
  const raw = script?.attrs.find(([n]) => n === 'data-props')?.[1];
  let declared = {};
  try {
    declared = raw ? JSON.parse(raw) : {};
  } catch (err) {
    throw new CanvasError(`${file}: data-props is not valid JSON`);
  }
  const props = {};
  for (const [key, def] of Object.entries(declared)) {
    if (key.startsWith('$')) continue;
    if (def && 'default' in def) props[key] = def.default;
  }
  for (const [key, value] of Object.entries(given)) {
    if (!(key in declared)) throw new CanvasError(`${file}: no prop named "${key}"`);
    props[key] = value;
  }
  return props;
}

// Everything the renderer needs while walking one canvas file.
function makeCtx(file, opts, styles, depth) {
  return { file, opts, styles, depth };
}

function importChild(node, ctx, scopes) {
  const name = attr(ctx.file, node, 'name');
  if (!/^[\w-]+$/.test(name) || ctx.depth > 8) {
    throw new CanvasError(`${ctx.file}: <dc-import> name "${name}" is not allowed`);
  }
  const childFile = path.join(path.dirname(ctx.file), `${name}.dc.html`);
  if (!fs.existsSync(childFile)) {
    throw new CanvasError(`${ctx.file}: <dc-import name="${name}"> file ${childFile} is missing`);
  }
  const props = {};
  for (const [n, v] of node.attrs) {
    if (n === 'name' || n.startsWith('hint-')) continue;
    props[n] = v === null ? '' : fill(ctx.file, node.tag, v, scopes, false);
  }
  const childOpts = { props, timeoutMs: ctx.opts.timeoutMs };
  return renderFile(childFile, childOpts, ctx.styles, ctx.depth + 1);
}

function renderNode(node, ctx, scopes) {
  const { file } = ctx;
  if (node.text !== undefined) return fill(file, '#text', node.text, scopes, true);
  const { tag } = node;
  if (tag === 'sc-if') {
    if (!single(file, node, 'value', scopes)) return '';
    return renderKids(node, ctx, scopes);
  }
  if (tag === 'sc-for') {
    const list = single(file, node, 'list', scopes);
    if (!Array.isArray(list)) throw new CanvasError(`${file}: <sc-for> list is not an array`);
    const as = attr(file, node, 'as');
    if (!/^[\w$]+$/.test(as) || BAD_KEYS.has(as)) {
      throw new CanvasError(`${file}: <sc-for> as "${as}" is not allowed`);
    }
    return list.map((item) => renderKids(node, ctx, [...scopes, { [as]: item }])).join('');
  }
  if (tag === 'dc-import') return importChild(node, ctx, scopes);
  if (tag === 'script') return renderScript(node, file);
  if (tag.includes('-') && !CUSTOM.has(tag)) {
    throw new CanvasError(`${file}: unknown tag <${tag}>`);
  }
  if (tag === 'helmet' || tag === 'link') return '';
  const open = `<${tag}${renderAttrs(file, node, scopes)}>`;
  if (VOID.has(tag)) return open;
  if (tag === 'style') return `${open}${node.children[0]?.text ?? ''}</style>`;
  return `${open}${renderKids(node, ctx, scopes)}</${tag}>`;
}

function renderScript(node, file) {
  const external = node.attrs.some(([n]) => n === 'src');
  if (external) return '';
  throw new CanvasError(`${file}: <script> in the markup is not supported`);
}

function renderKids(node, ctx, scopes) {
  return node.children.map((c) => renderNode(c, ctx, scopes)).join('');
}

function collectHelmet(xdc, ctx) {
  for (const helmet of xdc.children.filter((c) => c.tag === 'helmet')) {
    for (const el of helmet.children.filter((c) => c.tag)) {
      if (el.tag === 'style') ctx.styles.push(el.children[0]?.text ?? '');
      else if (el.tag === 'link' && isExternalLink(el)) continue;
      else if (el.tag !== 'meta' && el.tag !== 'title') {
        throw new CanvasError(`${ctx.file}: <${el.tag}> inside <helmet> is not supported`);
      }
    }
  }
}

function isExternalLink(el) {
  const href = el.attrs.find(([n]) => n === 'href')?.[1];
  return /^(https?:)?\/\//i.test((href || '').trim());
}

function renderFile(file, opts, styles, depth) {
  const { xdc, script } = readCanvas(file);
  const ctx = makeCtx(file, opts, styles, depth);
  collectHelmet(xdc, ctx);
  const props = propsFor(file, script, opts.props || {});
  const vals = script
    ? startComponent(file, script.children[0]?.text ?? '', props, opts.state || {}, opts.timeoutMs).vals
    : {};
  const body = xdc.children.filter((c) => c.tag !== 'helmet');
  return body.map((c) => renderNode(c, ctx, [vals])).join('');
}

// Renders one canvas file to a standalone page. opts: { state, props, timeoutMs }.
export function renderCanvas(file, opts = {}) {
  const full = { state: {}, props: {}, timeoutMs: 1000, ...opts };
  const styles = [];
  const body = renderFile(file, full, styles, 0);
  const title = readCanvas(file).title || 'canvas';
  const css = [...new Set(styles)].join('\n');
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n`
    + `<title>${esc(title)}</title>\n<style>\n${css}\n</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

// The first state and the props a canvas file starts with.
export function describeCanvas(file, timeoutMs = 1000) {
  const { script } = readCanvas(file);
  if (!script) return { state: {}, props: {} };
  const props = propsFor(file, script, {});
  const { state } = startComponent(file, script.children[0]?.text ?? '', props, {}, timeoutMs);
  return { state, props };
}

// Renders a named screen from a canvas folder, in the state that shows it.
export function renderScreen(dir, screen, extra = {}) {
  const def = CANVAS_SCREENS[screen];
  if (!def) throw new CanvasError(`unknown screen "${screen}"`);
  const state = { ...(def.state || {}), ...(extra.state || {}) };
  const { panelWidth, ...rest } = extra;
  const html = renderCanvas(path.join(dir, def.file), { ...rest, state });
  if (!panelWidth) return html;
  // Side panels are drawn 100% wide, so the page itself is set to the panel width.
  return html.replace('</head>', `<style>html,body{width:${panelWidth}px}</style>\n</head>`);
}
