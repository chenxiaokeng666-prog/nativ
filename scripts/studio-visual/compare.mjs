// Pure comparison for the canvas check: no browser, no files. Works on plain element lists.
// An item: { text, fontFamily, fontSize, fontWeight, letterSpacing, color, background,
// border: [[w, style, color] x4], radius: [x4], padding: [x4], x, y, w, h, boxId, clipped, effBg }.

export class AllowError extends Error {}

const TOL = { size: 1, pos: 4, spacing: 0.2 };
const BOX_PROPS = new Set(['background', 'border', 'radius', 'padding', 'x', 'y', 'w', 'h']);
// Property name, kind, tolerance.
const PROPS = [
  ['fontFamily', 'family'], ['fontSize', 'num', TOL.size], ['fontWeight', 'str'],
  ['letterSpacing', 'num', TOL.spacing], ['color', 'color'], ['background', 'color'],
  ['border', 'border'], ['radius', 'nums', TOL.size], ['padding', 'nums', TOL.size],
  ['x', 'num', TOL.pos], ['y', 'num', TOL.pos], ['w', 'num', TOL.size], ['h', 'num', TOL.size]
];

// Same text on both pages: spaces collapse and dashes are the plain minus (the brand rule).
export function normText(text) {
  return String(text).replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
}

export function parseColor(value) {
  const m = /rgba?\(([^)]+)\)/.exec(String(value));
  if (!m) return null;
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
}

function sameColor(a, b) {
  const x = parseColor(a);
  const y = parseColor(b);
  if (!x || !y) return a === b;
  if (x.a === 0 && y.a === 0) return true;
  const near = (p, q) => Math.abs(p - q) <= 1;
  return near(x.r, y.r) && near(x.g, y.g) && near(x.b, y.b) && Math.abs(x.a - y.a) <= 0.02;
}

const family = (v) => String(v).split(',')[0].replace(/["']/g, '').trim().toLowerCase();
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const nearAll = (a, b, tol) => a.length === b.length && a.every((v, i) => near(v, b[i], tol));

function sameSide(a, b) {
  const none = (s) => s[0] === 0 || s[1] === 'none';
  if (none(a) && none(b)) return true;
  return near(a[0], b[0], TOL.size) && a[1] === b[1] && sameColor(a[2], b[2]);
}

const SAME = {
  family: (a, b) => family(a) === family(b),
  num: (a, b, tol) => near(a, b, tol),
  nums: (a, b, tol) => nearAll(a, b, tol),
  str: (a, b) => String(a) === String(b),
  color: sameColor,
  border: (a, b) => a.length === b.length && a.every((s, i) => sameSide(s, b[i]))
};

const side = (s) => (s[0] === 0 || s[1] === 'none' ? 'none' : `${s[0]}px ${s[1]} ${s[2]}`);

function show(prop, v) {
  if (prop === 'border') return v.map(side).join(' / ');
  if (Array.isArray(v)) return v.map((n) => `${n}px`).join(' ');
  if (['fontSize', 'letterSpacing', 'x', 'y', 'w', 'h'].includes(prop)) return `${v}px`;
  return String(v);
}

function line(text, property, canvas, studio, shown = `"${text}"`) {
  const body = property === 'missing' ? 'canvas shows it, Studio does not'
    : property === 'extra' ? 'Studio shows it, canvas does not'
    : `canvas ${canvas}, Studio ${studio}`;
  return { text, property, canvas, studio, line: `${shown} ${property}: ${body}` };
}

// Same text pairs by order of appearance: first with first, second with second.
export function pairItems(canvas, studio) {
  const seen = new Map();
  for (const s of studio) {
    const key = normText(s.text);
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key).push(s);
  }
  const used = new Map();
  const taken = new Set();
  const pairs = [];
  const missing = [];
  for (const c of canvas) {
    const key = normText(c.text);
    const n = used.get(key) || 0;
    used.set(key, n + 1);
    const s = (seen.get(key) || [])[n];
    if (s) { pairs.push([c, s]); taken.add(s); } else missing.push(c);
  }
  pairPlaceholders(missing, studio, taken, pairs);
  const extra = studio.filter((s) => !taken.has(s));
  return { pairs, missing: missing.filter((c) => !c.paired), extra };
}

const HOLE = /(\[\$(?: [A-Za-z][A-Za-z ]*)?\]|\[n\])/g;
const COUNT = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)`;
const MONEY = String.raw`\$(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?`;

const escapeText = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// [$] or [$ words] reads as a money amount, [n] as a whole number; the rest is literal.
function placeholderRegex(text) {
  const parts = normText(text).split(HOLE);
  const body = parts.map((p, i) => {
    if (i % 2 === 0) return escapeText(p);
    return p === '[n]' ? COUNT : MONEY;
  });
  return new RegExp(`^${body.join('')}$`);
}

function pairPlaceholders(missing, studio, taken, pairs) {
  for (const c of missing) {
    if (!normText(c.text).match(HOLE)) continue;
    const re = placeholderRegex(c.text);
    const s = studio.find((x) => !taken.has(x) && re.test(normText(x.text)));
    if (!s) continue;
    taken.add(s);
    c.paired = true;
    pairs.push([c, s]);
  }
}

function asShown(c, s) {
  const text = normText(c.text);
  return c.paired ? `"${text}" (as "${normText(s.text)}")` : `"${text}"`;
}

// One difference per property of a pair; a shared box is reported once.
export function compareItems(canvas, studio) {
  const { pairs, missing, extra } = pairItems(canvas, studio);
  const out = missing.map((c) => line(normText(c.text), 'missing'));
  for (const s of extra) out.push(line(normText(s.text), 'extra'));
  const seenBox = new Set();
  for (const [c, s] of pairs) {
    for (const [prop, kind, tol] of PROPS) {
      if (c[prop] === undefined || s[prop] === undefined) continue;
      // Frame panels fill the page, so their height differs by design (#bento-visual).
      if (prop === 'h' && c.panel && s.panel) continue;
      if (SAME[kind](c[prop], s[prop], tol)) continue;
      const dedupe = `${c.boxId}|${prop}`;
      if (BOX_PROPS.has(prop) && seenBox.has(dedupe)) continue;
      seenBox.add(dedupe);
      const shown = asShown(c, s);
      out.push(line(normText(c.text), prop, show(prop, c[prop]), show(prop, s[prop]), shown));
    }
  }
  return out;
}

function luminance({ r, g, b }) {
  const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Checks one page needs no canvas for: contrast, sideways scroll, clipped text.
export function pageIssues(items, page, { contrast = true, min = 4.5 } = {}) {
  const out = [];
  if (page && page.scrollWidth > page.clientWidth + 1) {
    const wide = `${page.scrollWidth}px wide in ${page.clientWidth}px`;
    out.push({ text: 'page', property: 'scroll', line: `page scrolls sideways: ${wide}` });
  }
  for (const it of items) {
    const text = normText(it.text);
    if (it.clipped) out.push({ ...line(text, 'clipped'), line: `"${text}" is clipped` });
    const fg = parseColor(it.color);
    if (!contrast || !fg || !it.effBg) continue;
    const bg = { r: it.effBg[0], g: it.effBg[1], b: it.effBg[2] };
    const mixed = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a) };
    const ratio = contrastRatio(mixed, bg);
    if (ratio < min) {
      out.push({ ...line(text, 'contrast'), line: `"${text}" contrast: ${ratio.toFixed(1)}:1, needs ${min}:1` });
    }
  }
  return out;
}

// Rows of #bento-placement and #bento-data-gaps: the first cell of each table row.
export function parseSpecRows(markdown) {
  const rows = [];
  let section = null;
  for (const raw of String(markdown).split(/\r?\n/)) {
    const head = /^###\s+(\S+)/.exec(raw);
    if (head) { section = ['bento-placement', 'bento-data-gaps'].includes(head[1]) ? head[1] : null; continue; }
    if (!section || !raw.startsWith('|')) continue;
    const cell = raw.split('|')[1].replace(/`/g, '').trim();
    if (!cell || /^[:-]+$/.test(cell) || /^(Function|Canvas)$/.test(cell)) continue;
    rows.push({ section, name: cell });
  }
  return rows;
}

function rowNamed(reason, rows) {
  const tag = /#(bento-placement|bento-data-gaps)\b[\s:,-]*/.exec(reason);
  if (!tag) return 'names no #bento-placement or #bento-data-gaps row';
  const rest = reason.slice(tag.index + tag[0].length).toLowerCase();
  const hit = rows.some((r) => r.section === tag[1] && rest.startsWith(r.name.toLowerCase()));
  return hit ? null : `names a row that #${tag[1]} does not have`;
}

// Throws AllowError for a wildcard, a missing field or a reason that names no known row.
export function validateAllow(entries, rows) {
  if (!Array.isArray(entries)) throw new AllowError('The allow file must be a list of entries.');
  entries.forEach((e, i) => {
    const at = `Allow entry ${i + 1}`;
    for (const f of ['text', 'property', 'reason']) {
      if (typeof e?.[f] !== 'string' || !e[f].trim()) throw new AllowError(`${at} needs a ${f}.`);
    }
    if (/[*?]/.test(e.text) || /[*?]/.test(e.property)) throw new AllowError(`${at} uses a wildcard.`);
    const bad = rowNamed(e.reason, rows);
    if (bad) throw new AllowError(`${at} reason ${bad}.`);
  });
}

// Drops the differences an entry allows; an entry that matched nothing is refused.
export function applyAllow(diffs, entries, rows, width) {
  validateAllow(entries, rows);
  const active = entries.filter((e) => !e.widths || e.widths.includes(width));
  const hit = new Set();
  const left = diffs.filter((d) => {
    const i = active.findIndex((e) => normText(e.text) === d.text && e.property === d.property);
    if (i >= 0) hit.add(i);
    return i < 0;
  });
  const stale = active.filter((_, i) => !hit.has(i));
  if (stale.length) {
    const names = stale.map((e) => `"${e.text}" ${e.property}`).join(', ');
    throw new AllowError(`Allow entry matches nothing any more, remove it: ${names}.`);
  }
  return left;
}
