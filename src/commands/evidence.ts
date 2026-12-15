// `nativ evidence <ids...>`: the PR evidence pack for tasks or milestones, as Markdown or JSON.
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { buildEvidence, renderEvidenceMarkdown } from '../modules/app/index.js';

export interface EvidenceCliOptions {
  json?: boolean;
  out?: string;
  base?: string;
  dir?: string;
}

export async function runEvidence(ids: string[], options: EvidenceCliOptions = {}) {
  const res = await buildEvidence({ dir: options.dir, ids, base: options.base });
  if (!res.ok) {
    console.error(pc.red(`✖ ${res.reason}`));
    process.exitCode = 1;
    return;
  }
  const text = options.json ? JSON.stringify(res.pack, null, 2) : renderEvidenceMarkdown(res.pack);
  if (!options.out) {
    console.log(text);
    return;
  }
  const file = path.resolve(options.out);
  fs.writeFileSync(file, `${text}\n`);
  console.error(pc.green(`✔ Wrote the evidence for ${res.pack.tasks.length} task(s) to ${file}`));
}
