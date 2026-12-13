import { runDoctorChecks } from '../tools/doctor.js';
import type { DoctorOptions, DoctorReport } from '../tools/doctor.js';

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
    const { on, off } = report.parts;
    const extra = [`Parts on: ${on.join(', ')}`, `Parts off: ${off.join(', ') || 'none'}`];
    console.log([...lines, ...extra].join('\n'));
  }
  if (!report.ok) process.exitCode = 1;
  return report;
}
