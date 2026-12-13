// Rules for words a person reads on screen. Each rule gives the offending text or nothing.
const PROVIDERS = 'claude-cli|claude-api|codex-cli|openai-api|gemini-cli|gemini-api|antigravity-cli';
const RAW_IDS = new RegExp(`(?<![\\w-])(?:Pm|${PROVIDERS})(?![\\w-])`);

// [label, pattern, optional label of a rule that already covers the same text]
const RULES = [
  ['a run id shown as a model name', /\b(?:model|using)\s*:?\s*(run-[\w-]+)/i],
  ['a lane id', /(?<![\w-])s:[\w-]{4,}|\/a:[\w-]+/],
  ['a session id', /\bsession[ :-]+[0-9a-f]{8,}\b/i],
  ['a run id', /\brun[-:][0-9a-f]{6,}\b/i, 'a run id shown as a model name'],
  ['a UUID', /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i],
  ['a long hex id', /(?<![\w-])[0-9a-f]{12,}(?![\w-])/i],
  ['a number with three decimals', /(?<![\d.:])\d+\.\d{3,}(?![\d.])/],
  ['an ISO date or time', /\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}[\d:.]*Z?)?/],
  ['an undefined or null value', /\b(?:undefined|null|NaN)\b|\[object/],
  ['a raw role or provider id', RAW_IDS]
];

// Lines describing each rule broken by the visible text of one screen.
export function textIssues(screen, text) {
  const lines = [];
  const hit = new Set();
  for (const [label, re, coveredBy] of RULES) {
    const found = re.exec(text);
    if (!found || (coveredBy && hit.has(coveredBy))) continue;
    hit.add(label);
    lines.push(`${screen}: ${label}: "${found[0]}"`);
  }
  return lines;
}

// Cards are { name, text, task }. workers maps a task id to how many agents worked on it.
export function agentIssues(screen, cards, workers = {}) {
  const lines = [];
  const byTask = new Map();
  for (const card of cards) {
    const bad = /\b(?:unknown|not set)\b/i.exec(card.text);
    if (bad) lines.push(`${screen}: "${bad[0]}" on the agent "${card.name}"`);
    if (card.name === 'Main') lines.push(`${screen}: an agent called "Main"`);
    if (card.task) byTask.set(card.task, (byTask.get(card.task) || 0) + 1);
  }
  for (const [task, count] of byTask) {
    if (count > 1 && count > (workers[task] || 1)) {
      lines.push(`${screen}: ${count} agent cards for ${task}, but ${workers[task] || 1} worked on it`);
    }
  }
  return lines;
}

// Tiles are { title, text }. A line of the body that only repeats the title is a doubled label.
export function tileIssues(screen, tiles) {
  const lines = [];
  for (const { title, text } of tiles) {
    const clean = title.trim().toLowerCase();
    const body = text.split('\n').map((l) => l.trim().toLowerCase().replace(/:$/, ''));
    if (clean && body.includes(clean)) lines.push(`${screen}: the tile title "${title}" is repeated in its body`);
  }
  return lines;
}

// Facts shown on two screens under one label must match.
export function disagreements(facts) {
  const seen = new Map();
  const lines = [];
  for (const { screen, label, value } of facts) {
    const first = seen.get(label);
    if (!first) seen.set(label, { screen, value });
    else if (first.value !== value) {
      lines.push(`${label} is ${first.value} on ${first.screen} but ${value} on ${screen}`);
    }
  }
  return lines;
}

// Where each fact must show; a screen without one of its facts fails.
export const FACT_SCREENS = {
  milestone: ['home', 'tasks', 'benchmarks'],
  'first-try': ['home', 'benchmarks'],
  'live-agents': ['agents', 'sidebar'],
  'review-count': ['review', 'sidebar', 'right'],
  'needs-you': ['right']
};
const PANELS = ['sidebar', 'right'];

// Facts a screen page must carry: its own plus the sidebar and right panel facts every page has.
export function expectedFacts(screen) {
  return Object.keys(FACT_SCREENS).filter((fact) => {
    const where = FACT_SCREENS[fact];
    return where.includes(screen) || where.some((w) => PANELS.includes(w));
  });
}

// facts: { screen, label, value }[] read from one screen; one line per fact that is not there.
export function missingFacts(screen, facts) {
  const have = new Set(facts.map((f) => f.label));
  return expectedFacts(screen).filter((f) => !have.has(f))
    .map((f) => `${screen}: the fact ${f} is missing (no element has data-fact="${f}")`);
}

// probe is what the page collected: errors, requests and whether it finished loading.
export function probeIssues(screen, probe) {
  const lines = probe.errors.map((e) => `${screen}: console error: ${e}`);
  for (const url of probe.foreign) lines.push(`${screen}: request to another host: ${url}`);
  for (const url of probe.writes) lines.push(`${screen}: a request that is not GET: ${url}`);
  if (probe.loading) lines.push(`${screen}: still loading after 20 seconds: "${probe.loading}"`);
  return lines;
}
