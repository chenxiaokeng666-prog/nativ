// `nativ contract diff`: compare the code with .ai/api_contracts.json and the ui_specs.md Component Map.
import path from 'node:path';
import pc from 'picocolors';
import {
  checkContractDrift, driftReportLines, loadContractDriftSettings,
} from '../modules/guards/index.js';

export interface ContractDiffOptions {
  json?: boolean;
  exitCode?: boolean;
  only?: string;
  files?: string;
}

export async function runContractDiff(targetDir: string | undefined, options: ContractDiffOptions = {}) {
  const root = path.resolve(targetDir || process.cwd());
  if (options.only && options.only !== 'api' && options.only !== 'ui') {
    console.error(pc.red('--only must be api or ui'));
    process.exitCode = 1;
    return;
  }
  const scope = options.files ? options.files.split(',').map((f) => f.trim()).filter(Boolean) : undefined;
  const settings = loadContractDriftSettings(root);
  const report = checkContractDrift(root, {
    settings, scope, api: options.only !== 'ui', ui: options.only !== 'api',
  });
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const line of driftReportLines(report, settings)) {
      const color = /^(?:Served|In the API|Component Map)/.test(line) ? pc.yellow
        : /^No contract drift/.test(line) ? pc.green : (s: string) => s;
      console.log(color(line));
    }
  }
  if (options.exitCode && report.issues.length > 0) process.exitCode = 1;
}
