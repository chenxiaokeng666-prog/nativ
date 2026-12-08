import path from 'node:path';
import { runDoctorChecks } from '../tools/doctor.js';
import type { DoctorOptions, DoctorReport } from '../tools/doctor.js';
import { partsReport } from './parts.js';

export { collectChecks, analyzeMcpList, checkAntigravityHooks } from '../tools/doctor.js';
export type { CheckStatus, DoctorCheck, DoctorOptions, DoctorReport } from '../tools/doctor.js';

export async function runDoctor(
  targetDirArg?: string,
  options: DoctorOptions = {},
): Promise<DoctorReport> {
  const { report, lines } = await runDoctorChecks(targetDirArg, options);
  if (options.json) {
    console.log(lines.join('\n'));
  } else {
    const parts = partsReport(path.resolve(targetDirArg || process.cwd()));
    const extra = [`Parts on: ${parts.on.join(', ')}`, `Parts off: ${parts.off.join(', ') || 'none'}`];
    console.log([...lines, ...extra].join('\n'));
  }
  if (!report.ok) process.exitCode = 1;
  return report;
}
