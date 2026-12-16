import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planSetup, applySetup, AGENT_FILES } from '../dist/core/setup-assets.js';
import { planAgentFiles, staleAgentFiles, getTemplatesDir } from '../dist/modules/setup/index.js';
import { loadSettings } from '../dist/modules/settings/index.js';

const opts = { command: 'nativ', hasBinary: () => true };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-agents-'));
const rel = `.claude/agents/${AGENT_FILES[0]}`;
const file = path.join(root, rel);
const stale = () => staleAgentFiles(planAgentFiles(root, getTemplatesDir(), loadSettings(root).roles));

// Setup without project files creates no agent files
applySetup(root, opts);
assert.equal(fs.existsSync(file), false);
assert.deepEqual(stale(), []);

// A pristine managed file from an older template is refreshed
applySetup(root, { ...opts, projectFiles: true });
const current = fs.readFileSync(file, 'utf8');
const body = current.split('\n').filter((l) => !l.includes('nativ:managed')).join('\n');
const older = planSetup(root, opts); // keep import used
assert.ok(older);
const { stampManaged } = await import('../dist/core/setup/types.js');
fs.writeFileSync(file, stampManaged(body + '\nolder line\n'));
assert.deepEqual(stale(), [rel]);
applySetup(root, opts);
assert.equal(fs.readFileSync(file, 'utf8'), current);
assert.deepEqual(stale(), []);

// A hand-edited file is left alone and not reported
const edited = current + '\nmine\n';
fs.writeFileSync(file, edited);
applySetup(root, opts);
assert.equal(fs.readFileSync(file, 'utf8'), edited);
assert.deepEqual(stale(), []);

console.log('local agents refresh: ok');
