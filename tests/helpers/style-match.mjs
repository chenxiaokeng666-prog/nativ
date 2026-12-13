// Style guard engine: parses CSS and markup, matches selectors against the real ancestor chain.
// No dependency. Anything it cannot read throws, so it never counts as a silent match.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
// State pseudo-classes: the element may be in that state, so they match.
const STATE = new Set(['hover', 'focus', 'focus-visible', 'focus-within', 'active', 'visited',
  'disabled', 'enabled', 'checked', 'target', 'placeholder-shown', 'link', 'any-link']);

// ---------- CSS ----------

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function findClose(text, open) {
  let depth = 0;
  let quote = '';
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i;
  }
  throw new Error('Unbalanced braces in the stylesheet.');
}

function splitTop(text, sep) {
  const out = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === sep && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

export function parseDeclarations(body) {
  return splitTop(body, ';').map((part) => {
    const at = part.indexOf(':');
    if (at < 0) return null;
    return { prop: part.slice(0, at).trim(), value: part.slice(at + 1).trim() };
  }).filter((d) => d && d.prop);
}

const NESTED_AT = /^@(media|supports|layer|container|document)\b/;

/** Flat list of { selector, decls, inMedia } from a stylesheet. Keyframes and font-face are skipped. */
export function parseCss(css) {
  const rules = [];
  const walk = (text, inMedia) => {
    let pos = 0;
    while (pos < text.length) {
      const open = text.indexOf('{', pos);
      if (open < 0) break;
      const head = text.slice(pos, open).trim();
      const close = findClose(text, open);
      const body = text.slice(open + 1, close);
      pos = close + 1;
      if (head.startsWith('@')) {
        if (NESTED_AT.test(head)) walk(body, true);
        continue;
      }
      rules.push({ selector: head.replace(/\s+/g, ' '), decls: parseDeclarations(body), inMedia });
    }
  };
  walk(stripComments(css), false);
  return rules;
}

// ---------- Markup ----------

function attrsOf(text) {
  const attrs = {};
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const m of text.matchAll(re)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return attrs;
}

function makeEl(tag, attrs, parent) {
  const classes = (attrs.class || '').split(/\s+/).filter(Boolean);
  const el = { tag, attrs, classes, parent, children: [] };
  if (parent) parent.children.push(el);
  return el;
}

/** Parses markup into elements under a virtual html > body. Returns { root, all }. */
export function parseHtml(markup, { theme } = {}) {
  const root = makeEl('html', theme ? { 'data-theme': theme } : {}, null);
  const body = makeEl('body', {}, root);
  const all = [root, body];
  let cur = body;
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let m;
  while ((m = re.exec(markup))) {
    if (m[0].startsWith('<!--')) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let p = cur; p && p !== root; p = p.parent) {
        if (p.tag === tag) { cur = p.parent; break; }
      }
      continue;
    }
    const el = makeEl(tag, attrsOf(m[3].replace(/\/$/, '')), cur);
    all.push(el);
    if (/\/\s*$/.test(m[3]) || VOID.has(tag)) continue;
    if (tag === 'script' || tag === 'style') {
      re.lastIndex = markup.toLowerCase().indexOf(`</${tag}>`, re.lastIndex);
      continue;
    }
    cur = el;
  }
  all.forEach((el) => { el.index = el.parent ? el.parent.children.indexOf(el) : 0; });
  return { root, all };
}

// ---------- Selectors ----------

function unsupported(selector, why) {
  return new Error(`Unsupported selector "${selector}": ${why}.`);
}

const IDENT = /^-?[_a-zA-Z -￿][\w -￿-]*/;

function readBalanced(text, at, selector) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  throw unsupported(selector, 'unbalanced parenthesis');
}

function parseAttr(body, selector) {
  const m = /^\s*([^\s~|^$*=]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*(i|s)?)?\s*$/.exec(body);
  if (!m) throw unsupported(selector, `attribute [${body}]`);
  return { name: m[1].toLowerCase(), op: m[2] || '', value: m[3] ?? m[4] ?? m[5] ?? '', ci: m[6] === 'i' };
}

function parseCompound(text, selector) {
  const c = { tag: '', ids: [], classes: [], attrs: [], pseudos: [] };
  let i = 0;
  const ident = () => {
    const m = IDENT.exec(text.slice(i));
    if (!m) throw unsupported(selector, `unexpected "${text.slice(i)}"`);
    i += m[0].length;
    return m[0];
  };
  if (text[0] === '*') i++;
  else if (IDENT.test(text)) c.tag = ident().toLowerCase();
  while (i < text.length) {
    const ch = text[i];
    if (ch === '#') { i++; c.ids.push(ident()); }
    else if (ch === '.') { i++; c.classes.push(ident()); }
    else if (ch === '[') {
      const end = text.indexOf(']', i);
      if (end < 0) throw unsupported(selector, 'unclosed [');
      c.attrs.push(parseAttr(text.slice(i + 1, end), selector));
      i = end + 1;
    } else if (ch === ':') {
      if (text[i + 1] === ':') {
        i += 2;
        ident();
        if (text[i] === '(') i = readBalanced(text, i, selector) + 1;
        continue;
      }
      i++;
      const name = ident().toLowerCase();
      let arg = null;
      if (text[i] === '(') {
        const end = readBalanced(text, i, selector);
        arg = text.slice(i + 1, end);
        i = end + 1;
      }
      c.pseudos.push(buildPseudo(name, arg, selector));
    } else throw unsupported(selector, `unexpected "${text.slice(i)}"`);
  }
  return c;
}

function buildPseudo(name, arg, selector) {
  if (name === 'not') return { name, list: parseSelectorList(arg, selector) };
  if (name === 'has') return { name, list: splitTop(arg, ',').map((s) => parseRelative(s, selector)) };
  if (name === 'nth-child') return { name, nth: parseNth(arg, selector) };
  const plain = ['root', 'first-child', 'last-child', 'only-child', 'empty'];
  if (arg === null && (plain.includes(name) || STATE.has(name))) return { name };
  throw unsupported(selector, `pseudo-class :${name}${arg === null ? '' : '()'}`);
}

function parseNth(arg, selector) {
  const t = arg.replace(/\s+/g, '').toLowerCase();
  if (t === 'odd') return { a: 2, b: 1 };
  if (t === 'even') return { a: 2, b: 0 };
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(t);
  if (m) return { a: m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]), b: Number(m[2] || 0) };
  if (/^[+-]?\d+$/.test(t)) return { a: 0, b: Number(t) };
  throw unsupported(selector, `:nth-child(${arg})`);
}

function tokenizeComplex(text, selector) {
  const parts = [];
  let comb = '';
  let buf = '';
  const flush = () => {
    if (!buf) return;
    parts.push({ comb: parts.length ? comb || ' ' : '', compound: parseCompound(buf, selector) });
    buf = '';
    comb = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') {
      const end = ch === '(' ? readBalanced(text, i, selector) : text.indexOf(']', i);
      if (end < 0) throw unsupported(selector, 'unclosed bracket');
      buf += text.slice(i, end + 1);
      i = end;
    } else if (/\s/.test(ch)) flush();
    else if ('>+~'.includes(ch)) { flush(); comb = ch; }
    else buf += ch;
  }
  flush();
  if (!parts.length) throw unsupported(selector, 'empty');
  return parts;
}

function parseRelative(text, selector) {
  const t = text.trim();
  const lead = '>+~'.includes(t[0]) ? t[0] : ' ';
  return { lead, parts: tokenizeComplex(lead === ' ' ? t : t.slice(1), selector) };
}

export function parseSelectorList(text, whole = text) {
  return splitTop(text, ',').map((s) => tokenizeComplex(s.trim(), whole));
}

// ---------- Matching ----------

function attrMatches(el, a) {
  const has = a.name in el.attrs;
  if (!a.op) return has;
  if (!has) return false;
  let v = el.attrs[a.name];
  let want = a.value;
  if (a.ci) { v = v.toLowerCase(); want = want.toLowerCase(); }
  if (a.op === '=') return v === want;
  if (a.op === '~=') return v.split(/\s+/).includes(want);
  if (a.op === '|=') return v === want || v.startsWith(`${want}-`);
  if (a.op === '^=') return want !== '' && v.startsWith(want);
  if (a.op === '$=') return want !== '' && v.endsWith(want);
  return want !== '' && v.includes(want);
}

function nthMatches(el, { a, b }) {
  const pos = el.index + 1;
  if (a === 0) return pos === b;
  const n = (pos - b) / a;
  return Number.isInteger(n) && n >= 0;
}

function pseudoMatches(el, p) {
  if (STATE.has(p.name)) return true;
  if (p.name === 'root') return !el.parent;
  if (p.name === 'first-child') return el.parent !== null && el.index === 0;
  if (p.name === 'last-child') return el.parent !== null && el.index === el.parent.children.length - 1;
  if (p.name === 'only-child') return el.parent !== null && el.parent.children.length === 1;
  if (p.name === 'empty') return el.children.length === 0;
  if (p.name === 'nth-child') return el.parent !== null && nthMatches(el, p.nth);
  if (p.name === 'not') return !p.list.some((cx) => matchComplex(el, cx));
  return p.list.some((rel) => hasMatch(el, rel));
}

function compoundMatches(el, c) {
  if (c.tag && c.tag !== el.tag) return false;
  if (c.ids.some((id) => el.attrs.id !== id)) return false;
  if (c.classes.some((cl) => !el.classes.includes(cl))) return false;
  if (!c.attrs.every((a) => attrMatches(el, a))) return false;
  return c.pseudos.every((p) => pseudoMatches(el, p));
}

function descendants(el, out = []) {
  el.children.forEach((ch) => { out.push(ch); descendants(ch, out); });
  return out;
}

function hasMatch(el, rel) {
  const sibs = el.parent ? el.parent.children : [];
  const scope = {
    ' ': () => descendants(el),
    '>': () => el.children,
    '+': () => sibs.slice(el.index + 1, el.index + 2),
    '~': () => sibs.slice(el.index + 1),
  }[rel.lead]();
  return scope.some((cand) => matchFrom(cand, rel.parts, rel.parts.length - 1, (x) => scope.includes(x)));
}

function matchFrom(el, parts, i, anchor) {
  if (!compoundMatches(el, parts[i].compound)) return false;
  if (i === 0) return anchor ? anchor(el) : true;
  const sibs = el.parent ? el.parent.children : [];
  const comb = parts[i].comb;
  if (comb === '>') return el.parent !== null && matchFrom(el.parent, parts, i - 1, anchor);
  if (comb === '+') return el.index > 0 && matchFrom(sibs[el.index - 1], parts, i - 1, anchor);
  if (comb === '~') return sibs.slice(0, el.index).some((s) => matchFrom(s, parts, i - 1, anchor));
  for (let p = el.parent; p; p = p.parent) if (matchFrom(p, parts, i - 1, anchor)) return true;
  return false;
}

function matchComplex(el, parts) {
  return matchFrom(el, parts, parts.length - 1, null);
}

/** True when the element matches any selector of the list (a string). */
export function matches(el, selectorText) {
  return parseSelectorList(selectorText).some((cx) => matchComplex(el, cx));
}

// ---------- Tokens ----------

/** Custom properties a value reads with no fallback, when the lookup says they are undefined. */
export function undefinedVars(value, isDefined) {
  const missing = [];
  let at = value.indexOf('var(');
  while (at >= 0) {
    const open = at + 3;
    const close = readBalanced(value, open, value);
    const inner = value.slice(open + 1, close);
    const comma = splitTop(inner, ',');
    const name = comma[0].trim();
    if (!isDefined(name)) {
      if (comma.length === 1) missing.push(name);
      // A fallback is what the browser uses, so only its own var() calls matter.
      else missing.push(...undefinedVars(inner.slice(inner.indexOf(',') + 1), isDefined));
    }
    at = value.indexOf('var(', close);
  }
  return missing;
}

// ---------- The guard ----------

/** Throws when a hook entry has no class or no reason. */
export function checkHooks(hooks = []) {
  hooks.forEach((h) => {
    if (!h || !h.class) throw new Error('A script-hook entry needs a class name.');
    if (!h.reason || !String(h.reason).trim()) {
      throw new Error(`Script-hook class "${h.class}" is listed without a reason.`);
    }
  });
}

function compileRules(css) {
  return parseCss(css).map((r) => ({ ...r, list: r.selector.startsWith('@') ? [] : parseSelectorList(r.selector) }));
}

function subjectClasses(parts) {
  return parts[parts.length - 1].compound.classes;
}

function ownTokens(el, rules) {
  const own = new Set();
  const take = (decls) => decls.filter((d) => d.prop.startsWith('--')).forEach((d) => own.add(d.prop));
  rules.forEach((r) => { if (r.list.some((cx) => matchComplex(el, cx))) take(r.decls); });
  if (el.attrs.style) take(parseDeclarations(el.attrs.style));
  return own;
}

function tokenSet(el, rules, cache) {
  if (cache.has(el)) return cache.get(el);
  const set = new Set([...(el.parent ? tokenSet(el.parent, rules, cache) : []), ...ownTokens(el, rules)]);
  cache.set(el, set);
  return set;
}

function tokenProblems(el, rules, tokens, where) {
  const out = [];
  const check = (decls, source) => decls.forEach((d) => {
    undefinedVars(d.value, (n) => tokens.has(n)).forEach((n) => {
      out.push(`${where}: ${source} uses ${n} in "${d.prop}" but no token block defines it where it renders.`);
    });
  });
  rules.forEach((r) => { if (r.list.some((cx) => matchComplex(el, cx))) check(r.decls, `rule "${r.selector}"`); });
  if (el.attrs.style) check(parseDeclarations(el.attrs.style), 'an inline style');
  return out;
}

function classProblems(el, rules, hookSet, where) {
  const out = [];
  el.classes.filter((c) => !hookSet.has(c)).forEach((cls) => {
    const covered = rules.some((r) => r.list.some((cx) => matchComplex(el, cx) && subjectClasses(cx).includes(cls)));
    if (covered) return;
    const elsewhere = rules.filter((r) => r.list.some((cx) => subjectClasses(cx).includes(cls))).map((r) => r.selector);
    const names = [...new Set(elsewhere)].slice(0, 3).join(' | ');
    const hint = elsewhere.length ? ` Rules exist only elsewhere: ${names}.` : '';
    out.push(`${where}: class "${cls}" on <${el.tag}> has no rule that matches where it renders.${hint}`);
  });
  return out;
}

/**
 * Checks every state of a surface against the stylesheet.
 * states: [{ name, html }]; wrapper: markup with {{content}}; hooks: [{ class, reason }].
 * Returns a list of one-sentence problems (empty when clean).
 */
export function checkSurface({ css, states, wrapper = '{{content}}', hooks = [], themes = ['dark', 'light'] }) {
  checkHooks(hooks);
  const rules = compileRules(css);
  const hookSet = new Set(hooks.map((h) => h.class));
  const problems = new Set();
  states.forEach((state) => {
    const markup = wrapper.replace('{{content}}', () => state.html);
    themes.forEach((theme) => {
      const { all } = parseHtml(markup, { theme });
      const cache = new Map();
      all.forEach((el) => {
        const where = `State "${state.name}" (${theme})`;
        if (theme === themes[0]) {
          classProblems(el, rules, hookSet, `State "${state.name}"`).forEach((p) => problems.add(p));
        }
        tokenProblems(el, rules, tokenSet(el, rules, cache), where).forEach((p) => problems.add(p));
      });
    });
  });
  return [...problems];
}
