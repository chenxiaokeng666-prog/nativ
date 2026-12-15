// `nativ risk <ids...>`: the files of tasks or milestones ranked by risk, riskiest first.
import pc from 'picocolors';
import { buildEvidence, renderRiskText, RISK_FORMAT_VERSION } from '../modules/app/index.js';
import { redactSecrets } from '../modules/state/index.js';

export interface RiskCliOptions {
  json?: boolean;
  base?: string;
  all?: boolean;
  limit?: number;
  dir?: string;
}

export async function runRisk(ids: string[], options: RiskCliOptions = {}) {
  const res = await buildEvidence({ dir: options.dir, ids, base: options.base });
  if (!res.ok) {
    console.error(pc.red(`✖ ${res.reason}`));
    process.exitCode = 1;
    return;
  }
  const { summary, files } = res.pack.risk;
  if (options.json) {
    console.log(JSON.stringify({
      version: RISK_FORMAT_VERSION, generatedAt: res.pack.generatedAt, head: res.pack.head,
      ...(options.base ? { base: options.base } : {}), tasks: res.pack.tasks.map((t) => t.id), summary, files,
    }, null, 2));
    return;
  }
  console.log(redactSecrets(renderRiskText(files, { all: options.all, limit: options.limit })));
}
