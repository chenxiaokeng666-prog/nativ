import assert from 'node:assert/strict';
import { parseVerdict, checkMilestone, verdictInstruction } from '../dist/runner/milestone-check.js';

const text = verdictInstruction();
const shape = text.split('\n').find((line) => line.startsWith('VERDICT '));
assert.ok(shape, 'the instruction shows the verdict line');
assert.match(text, /do not run nativ finding add or nativ verdict/);

// Every kind and severity the prompt offers is one the parser accepts, so a verifier that follows it is read.
const choices = (field) => new RegExp(`"${field}":"([^"]+)"`).exec(shape)[1].split('|');
assert.deepEqual(choices('verdict'), ['pass', 'fail']);
for (const kind of choices('kind')) {
  for (const severity of choices('severity')) {
    const finding = { taskId: 't1', kind, severity, file: 'src/a.ts' };
    const line = `VERDICT ${JSON.stringify({ verdict: 'fail', summary: 'x', findings: [finding] })}`;
    assert.equal(parseVerdict(`report\n${line}`).findings.length, 1, `${kind}/${severity} parses`);
  }
}
assert.equal(parseVerdict('VERDICT {"verdict":"pass","summary":"ok","findings":[]}').verdict, 'pass');

// The queue's milestone check sends that exact line to the verifier.
let prompt = '';
const passed = 'VERDICT {"verdict":"pass","summary":"ok","findings":[]}';
const deps = {
  verify: async () => ({ failed: 0, tasks: [] }),
  role: async (input) => {
    prompt = input.prompt;
    return { status: 'done', text: passed };
  },
  architect: async () => '{"tasks":[]}',
  addTask: async () => 'task-1',
  digest: () => {},
};
const opts = { root: '.', cwd: '.', milestoneId: 'm1', tasksSummary: '', baseRef: 'a', branch: 'b', fixRounds: 0 };
assert.equal((await checkMilestone(opts, deps)).status, 'pass');
assert.ok(prompt.startsWith('Check milestone m1.'));
assert.ok(prompt.includes(shape), 'the verifier sees the exact verdict shape');

console.log('milestone verdict prompt: ok');
