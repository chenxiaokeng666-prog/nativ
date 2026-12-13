import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Real path, so an 8.3 short TEMP on Windows matches what git and node report.
export function makeTmpRoot(prefix) {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}
