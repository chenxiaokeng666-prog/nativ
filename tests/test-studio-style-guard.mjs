import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkSurface } from './helpers/style-match.mjs';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../src/server/studio-ui.ts';

// Run with `npx tsx tests/test-studio-style-guard.mjs [surface]`.
// One surface file per page or shared area lives in tests/fixtures/studio-surfaces/<name>.mjs.
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'studio-surfaces');
const fail = (sentence) => {
  console.error(`✖ ${sentence}`);
  process.exit(1);
};

const page = renderStudioHtml();
const css = page.slice(page.indexOf('>', page.indexOf('<style')) + 1, page.indexOf('</style>'));

async function runSurface(name) {
  const file = path.join(dir, `${name}.mjs`);
  if (!fs.existsSync(file)) fail(`No surface file for "${name}": add tests/fixtures/studio-surfaces/${name}.mjs.`);
  const surface = await import(pathToFileURL(file).href);
  const problems = checkSurface({ css, ...surface });
  if (problems.length) fail(`Surface "${name}" has ${problems.length} style problem(s):\n  ${problems.join('\n  ')}`);
  console.log(`✔ surface "${name}": ${surface.states.length} states, every class has a rule where it renders`);
}

const wanted = process.argv[2];
console.log('--- Studio style guard ---');
if (wanted) await runSurface(wanted);
else for (const p of pages) await runSurface(p.id);
