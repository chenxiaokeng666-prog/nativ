import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = pathToFileURL(path.join(repoRoot, 'dist', 'core', 'credential-read-guard.js')).href;
const { credentialReadReason } = await import(mod);

const REASON = "Reading the system credential store or nativ's API keys is reserved for nativ.";

const deny = [
  'cmdkey /list', 'CMDKEY   /LIST', 'cmdkey.exe /list:nativ:openai',
  'powershell -Command "[Windows.Security.Credentials.PasswordVault]::new().RetrieveAll()"',
  'Get-StoredCredential -Target nativ:openai', 'Import-Module CredentialManager',
  'Add-Type -MemberDefinition \'[DllImport("advapi32.dll")] static extern bool CredReadW()\'',
  'security find-generic-password -s nativ -a openai -w',
  'security  find-internet-password -s x', 'security dump-keychain -d',
  'secret-tool lookup service nativ', 'secret-tool   search --all service nativ',
  'echo $NATIV_OPENAI_API_KEY', 'printenv NATIV_ANTHROPIC_API_KEY', 'env', 'set',
  'Get-ChildItem env:', 'Write-Output $env:NATIV_GEMINI_API_KEY',
  'node -e "console.log(process.env.NATIV_OPENAI_API_KEY)"',
  'echo "$NATIV_OPENAI_API_KEY"', 'cat x && printenv',
];
const allow = [
  'npm test', 'git status', 'ls', 'echo hello', 'npm run build', 'cmdkey /add:foo',
  'security find-identity -v', 'secret-tool store --label x', 'echo $HOME',
  'node dist/index.js task next', 'dir C:\work', 'git log --oneline', 'cat README.md',
  'Get-ChildItem src', 'setx FOO bar', 'environment', 'npm run settings',
];

for (const c of deny) assert.equal(credentialReadReason(c), REASON, `should deny: ${c}`);
for (const c of allow) assert.equal(credentialReadReason(c), null, `should allow: ${c}`);
assert.equal(credentialReadReason(''), null);
console.log('credential-read-guard: ok');
