// Rules for words a person reads on screen. Each returns the offending text or null.
const RULES = [
  ['a run id shown as a model name', /\b(?:model|using)\s*:?\s*(run-[\w-]+)/i],
  ['a raw fraction', /(?<![\d.])0\.\d{3,}(?![\d.])/],
  ['an ISO date', /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}[\d:.]*Z?/],
  ['an undefined or null value', /\b(?:undefined|null|NaN|\[object Object\])\b/]
];

// Lines describing each rule broken by the text of one screen.
export function textIssues(screen, text) {
  const lines = [];
  for (const [label, re] of RULES) {
    const hit = re.exec(text);
    if (hit) lines.push(`${screen}: ${label}: "${hit[0]}"`);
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
