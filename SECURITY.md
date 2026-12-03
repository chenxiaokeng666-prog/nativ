# Security

This page says what nativ protects, what it does not, and how to report a problem.

## The short version

- nativ has no server. It runs on your computer.
- nativ does not collect, send or store your API keys or other credentials anywhere except your own computer. The one exception is a provider key, which goes to that provider's official API in a request header.
- Databases you configure are a separate case. See [What is not protected](#what-is-not-protected).

## Where your keys live

nativ keeps API keys only for the API routes: `claude-api`, `openai-api` and `gemini-api`. The subscription routes use the sign-in of each CLI (Claude Code, Codex CLI, Gemini CLI and Antigravity). nativ never sees those sign-in tokens.

For an API route, nativ looks for the key in this order:

1. The environment variable `NATIV_ANTHROPIC_API_KEY`, `NATIV_OPENAI_API_KEY` or `NATIV_GEMINI_API_KEY`. This is the usual setup for CI and servers.
2. Its own entry in your system credential store: Windows Credential Manager, the macOS Keychain, or the Secret Service on Linux (through `secret-tool`).

Today you set the variable. No command or Studio screen saves a key to the credential store yet.

nativ never uses these names to call a provider:

- the generic names `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` and `GOOGLE_API_KEY`
- any key in a `.env` file

Those keys belong to your app. nativ reads their values only to mask them (see [Logs and notifications](#what-is-protected)).

## What is protected

- **A stolen or lost disk.** nativ writes no key to a file. A store entry is encrypted by your operating system's credential store. How strong that is depends on your system and your login password.
- **Other user accounts on the same computer.** Store entries belong to your user account.
- **Commits, copies and teammates.** A stored key is not in your project files, so it does not reach git, a copy of the folder or someone who clones the repository.
- **Command lines and process lists.** nativ writes a key to the credential store on standard input, never as a command-line argument.
- **Agents.** Every process nativ starts for an agent or a provider CLI runs without the provider key variables, including the generic names. Those tools then use their own sign-in. A command that reads the system credential store, or prints a nativ key variable, is denied with the reason "Reading the system credential store or nativ's API keys is reserved for nativ."
- **Logs and notifications.** Known key formats are masked, such as API key prefixes, JSON Web Tokens, private key blocks and passwords inside connection strings. Telemetry also masks the values of keys in your environment and in `.env` files. Notifications and agent run transcripts also mask the values of saved keys. The activity log keeps program names and paths, not full commands, and drops any value in a known secret format. A key with no recognisable format, such as one inside a file name, could still appear in a log.
- **Local network.** The Studio dashboard listens on 127.0.0.1 by default, so only your computer can reach it.

## What is not protected

- **Malware, or any program running as your user account.** Such a program can read what you can read: your environment, your files and your store entries. nativ cannot stop it.
- **A person at your unlocked session.**
- **Keys in the environment or in files.** A variable is visible to programs in your account. A `.env` file is plain text on disk.
- **The agent guard is not a sandbox.** It matches known commands and variable names. It works only in agent tools where nativ's Claude Code hook is installed (run `nativ setup` in the project), and only for Bash and PowerShell tool calls. A command it does not recognise is not stopped.
- **A chat session you start yourself.** It keeps the environment of your own terminal. If your shell exports a provider key, that session has the key, and the guard does not remove it.
- **Text sent to a provider.** Your prompts and project files go to the provider you use, under that provider's terms. nativ masks known keys and key formats in the text it sends to a model for triage and review, but anything else you or an agent send is governed by the provider.
- **Databases you configure.** nativ connects with the connection string in your `.env` files. A database on another machine receives that connection. Agents see structure only, never rows or passwords.
- **Webhooks and commands you configure.** A notification goes only to the webhook or command you set. It carries the fields nativ allows, with secrets masked. Check commands and the notify command get your environment without nativ's own keys.

## See and remove a key

- `nativ models` shows each provider's access. For a key, it says where the key was found, by variable name or as the system credential store. It never prints a value.
- `nativ models --disconnect claude-api` removes nativ's entry from the credential store. Use `openai-api` or `gemini-api` for the other providers. If the key comes from a `NATIV_*` variable, nativ refuses and says to unset that variable.
- To remove a key from a variable, unset `NATIV_ANTHROPIC_API_KEY`, `NATIV_OPENAI_API_KEY` or `NATIV_GEMINI_API_KEY` wherever you set it: your shell profile, your CI settings or your server configuration.
- You can also delete the entry in your operating system's credential manager. On Windows the entry is named `nativ:` followed by the provider id, for example `nativ:claude-api`. On macOS and Linux the service is `nativ` and the account is the provider id.

## Supply chain

- nativ depends on a short list of runtime packages, all listed in `package.json`.
- The npm release 2.10.0 has no provenance record. Releases after 2.10.0 are published from GitHub Actions with `npm publish --provenance`. After you install one of them, run `npm audit signatures` to check its signatures and provenance.

## Reporting a vulnerability

Report it privately. Do not open a public issue.

1. Open https://github.com/njeybe/nativ.
2. Open the **Security** tab.
3. Use private vulnerability reporting to report a vulnerability.

Do not paste a real key into a report. Name the key type, and the file or step where it appears.
