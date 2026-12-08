import { loadCodeStyle, styleStaleness } from './style-store.js';

type CheckStatus = 'ok' | 'warn' | 'fail' | 'info';

export interface StyleFinding { id: string; status: CheckStatus; message: string }

export function checkCodeStyle(root: string): StyleFinding[] {
  const mk = (id: string, status: CheckStatus, message: string): StyleFinding[] =>
    [{ id: `style:${id}`, status, message }];
  const { file, unreadable, problems } = loadCodeStyle(root);
  if (unreadable) {
    return mk('invalid', 'warn', `.ai/code_style.json cannot be used (${problems[0]}). `
      + 'Fix it or run `nativ style scan` again.');
  }
  if (!file) return [];
  const findings: StyleFinding[] = [];
  const age = styleStaleness(root, file);
  if (age?.stale) {
    const why = age.gone
      ? 'its scanned commit is no longer in history'
      : `it is ${age.behind} commits behind HEAD`;
    findings.push(...mk('stale', 'info', `The code style scan is stale: ${why}. Run \`nativ style scan\`.`));
  }
  const pending = file.decisions.filter((d) => d.status === 'pending');
  if (pending.length) {
    const rules = pending.map((d) => d.rule).join(', ');
    findings.push(...mk('pending', 'info', `${pending.length} code style decisions are pending (${rules}): `
      + 'nativ style decide <rule> --follow nativ|codebase'));
  }
  return findings;
}
