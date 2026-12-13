import fs from 'node:fs';
import path from 'node:path';
import { resolveAssetDir, CRITICAL_ITEMS } from '../../modules/state/index.js';

// The one source of the agent directive: roles, task loop, ladder and air-gap rules.
// Session context and the plugin agent bodies render from here so the copies cannot drift.

/** The full directive text, read from templates/AGENTS.md; a missing file fails loudly. */
export function directiveText(): string {
  const file = path.join(resolveAssetDir(import.meta.url, 'templates'), 'AGENTS.md');
  if (!fs.existsSync(file)) throw new Error(`directive template missing: ${file}`);
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd() + charterSection();
}

// The owner-only list renders from critical-list.ts so the text cannot drift from the code.
function charterSection(): string {
  const items = CRITICAL_ITEMS.map((item, i) => `${i + 1}. ${item}`).join('\n');
  return `\n\n## Critical list\n\nOnly these reach the owner; every card names one:\n\n${items}\n`;
}

const ROLE_ROW = /^\| \*\*(.+?)\*\* \|/;

/** The directive without its top title, for embedding under another heading. */
export function renderDirective(): string {
  return directiveText().replace(/^# .*\n+/, '');
}

/** The role table row for a role name such as 'worker', or null when there is none. */
function roleRow(role: string): string | null {
  const rows = directiveText().split('\n');
  return rows.find((line) => ROLE_ROW.exec(line)?.[1]?.toLowerCase() === role.toLowerCase()) ?? null;
}

function section(heading: string): string {
  const start = directiveText().indexOf(`## ${heading}`);
  if (start < 0) throw new Error(`directive section missing: ${heading}`);
  const next = directiveText().indexOf('\n## ', start + 1);
  return directiveText().slice(start, next < 0 ? undefined : next).trim();
}

/** What one role needs from the directive: its role row, the escalation rule and the air-gap. */
export function renderRoleSlice(role: string): string {
  const row = roleRow(role);
  if (!row) throw new Error(`directive has no role: ${role}`);
  const header = directiveText().split('\n').filter((l) => l.startsWith('| Role |') || l.startsWith('| :---'));
  const parts = [
    ['Your role in the directive:', '', ...header, row].join('\n'),
    section('When the contract is wrong'),
    section('Air-gap (critical)'),
  ];
  return parts.join('\n\n');
}
