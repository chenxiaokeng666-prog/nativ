import { validateContracts } from '../tools/validate.js';

export async function runValidate(targetDirArg?: string, options: { strict?: boolean } = {}) {
  const { lines, failed } = validateContracts(targetDirArg, options);
  console.log(lines.join('\n'));
  if (failed) process.exitCode = 1;
}
