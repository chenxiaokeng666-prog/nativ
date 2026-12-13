// Reads a page in the browser: its elements with their looks and boxes. No comparing here.
export const REGIONS = {
  main: { canvas: 'main.mc-main', studio: 'main#main' },
  sidebar: { canvas: 'nav[aria-label="Main"]', studio: 'aside.side' },
  right: { canvas: 'aside[aria-label="Decisions and messages"]',
    studio: 'aside[aria-label="Decisions and messages"]' }
};

// The region a screen is compared on; frame is the three panel boxes.
export function regionName(screen) {
  if (screen === 'frame') return 'frame';
  return ['sidebar', 'right'].includes(screen) ? screen : 'main';
}

// Runs in the page. Returns { missing, items, page } for one region selector.
const READER = String.raw`(sel, panels) => {
  const px = (v) => Math.round(parseFloat(v) * 100) / 100 || 0;
  const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); return m ? m[1].split(/[ ,/]+/).map(Number) : null; };
  const visible = (el, cs) => {
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  };
  const CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
  const sides = (cs, k) => ['Top', 'Right', 'Bottom', 'Left'].map((s) => cs[k + s]);
  const border = (cs) => ['Top', 'Right', 'Bottom', 'Left'].map((s) =>
    [px(cs['border' + s + 'Width']), cs['border' + s + 'Style'], cs['border' + s + 'Color']]);
  const hasBox = (cs) => {
    const c = rgb(cs.backgroundColor) || [0, 0, 0, 0];
    return (c.length > 3 ? c[3] > 0 : true) || border(cs).some((b) => b[0] > 0 && b[1] !== 'none');
  };
  const effBg = (el) => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage !== 'none') return null;
      layers.unshift(rgb(cs.backgroundColor) || [0, 0, 0, 0]);
    }
    return layers.reduce((acc, l) => { const a = l.length > 3 ? l[3] : 1;
      return [0, 1, 2].map((i) => l[i] * a + acc[i] * (1 - a)); }, [255, 255, 255]);
  };
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3)
    .map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  const labelOf = (el) => {
    if (!el.matches('button,a,[role=button],[role=tab]') || el.textContent.trim()) return '';
    return (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
  };
  const clipped = (el) => {
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) return true;
    const range = document.createRange(); range.selectNodeContents(el);
    const t = range.getBoundingClientRect();
    for (let n = el.parentElement; n; n = n.parentElement) {
      const c = getComputedStyle(n);
      const clipX = ['hidden', 'clip'].includes(c.overflowX), clipY = ['hidden', 'clip'].includes(c.overflowY);
      if (!clipX && !clipY) continue;
      const b = n.getBoundingClientRect();
      if (clipX && (t.right > b.right + 1 || t.left < b.left - 1)) return true;
      if (clipY && (t.bottom > b.bottom + 1 || t.top < b.top - 1)) return true;
    }
    return false;
  };
  const record = (text, el, root, ox, oy, ids) => {
    let box = el;
    for (let n = el; n; n = n.parentElement) {
      if (hasBox(getComputedStyle(n))) { box = n; break; }
      if (n === root) break;
    }
    if (!ids.has(box)) ids.set(box, ids.size);
    const cs = getComputedStyle(el), bs = getComputedStyle(box), r = box.getBoundingClientRect();
    return { text, fontFamily: cs.fontFamily, fontSize: px(cs.fontSize), fontWeight: cs.fontWeight,
      letterSpacing: px(cs.letterSpacing), color: cs.color, background: bs.backgroundColor,
      border: border(bs), radius: CORNERS.map((c) => px(bs['border' + c + 'Radius'])),
      padding: sides(bs, 'padding').map(px),
      x: Math.round(r.left + scrollX - ox), y: Math.round(r.top + scrollY - oy),
      w: Math.round(r.width), h: Math.round(r.height), boxId: ids.get(box),
      clipped: clipped(el), effBg: effBg(el), panel: box === root };
  };
  const page = { scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth };
  if (panels) {
    const ids = new Map();
    const items = Object.entries(panels).map(([name, s]) => [name, document.querySelector(s)])
      .filter(([, el]) => el && visible(el, getComputedStyle(el)))
      .map(([name, el]) => ({ ...record('panel ' + name, el, el, 0, 0, ids), panel: true }));
    return { missing: false, items, page };
  }
  const root = document.querySelector(sel);
  if (!root) return { missing: true, items: [], page };
  const rb = root.getBoundingClientRect(), ox = rb.left + scrollX, oy = rb.top + scrollY;
  const ids = new Map(), items = [];
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('svg,script,style')) continue;
    const cs = getComputedStyle(el);
    if (!visible(el, cs)) continue;
    const text = ownText(el) || labelOf(el);
    if (text) items.push(record(text, el, root, ox, oy, ids));
  }
  return { missing: false, items, page };
}`;

function expression(selector, panels) {
  return `(${READER})(${JSON.stringify(selector)}, ${JSON.stringify(panels)})`;
}

// Reads one page; side is 'canvas' or 'studio'. A panel that is not there is just absent.
export async function collectPage(page, screen, side) {
  const name = regionName(screen);
  if (name === 'frame') {
    const panels = Object.fromEntries(['sidebar', 'main', 'right'].map((k) => [k, REGIONS[k][side]]));
    return page.evaluate(expression(null, panels));
  }
  return page.evaluate(expression(REGIONS[name][side], null));
}
