# Provider CLIs and APIs

A general reference for the agent CLIs nativ can drive (Claude Code, Codex CLI, Gemini CLI), the Antigravity CLI (nativ route `antigravity-cli`), and their APIs. Facts were gathered from official docs on 2026-11-30. Each fact carries a source key; `UNCONFIRMED` marks a fact the docs did not state or that was not verified.

## Source key

| Key | Source |
| :--- | :--- |
| G-HOOKS | https://geminicli.com/docs/hooks/reference/ |
| G-HOOKS-OV | https://geminicli.com/docs/hooks/ |
| G-HEAD | https://geminicli.com/docs/cli/headless/ |
| G-REF | https://geminicli.com/docs/cli/cli-reference/ |
| G-AUTH | https://geminicli.com/docs/get-started/authentication/ |
| G-SESS | https://geminicli.com/docs/cli/session-management/ |
| G-GEN | https://geminicli.com/docs/cli/generation-settings/ |
| G-SUB | https://geminicli.com/docs/core/subagents/ |
| G-TOOLS | https://geminicli.com/docs/reference/tools/ |
| C-HOOKS | https://developers.openai.com/codex/hooks (redirects to https://learn.chatgpt.com/docs/hooks) |
| C-EXEC | https://learn.chatgpt.com/docs/non-interactive-mode |
| C-REF | https://learn.chatgpt.com/docs/cli/reference |
| C-AUTH | https://learn.chatgpt.com/docs/auth |
| C-SUB | https://learn.chatgpt.com/docs/agent-configuration/subagents.md |
| C-CFG | https://learn.chatgpt.com/docs/config-file/config-reference |
| CC-HOOKS | https://code.claude.com/docs/en/hooks |
| CC-HEAD | https://code.claude.com/docs/en/headless |
| CC-CLI | https://code.claude.com/docs/en/cli-reference |
| CC-AUTH | https://code.claude.com/docs/en/authentication |
| CC-ERR | https://code.claude.com/docs/en/errors |
| CC-SESS | https://code.claude.com/docs/en/sessions |
| CC-MODEL | https://code.claude.com/docs/en/model-config |
| API-MODELS | https://platform.claude.com/docs/en/api/models-list |
| AG-HOOKS | https://antigravity.google/docs/hooks.md |
| AG-HEAD | https://antigravity.google/docs/cli/headless.md |
| AG-SUB | https://antigravity.google/docs/subagents?tab=cli |
| AG-LOCAL | Local check: `agy --help`, `agy models` and test runs on agy 1.3.1 (2026-11-30). Not a web source. |
| CC-LOCAL | Local check: `claude auth --help` (2026-11-30). Not a web source. |
| C-LOCAL | Local check: `codex login --help` and `codex --help` (2026-11-30). Not a web source. |
| AG-COMM | Community report, not official. UNCONFIRMED unless stated otherwise. |

**Notice:** Google's docs state that Gemini CLI was replaced by the Antigravity CLI on 2026-06-18 for unpaid-tier and Google One users (G-HEAD, G-REF, G-AUTH). Treat Gemini CLI as a shrinking target.

## Claude Code

### Install and sign-in check

- Check the install with `claude --version` (UNCONFIRMED flag, standard in the CLI reference: CC-CLI).
- `claude auth status` prints JSON; `--text` prints a human line. Exit code 0 means signed in, 1 means not (CC-CLI).
- JSON field `authMethod` is one of `none`, `claude.ai`, `oauth_token`, `api_key`, `api_key_helper`, `third_party` (CC-CLI).
- JSON field `loginExpiresAt` is present from v2.1.318 and is `null` otherwise (CC-CLI).
- `--text` shows `Sign-in ends: between <d1> and <d2> (<iso>)`. It is a range, and the line is absent for other credential types (CC-AUTH).
- Credential storage (names only): macOS Keychain or ~/.claude/.credentials.json. Env vars `ANTHROPIC_API_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` (CC-AUTH).

### Sign-in command

- Sign in from an interactive session: start `claude`, then run `/login` (CC-AUTH: <https://code.claude.com/docs/en/authentication>). The error texts above name `/login` as the fix (CC-ERR: <https://code.claude.com/docs/en/errors>).
- Confirmed from local `claude auth --help`: `claude auth login [--claudeai|--console|--sso]` (CC-LOCAL).
- Opens a browser: UNCONFIRMED (the docs read do not say what `/login` opens).
- Prints a URL or code for headless or SSH use: UNCONFIRMED.
- Works without a TTY: UNCONFIRMED. `/login` runs inside the interactive session.
- Output while waiting and exit code: UNCONFIRMED.
- Non-browser route (names only): `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (CC-AUTH).
- Sign-out: `claude auth logout` confirmed locally (CC-LOCAL). `claude auth status` is confirmed too.
- Verify afterwards with `claude auth status` (CC-CLI: <https://code.claude.com/docs/en/cli-reference>).

### Models and effort

- Set the model with `--model <alias|name>`, for example `sonnet`, `opus`, `haiku` (CC-CLI, CC-MODEL).
- Set effort with `--effort low|medium|high|xhigh|max`, or env `CLAUDE_CODE_EFFORT_LEVEL` (CC-MODEL).
- `MAX_THINKING_TOKENS` applies only to older models; newer models use adaptive thinking (CC-MODEL).
- No CLI command lists models. The `/model` picker is interactive. Admins can restrict with `availableModels` (CC-MODEL).

### Headless run

- Run: `claude -p "<prompt>"`. Piped stdin is accepted, with a 10 MB cap (CC-HEAD).
- Stream: `--output-format stream-json --verbose`, optionally `--include-partial-messages`. Events:
  - `system` with subtype `init` first (fields: `model`, `tools`, `session_id`).
  - `assistant` and `user` messages.
  - `system` with subtype `api_retry` (field `error`, for example `authentication_failed`).
  - `result` last.
  - Subagent messages carry `parent_tool_use_id` (CC-HEAD).
- `--forward-subagent-text` forwards subagent text (CC-HEAD).
- `--input-format stream-json` keeps stdin open for more user messages (CC-CLI).
- Resume: `claude -p --resume <session-id|name|transcript.jsonl path> "<prompt>"`, or `--continue`. Use `--session-id <uuid>` to pre-assign an id, `--fork-session` to branch, and `--no-session-persistence` to skip saving (CC-HEAD, CC-SESS, CC-CLI).
- Exit codes: 0 on success, non-zero on failure. SIGTERM gives 143. An auth failure is printed as the result on stdout (CC-HEAD).

### Auth and usage-limit error texts

- `Not logged in · Please run /login`
- `Login expired · Please run /login`
- `Login reached its time limit · Please run /login`
- `Failed to authenticate: OAuth session expired and could not be refreshed`
- `API Error: 401 Invalid authentication credentials`
- `Invalid API key`
- `OAuth token has expired`

Sources: CC-ERR, CC-AUTH, CC-HEAD. Usage-limit texts: UNCONFIRMED in this pass.

### Hooks

- Config file: JSON in ~/.claude/settings.json, `.claude/settings.json`, `.claude/settings.local.json`, managed policy, plugin hooks/hooks.json, and skill or subagent frontmatter (CC-HOOKS).
- Shape: event, then matcher group, then handlers. Handler types: `command`, `http`, `mcp_tool`, `prompt`, `agent` (CC-HOOKS).
- Events: SessionStart, SessionEnd, Setup, UserPromptSubmit, Stop, StopFailure, PreToolUse, PermissionRequest, PermissionDenied, PostToolUse, PostToolUseFailure, PostToolBatch, SubagentStart, SubagentStop, TaskCreated, TaskCompleted, PreCompact, PostCompact, Notification, FileChanged, WorktreeCreate, WorktreeRemove, and others (CC-HOOKS).
- Common stdin fields: `session_id`, `prompt_id`, `transcript_path`, `cwd`, `permission_mode`, `effort.level`, `hook_event_name`. Inside a subagent, also `agent_id` and `agent_type` (CC-HOOKS).
- Tool fields: `tool_name`, `tool_input`, `tool_use_id`. PostToolUse adds `tool_response` (CC-HOOKS).
- Tool names for matchers: `Bash`, `PowerShell`, `Edit`, `Write`, `NotebookEdit`, `Monitor`, and MCP `mcp__<server>__<tool>`. Exact names can be joined with `|`; other strings are treated as JS regex (CC-HOOKS).
- Block: PreToolUse returns `hookSpecificOutput.permissionDecision` (for example `deny`) with `permissionDecisionReason`. Exit code 2 also blocks. Post and Stop events use top-level `decision: "block"` with `reason` (CC-HOOKS).
- Context injection: SessionStart, SubagentStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop, SubagentStop, and PostModelSwitch can add `additionalContext` (CC-HOOKS).
- Universal output: `continue`, `stopReason`, `systemMessage` (CC-HOOKS).
- Enable and trust: `-p` runs project hooks even in untrusted folders unless `--bare` is used. `--bare` skips all hooks, including those from `--settings`. The `disableAllHooks` setting turns hooks off (CC-HEAD, CC-HOOKS).
- Hooks run in parallel. Context over 10,000 characters is saved to a file (CC-HOOKS).

### Subagents

- Frontmatter `model` and `effort` set a subagent's model. Without `model`, the subagent inherits the main model (CC-MODEL).

### Transcripts

- Location: `~/.claude/projects/<project>/<session-id>.jsonl`. `<project>` is the working directory with non-alphanumeric characters replaced by `-`. Override the root with `CLAUDE_CONFIG_DIR` (CC-SESS).
- Retention: 30 days by default, set by `cleanupPeriodDays` (CC-SESS).
- Format: JSONL. The docs say the entry format is internal and changes between versions (CC-HOOKS). `transcript_path` may lag memory (CC-HOOKS).

## Codex CLI

### Install and sign-in check

- `codex login status` prints the active auth mode. Exit 0 means credentials are present. The exit code for logged out is not documented (C-REF, C-AUTH).
- Tokens are refreshed automatically. No expiry time is documented (C-AUTH).
- Credential storage (names only): ~/.codex/auth.json or the OS keyring. `CODEX_API_KEY` is used by `exec` (C-AUTH, C-EXEC).
- Expired-auth error text: not documented (C-AUTH, UNCONFIRMED).

### Sign-in command

- Command: `codex login` (C-AUTH: <https://learn.chatgpt.com/docs/auth>). Confirmed locally: `--with-api-key` reads the key from stdin, `codex logout` signs out, and `codex login status` checks (C-LOCAL).
- Check afterwards with `codex login status` (C-REF: <https://learn.chatgpt.com/docs/cli/reference>).
- Opens a browser: UNCONFIRMED.
- Prints a URL or code for headless or SSH use: UNCONFIRMED.
- Works without a TTY: UNCONFIRMED.
- Output while waiting and exit code: UNCONFIRMED.
- Non-browser route (name only): `CODEX_API_KEY`, read by `exec` (C-AUTH, C-EXEC).
- Sign-out: UNCONFIRMED (`codex logout` is not stated in the docs read).

### Models and reasoning effort

- Set the model with `-m` or `--model` (C-REF).
- Inline config override: `-c key=value`, for example `-c model_reasoning_effort=high`. Advertised effort values include low, medium, high, xhigh, max, and ultra. No dedicated effort flag is documented (C-REF, C-CFG).
- Model catalog: `codex debug models` prints the raw catalog the CLI sees. `--bundled` prints only the bundled catalog (C-REF).
- Config keys: `model_catalog_json`, and `model_providers.<id>.model_catalog_url` (C-CFG).

### Headless run

- Run: `codex exec "<task>"`. Use `-` or no argument to read the prompt from stdin. Piped content is added as context (C-EXEC).
- Progress goes to stderr. The final message goes to stdout. `-o <file>` writes the last message to a file. `--output-schema` constrains the output (C-EXEC).
- Stream: `--json` prints JSONL events:
  - `thread.started` (field `thread_id`), `turn.started`, `turn.completed` (field `usage`), `turn.failed`.
  - `item.started` and `item.completed`, for items such as agent message, reasoning, command execution, file change, MCP call, web search, and plan.
  - `error` (C-EXEC).
- Resume: `codex exec resume <SESSION_ID>` or `codex exec resume --last "<follow-up prompt>"`. Fork with `codex exec fork <id> [prompt]`. `--ephemeral` skips saving (C-EXEC, C-REF).
- A running session cannot take new input. The documented path is to resume after exit (C-EXEC). Live injection: UNCONFIRMED.
- Exit codes: 0 on success. Other codes: UNCONFIRMED.

### Hooks

- Config file: hooks.json at system level (`/etc/codex/hooks.json`, or `%ProgramData%\OpenAI\Codex\hooks.json` on Windows), user level (~/.codex/hooks.json), or project level (.codex/hooks.json, trusted projects only). Inline `[hooks]` tables in config.toml also work. Managed requirements.toml can set hooks too (C-HOOKS, C-CFG).
- Handler types: `command` (with `commandWindows`, `timeout` in seconds with a 600 default, `async`, `additionalContextLimit`), and `mcp_tool`. `prompt` and `agent` are parsed but skipped (C-HOOKS, C-CFG).
- Events: SessionStart, SessionEnd, UserPromptSubmit, PreToolUse, PermissionRequest, PostToolUse, PreModelRequest, PostModelRequest, PreCompact, PostCompact, SubagentStart, SubagentStop, Stop, Interrupt (C-HOOKS).
- Common stdin fields: `session_id`, `transcript_path` (string or null), `cwd`, `hook_event_name`, `model`. `turn_id` on turn-scoped events. `permission_mode` on most (C-HOOKS).
- Tool fields: `tool_name`, `tool_use_id`, `tool_input`. PostToolUse adds `tool_response` (C-HOOKS).
- Agent fields: SubagentStart and SubagentStop carry `agent_id` and `agent_type`. SubagentStop also carries `agent_transcript_path`. The PreToolUse payload does not list agent fields (UNCONFIRMED whether they are present).
- Tool names for matchers: `Bash` (also unified `exec_command`), `apply_patch` (also matchable as `Edit` or `Write`; `tool_name` stays `apply_patch`), MCP `mcp__<server>__<tool>`, `update_plan`, `spawn_agent` (matches `Agent`). `write_stdin` does not rerun PreToolUse. Hosted tools such as WebSearch are not covered (C-HOOKS). Names changed across versions, so check the generated schema.
- Authoritative schema: codex-rs/hooks/schema/generated in the openai/codex repository (C-HOOKS). Exact `apply_patch` input field names: UNCONFIRMED, check that schema.
- Block: PreToolUse returns `hookSpecificOutput.permissionDecision: "deny"`, or the legacy `decision: "block"`. Exit code 2 blocks and sends stderr as the reason. PostToolUse block only replaces the result with feedback; side effects remain (C-HOOKS).
- Context injection: SessionStart, SubagentStart, PreToolUse, PostToolUse, and UserPromptSubmit can add `additionalContext`. Stop cannot. A Stop with `decision: "block"` and `reason` becomes a new user-style prompt (C-HOOKS).
- Output over about 2,500 tokens is saved to a file with a preview. Raise the limit with `additionalContextLimit` (C-HOOKS).
- Enable and trust: hooks are on by default. `[features] hooks = false` disables them (`codex_hooks` is a deprecated alias). Non-managed hooks must be reviewed and trusted with `/hooks`. Trust is bound to the hook hash. `--dangerously-bypass-hook-trust` skips trust for one run (C-HOOKS, C-CFG). Managed hooks are trusted automatically (C-CFG, UNCONFIRMED in this pass).
- Matching hooks run concurrently (C-HOOKS).

### Subagents

- Definitions are TOML files in ~/.codex/agents/ or .codex/agents/. Fields: `name`, `description`, `developer_instructions`, and optional `model` and `model_reasoning_effort` (C-SUB).
- `agents.enabled` defaults to true (C-SUB).
- Model precedence: agent file, then explicit spawn value, then `[agents].default_subagent_model` and `default_subagent_reasoning_effort`, then the parent (C-SUB).
- Sandbox, approval, provider, and MCP settings are inherited and cannot be overridden (C-SUB).

### Transcripts

- `transcript_path` is passed to hooks, as a string or null (C-HOOKS).
- `history.persistence` writes `history.jsonl` (C-CFG). Format: JSONL.
- Rollout files under ~/.codex/sessions/ are commonly reported, but the layout is UNCONFIRMED from the docs read.
- Subagent transcript: `agent_transcript_path` on SubagentStop (C-HOOKS).

## Gemini CLI

### Install and sign-in check

- Sign-in status command: none documented (G-AUTH, UNCONFIRMED).
- Expiry time: not documented (UNCONFIRMED).
- Credentials are cached locally, path unspecified (G-AUTH).
- Env vars: `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`. A .gemini/.env file is also read (G-AUTH).
- Probe sign-in by running a trivial headless call and reading the exit code (see below).
- Expired-auth error text: not documented (G-AUTH).

### Sign-in command

- Command: UNCONFIRMED. G-AUTH (<https://geminicli.com/docs/get-started/authentication/>) is the page for sign-in, and the docs read do not name a command or the first-run prompts.
- Opens a browser: UNCONFIRMED.
- Prints a URL or code for headless or SSH use: UNCONFIRMED.
- Works without a TTY: UNCONFIRMED.
- Output while waiting and exit code: UNCONFIRMED.
- Non-browser route (names only): `GEMINI_API_KEY` or `GOOGLE_API_KEY` (G-AUTH).
- Sign-out: UNCONFIRMED.
- Gemini CLI is being replaced by Antigravity CLI for some users (see the notice at the top).

### Models and thinking

- Set the model with `-m` or `--model`. Default is `auto`. Aliases: `auto`, `pro`, `flash`, `flash-lite` (G-REF).
- Thinking is set in settings: `modelConfigs` maps to `generateContentConfig.thinkingConfig.{thinkingBudget, includeThoughts}`. No CLI flag is documented. `thinkingLevel` is not confirmed (G-GEN, UNCONFIRMED).
- No CLI command lists models (G-REF).

### Headless run

- Run: `gemini -p "<prompt>"`. Piped stdin is appended to the prompt (G-REF).
- Output: `-o json` prints one object `{response, stats, error}`. `-o stream-json` prints JSONL events: `init`, `message`, `tool_use`, `tool_result`, `error`, `result`. Field schemas for the events are not on the docs page (G-HEAD).
- Exit codes: 0 success, 1 error or API failure, 42 input error, 53 turn limit (G-HEAD).
- Resume: `--resume latest`, `--resume <index>`, or `--resume <uuid>`. `--list-sessions` lists them (G-REF, G-SESS). Combining resume with `-p` for a follow-up: UNCONFIRMED.
- Extra message to a running session: not documented (UNCONFIRMED). Use a hook's `additionalContext` instead.

### Hooks

- Config file: settings.json with a `hooks` object. Precedence: project .gemini/settings.json, then user ~/.gemini/settings.json, then system `/etc/gemini-cli/settings.json`, then extensions (G-HOOKS-OV).
- Entry shape: `{matcher, sequential, hooks: [{type: "command", command, name, timeout, description}]}`. `timeout` is in milliseconds, default 60000 (G-HOOKS).
- Events: BeforeTool, AfterTool, BeforeAgent, AfterAgent, BeforeModel, BeforeToolSelection, AfterModel, SessionStart, SessionEnd, Notification, PreCompress (G-HOOKS).
- Common stdin fields: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `timestamp` (G-HOOKS).
- Env vars: `GEMINI_SESSION_ID`, `GEMINI_PROJECT_DIR`, `GEMINI_CWD`. `CLAUDE_PROJECT_DIR` is an alias (G-HOOKS-OV).
- Tool fields: BeforeTool has `tool_name`, `tool_input`, `mcp_context`, `original_request_name`. AfterTool adds `tool_response` with `llmContent`, `returnDisplay`, `error` (G-HOOKS).
- Tool names for matchers: `run_shell_command`, `write_file`, `replace`, `read_file`, `read_many_files`, `glob`, `grep_search`, `list_directory`, `web_fetch`, `google_web_search`. MCP tools are `mcp_<server>_<tool>`. Matchers are regex (G-TOOLS, G-HOOKS).
- Block: BeforeTool returns `decision: "deny"` (alias `block`) with `reason`, or exits 2 with the reason on stderr. Other exit codes are warnings (G-HOOKS).
- AfterTool can hide the result (G-HOOKS).
- Context injection: AfterTool (appended to the tool result), BeforeAgent (appended to the prompt for that turn only), and SessionStart (first history turn), via `hookSpecificOutput.additionalContext` (G-HOOKS). BeforeTool is not listed as a context path.
- Output when exit 0: JSON with `decision`, `reason`, `continue`, `stopReason`, `systemMessage`, `suppressOutput`, and `hookSpecificOutput`. `hookSpecificOutput` can carry `tool_input`, `additionalContext`, `tailToolCallRequest` (G-HOOKS).
- Enable and trust: no enable flag is documented (UNCONFIRMED). The `/hooks enable-all`, `/hooks disable-all`, and `/hooks enable <name>` commands toggle hooks. Project hooks are fingerprinted. A changed name or command counts as a new untrusted hook and is warned before it runs (G-HOOKS-OV).
- Hooks needing enablement in headless runs: UNCONFIRMED.

### Subagents

- Definitions are Markdown with YAML frontmatter in `.gemini/agents/*.md` or `~/.gemini/agents/*.md`. Enabled by default. Set `experimental.enableAgents: false` to disable (G-SUB).
- Frontmatter `model` defaults to `inherit`, which uses the main session model. Override per agent with `agents.overrides.<name>.modelConfig.model` in settings (G-SUB).
- Subagent identity in hook payloads: not documented (UNCONFIRMED). The policy engine has a `subagent` property (G-SUB).

### Transcripts

- Location: `~/.gemini/tmp/<project_hash>/chats/` (G-SESS). `transcript_path` is also passed to hooks (G-HOOKS).
- File format: not stated (UNCONFIRMED). Contents include prompts, responses, tool I/O, token usage, and reasoning summaries.

## Antigravity CLI

The Antigravity CLI (`agy`) is its own provider family, `antigravity`. One sign-in serves the Gemini,
Claude and GPT-OSS model families (AG-LOCAL). Google's docs say it replaced Gemini CLI on 2026-06-18
for unpaid-tier and Google One users (G-HEAD, G-REF, G-AUTH). nativ has an `antigravity-cli` adapter.

### Install and version

- The local version was 1.3.1 (AG-LOCAL). The version flag is UNCONFIRMED.
- Subcommands from `agy --help`: agent(s), changelog, install, mcp, mic-serve, models, plugin(s),
  remote-control, update (AG-LOCAL).

### Sign-in command

- Confirmed: agy 1.3.1 has no login subcommand; sign-in happens on first run (AG-LOCAL).
- Browser OAuth is the sign-in type named in the Antigravity access section below. Opens a browser: UNCONFIRMED in the primary docs.
- Prints a URL or code for headless or SSH use: UNCONFIRMED.
- Works without a TTY: UNCONFIRMED.
- Output while waiting and exit code: UNCONFIRMED.
- Sign-out: UNCONFIRMED. The candidate is `/logout` inside the CLI.
- Non-browser routes are in the Antigravity access section below (UNCONFIRMED in the primary docs).

### Models and effort

- Set the model with `--model <id>` (AG-LOCAL).
- Set effort with `--effort low|medium|high|xhigh|max` (AG-LOCAL). Effort is part of the model id, as a
  suffix on a variant. How `--effort` and the suffix interact is UNCONFIRMED.
- `agy models` prints one model per line as `<id><TAB><label>`, after a "Fetching available models..."
  line (AG-LOCAL). Split on the tab and skip the header line. Whether the list depends on the signed-in
  account is UNCONFIRMED.
- Model families seen: Gemini, Claude and GPT-OSS (AG-LOCAL). Do not hardcode model ids.

### Headless run

- Print mode: `-p` / `--print` (AG-LOCAL). Confirmed on agy 1.3.1: `-p` takes the next argument as the
  prompt and does not read stdin, so `agy -p --output-format json` sends the flag as the prompt (AG-LOCAL).
- Confirmed working form for any prompt length: `agy --output-format stream-json --input-format
  stream-json`, one stdin line `{"event":"user","message":{"content":"<prompt>"}}`, then close stdin
  (AG-LOCAL). The nativ adapter uses this form and reads the nested `result` of the last `result` event.
- Output: `--output-format text|json|stream-json` (AG-LOCAL). `stream-json` is NDJSON, one object per
  line, with an `event` field (AG-HEAD):
  - `init` (fields `cwd`, `tools`, `permission_mode`, `model`, `agent`).
  - `step_update` (fields `conversation_id`, `step_index`, `state`, `step_type`, `text_delta`,
    `tool_name`, `usage`, `tool_info`, `subagent_info`).
  - `result` last (fields `status`, `error`, `response`, `structured_output`, `num_turns`, `usage`,
    `duration_seconds`). `status` is one of SUCCESS, ERROR, CANCELED, INTERRUPTED, INVALID, WAITING,
    RUNNING.
- Input: `--input-format stream-json`, which needs stream-json output (AG-LOCAL). Send one line per
  turn: `{"event":"user","message":{"content":"..."}}`. Closing stdin ends the run with exit 0 (AG-HEAD).
  Sending a message while a turn runs is UNCONFIRMED.
- Resume: `--conversation <id>`, with the id from `conversation_id`. Pass it explicitly, because `-p` can
  silently continue the prior conversation (AG-HEAD). `--continue` exists (AG-LOCAL); which conversation
  it picks is UNCONFIRMED.
- Known bug: `-p` dropped stdout with non-TTY stdin, fixed in 1.1.1 (AG-COMM).
- Exit codes other than 0 are UNCONFIRMED.
- Other flags in `--help`: `--agent`, `--mode accept-edits|plan`, `--dangerously-skip-permissions`,
  `--sandbox`, `--json-schema`, `--print-timeout`, `--add-dir`, `--project`, `--new-project`
  (AG-LOCAL).

### Hooks

- Files: `<project>/.agents/hooks.json` (workspace), ~/.gemini/config/hooks.json (global), and
  `<ws>/.agents/plugins/<name>/hooks.json` (plugins) (AG-HOOKS). The `hooks` key in
  ~/.gemini/antigravity-cli/settings.json is not loaded (AG-HOOKS). `/hooks` lists the loaded hooks.
- Shape: a hook name maps to `{ enabled?, <Event>: ... }`. PreToolUse and PostToolUse take a list of
  `{matcher, hooks: [{type: "command", command, timeout}]}`. SessionStart, PreInvocation,
  PostInvocation and Stop take a list of `{type: "command", command, timeout}`. Timeout is in seconds,
  default 30 (AG-HOOKS).
- Matcher: a regex on the tool name (AG-HOOKS). Absolute command paths are advised by community
  reports, UNCONFIRMED officially (AG-COMM).
- Events: SessionStart, PreToolUse, PostToolUse, PreInvocation (before each model call), PostInvocation,
  Stop (AG-HOOKS).
- Common stdin fields, camelCase: `conversationId`, `workspacePaths`, `transcriptPath`,
  `artifactDirectoryPath`, `modelName`, `lastUserInput` (AG-HOOKS).
- Event fields:
  - PreToolUse and PostToolUse add `toolCall` (`name`, `args`) and `stepIdx`. PostToolUse adds `error`.
  - PreInvocation and PostInvocation add `invocationNum` and `initialNumSteps`.
  - Stop adds `executionNum`, `terminationReason`, `error` and `fullyIdle`.
  - No agent-identity field. Whether sub-agent calls fire hooks is UNCONFIRMED (AG-HOOKS).
- Answers, written to stdout as JSON:
  - PreToolUse: `decision` is one of `allow`, `auto_approve`, `deny`, `ask`, `force_ask`,
    `deny_unless_prior_grant`. Optional `reason`, `overwrite`, `permissionOverrides`. `deny` is a hard
    block (AG-HOOKS).
  - PostToolUse: `{}`. It cannot block (AG-HOOKS).
  - SessionStart: `{injectSteps?}`.
  - PreInvocation and PostInvocation: `{injectSteps?, terminationBehavior?}`, where
    `terminationBehavior` can be `"terminate"`.
  - Stop: `{decision: "continue", reason?}` re-enters the loop, with `reason` as a system message.
  - `injectSteps` items: `{systemMessage: {systemMessage}}`, `{userMessage}` or `{errorMessage}`.
    Injected steps stay in history (AG-HOOKS).
- Tool names for matchers, partial list: `view_file`, `write_to_file`, `replace_file_content`,
  `multi_replace_file_content`, `list_dir`, `find_by_name`, `grep_search`, `search_web`,
  `read_url_content`, `run_command` (fields `CommandLine`, `Cwd`), `manage_task`, `schedule`,
  `invoke_subagent`, `define_subagent`, `send_message`, `manage_subagents`, `ask_question` (AG-HOOKS).
  The path argument names for file tools are UNCONFIRMED. Check the docs tool table.

### Sub-agents

- Definitions are Markdown with YAML frontmatter in `.agents/agents/<name>.md`, or in the global or
  plugin locations (AG-SUB). Frontmatter keys: `name`, `description`, `tools`, `mainAgent`, `subagent`,
  `model`, `commandExecutionPolicy`, `mcpServers`, `skills`, `plugins` (AG-SUB).
- `model` takes `inherit` (the default), `flash` or `pro`. These are tiers, not model ids (AG-SUB).
  nativ uses `inherit`.

### Transcripts

- The hook payload gives `transcriptPath` (AG-HOOKS). Community reports place files under
  ~/.gemini/antigravity-cli/: `brain/<conversation id>/.system_generated/logs/transcript.jsonl`, a
  full variant, a conversations database and cache/last_conversations.json (AG-COMM). The line schema
  is undocumented. Do not hardcode these paths.

### Project config

- User settings file ~/.gemini/antigravity-cli/settings.json holds `model`, `modelProvider`,
  `permissions`, `trustedWorkspaces` and `queuedMessages` (research pass, UNCONFIRMED in the primary docs).
- MCP config: `<ws>/.agents/mcp_config.json` (research pass, UNCONFIRMED in the primary docs).
- Instructions file: AGENTS.md, with GEMINI.md as the legacy name (UNCONFIRMED in the primary docs).

### Planned uses in nativ

These are planned uses. None is shipped.

- Scope check: a `PreToolUse` hook in `<project>/.agents/hooks.json` with matcher
  `write_to_file|replace_file_content|multi_replace_file_content|run_command`. Return
  `{"decision":"deny","reason":...}`. Shell writes through `run_command` need a pattern check or a
  post-run git diff.
- Activity log: `PostToolUse` with a matcher that covers all tools. The research used `*`, but the regex
  form is UNCONFIRMED. Headless runs can also parse `step_update`.
- Session briefing: `SessionStart` returns `injectSteps` with a `systemMessage`.
- Inbox: `PreInvocation` returns `injectSteps` only when there are new messages. `Stop` with `continue`
  handles late messages. Headless: the next stream-json `user` line between turns.
- Install: merge a uniquely named hook key into .agents/hooks.json, using an absolute command path.
- Sub-agents: `model: inherit`. Map `conversationId` to the nativ task at session start, because the
  payloads carry no agent identity.
- Models: parse `agy models`. The nativ effort setting maps to the id suffix where a variant exists.

## Claude API

- Model list: `GET https://api.anthropic.com/v1/models` with the `anthropic-version` header and an API key (API-MODELS). The exact key header is UNCONFIRMED in this pass.
- Needs an API key. Subscription OAuth sign-in is not expected to work (inference, UNCONFIRMED).
- Each model returns `id`, `display_name`, `lifecycle`, `line`, `max_input_tokens`, `capabilities.effort.{low, medium, high, xhigh, max}`, and `capabilities.thinking` (API-MODELS).
- Auth errors: `API Error: 401 Invalid authentication credentials` and `Invalid API key` (CC-ERR).

## OpenAI API

- Model list: `GET /v1/models` (UNCONFIRMED; the redirect was not followed in this pass).
- Codex-specific model catalog: see the Codex CLI section (`codex debug models`).
- Codex `exec` reads `CODEX_API_KEY` (C-AUTH).

## Gemini API

- Model list: `models.list`, documented at https://aistudio.google.com/api-reference/models (UNCONFIRMED; the page was not read in this pass).
- Keys: `GEMINI_API_KEY` or `GOOGLE_API_KEY`, read by the CLI (G-AUTH).

## How to get access

### Claude access

- Sign in with `claude` then `/login`, or set `ANTHROPIC_API_KEY` for API-key use (CC-AUTH).
- Check with `claude auth status`.

### OpenAI access

- Sign in with `codex login`, or set `CODEX_API_KEY` for `exec` (C-AUTH).
- Check with `codex login status`.

### Gemini access

- nativ supports Gemini CLI for paid users, and the Gemini API key route for everyone. Owner decision.
- Gemini CLI sign-in: follow G-AUTH. Set `GEMINI_API_KEY` for the API key route.
- Antigravity CLI replaced Gemini CLI for free-tier and Google One users on 2026-06-18 (G-HEAD, G-REF, G-AUTH). nativ has it as its own route, `antigravity-cli`, see Antigravity access below.

## Antigravity access

- Browser OAuth sign-in. The token is kept in the OS keyring (UNCONFIRMED in the primary docs).
- Gemini API key: set `"modelProvider":"gemini"` in ~/.gemini/antigravity-cli/settings.json and set
  the `GEMINI_API_KEY` environment variable (UNCONFIRMED in the primary docs). Keep the key out of the
  repository.
- Application default credentials (ADC): set AGY_ADC_AUTH=true (UNCONFIRMED in the primary docs).
- Check: there is no documented status command, exit code or expiry field. An unauthenticated headless
  run fails with an "authentication required" error (UNCONFIRMED in the primary docs).
- Probe ideas, to verify before use: `agy models` may list models only when signed in, or a short
  `-p` run with `--output-format json` (UNCONFIRMED).
- Antigravity is a separate provider from the Gemini CLI and Gemini API routes above. One sign-in
  serves the Gemini, Claude and GPT-OSS model families (AG-LOCAL).

## Implications for nativ

### Inbox events (extra context to a running agent)

- Claude Code: `PostToolUse` or `PreToolUse` returns `hookSpecificOutput.additionalContext`. `UserPromptSubmit` covers the next turn. `Stop` with `decision: "block"` and `reason` keeps the agent going (CC-HOOKS).
- Codex: `PostToolUse` or `PreToolUse` returns `hookSpecificOutput.additionalContext`. Cap it with `additionalContextLimit` (default about 2,500 tokens). At a turn boundary use `UserPromptSubmit`, or `Stop` with `decision: "block"` and `reason` (C-HOOKS).
- Gemini CLI: `AfterTool` returns `hookSpecificOutput.additionalContext`, appended to the tool result. `BeforeAgent` appends to the prompt for that turn only (G-HOOKS).

### Scope check (block out-of-scope writes)

- Claude Code: `PreToolUse` with matcher `Edit|Write|NotebookEdit|Bash`. Read `tool_input.file_path`. Deny with `permissionDecision` or exit 2. Use `agent_id` and `agent_type` to identify workers (CC-HOOKS).
- Codex CLI: `PreToolUse` with matcher `apply_patch|Bash`. `apply_patch` is matchable as `Edit` or `Write`. Paths are inside the patch text, so parse the patch. Exact field names: UNCONFIRMED, check the generated schema. Project hooks need `/hooks` trust or `--dangerously-bypass-hook-trust`. The PreToolUse payload does not document agent identity, so map by `session_id` (UNCONFIRMED) (C-HOOKS).
- Gemini CLI: `BeforeTool` with matcher `write_file|replace|run_shell_command`. Deny with `decision: "deny"` or exit 2. Subagent identity is not in the payload (G-HOOKS, G-SUB).

### Activity events

- Claude Code: `PostToolUse`, `PostToolUseFailure`, `SubagentStart`, `SubagentStop`, `Stop` (CC-HOOKS).
- Codex CLI: `PostToolUse`, `SubagentStart`, `SubagentStop`, `Stop`, `UserPromptSubmit`. Use `async: true` for non-blocking logging (C-HOOKS).
- Gemini CLI: `AfterTool`, `AfterAgent`, `SessionEnd` (G-HOOKS).

### Gotchas

- Never pass `--bare` to Claude Code when hooks matter. It silently disables all hooks (CC-HEAD).
- Codex hooks need user trust. Headless runs need `--dangerously-bypass-hook-trust` or a pre-trusted hash. Managed requirements.toml hooks are trusted automatically (C-HOOKS, C-CFG).
- Codex `apply_patch` paths must be parsed from the patch text. Do not assume a `file_path` field (C-HOOKS).
- Do not hardcode transcript paths. Use `transcript_path` from the hook payload. Claude's JSONL entry format is unstable. Gemini and Codex rollout formats are UNCONFIRMED (CC-HOOKS, G-HOOKS, C-HOOKS).
- Prefer each CLI's streaming JSON (`--output-format stream-json`, `--json`) for activity views (CC-HEAD, C-EXEC).
- Gemini CLI may be replaced by Antigravity CLI for some users. Keep the provider adapter separate so it can be added later (G-HEAD).

### Auth and model discovery

- Claude Code: `claude auth status` (JSON, exit code, `loginExpiresAt`). It is the only CLI with a documented expiry (CC-CLI, CC-AUTH).
- Codex CLI: `codex login status` exit code. Logged-out code not documented (C-REF).
- Gemini CLI: no status command. Probe with a trivial headless call. Exit codes 1 and 42 are documented (G-HEAD).
- Model discovery: Claude via `GET /v1/models` (API key). Codex via `codex debug models`. Gemini: API `models.list` is UNCONFIRMED (API-MODELS, C-REF, G-REF).
