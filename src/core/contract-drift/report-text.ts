// Plain-text rendering of a drift report, shared by `nativ contract diff` and the MCP tool.
import type { DriftKind, DriftReport } from './types.js';
import type { ContractDriftSettings } from './settings.js';

const SECTIONS: { kinds: DriftKind[]; title: string }[] = [
  { kinds: ['undocumented-route'], title: 'Served but not in the API contract' },
  { kinds: ['missing-route'], title: 'In the API contract but not served' },
  { kinds: ['ui-missing-file', 'ui-missing-component'], title: 'Component Map entries that do not match the code' },
];

export function driftReportLines(report: DriftReport, settings: ContractDriftSettings): string[] {
  const lines: string[] = [];
  const a = report.api;
  lines.push(a.checked
    ? `API: ${a.codeRoutes} route(s) in code, ${a.contractRoutes} in the contract, ${a.matched} matched`
    : `API: not checked (${a.reason ?? 'skipped'})`);
  const u = report.ui;
  lines.push(u.checked
    ? `UI: ${u.components} component(s) in the Component Map`
    : `UI: not checked (${u.reason ?? 'skipped'})`);
  for (const s of SECTIONS) {
    const hits = report.issues.filter((i) => s.kinds.includes(i.kind));
    if (!hits.length) continue;
    lines.push('', `${s.title} (${hits.length}):`, ...hits.map((i) => `  - ${i.message}`));
  }
  lines.push('');
  lines.push(report.issues.length ? `${report.issues.length} drift issue(s).` : 'No contract drift found.');
  lines.push(`Gates: contractDrift.mode = ${settings.mode}, contractDrift.missingRoutes = ${settings.missingRoutes}`);
  return lines;
}
