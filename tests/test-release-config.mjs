// Static check of the release workflow and package metadata.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const wf = readFileSync(".github/workflows/release.yml", "utf8");

assert.equal(pkg.repository.url, "git+https://github.com/njeybe/nativ.git");
assert.equal(pkg.publishConfig.provenance, true);
assert.match(wf, /tags:\s*\n\s*- "v\*"/);
assert.match(wf, /id-token: write/);
assert.match(wf, /contents: read/);
assert.match(wf, /npm publish --provenance --access public/);
// Trusted publishing: npm 11.5.1 or newer, and no stored npm token.
assert.match(wf, /npm install -g npm@1[1-9]/);
assert.ok(!/NODE_AUTH_TOKEN|NPM_TOKEN/.test(wf));

console.log("release config ok");
