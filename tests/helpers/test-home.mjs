// Import first: gives this process its own throwaway nativ home, removed when it exits.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'nativ-test-home-')));
process.env.NATIV_HOME = home;
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
export const testHome = home;
