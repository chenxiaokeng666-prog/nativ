# Claude Code plugin facts

Researched on 2026-12-06 from the official Claude Code documentation at code.claude.com. The pages carry no Claude Code version number. Where a page says a feature needs a minimum version, that version is given below.

## Summary

| # | Question | Answer |
|---|---|---|
| 1 | Can a plugin put its `bin/` folder on the Bash tool's PATH? | Yes |
| 2 | Does `${CLAUDE_PLUGIN_ROOT}` expand in a plugin's command files? | Yes |
| 3 | Can a plugin ship permission rules? | Unknown: no documented way |
| 4 | Can a SubagentStart hook add context? | Yes |
| 5 | Can the main session resume a finished subagent? | Yes |
| 6 | PreToolUse hook: exit code 2 versus a hook that fails to start | Exit 2 blocks the tool call. A hook that fails to start does not block, unless `onFailure: "block"` is set. |
| 7 | Can a marketplace entry point at a branch or tag? | Yes |
| 8 | Does the PreToolUse input identify a subagent caller? | Yes |

## 1. A plugin's `bin/` folder is on the Bash tool's PATH (high confidence)

Files in `bin/` at the plugin root are on the Bash tool's PATH while the plugin is enabled.

- Plugin folders come after the user's own PATH entries, so a plugin cannot replace system commands such as `git`.
- claude.ai and Cowork do not install a plugin that has a top-level `bin/` folder.
- PowerShell commands run outside the sandbox see the folder; sandboxed PowerShell commands do not.
- `${CLAUDE_PLUGIN_ROOT}` and the other plugin variables are not set for commands Claude runs through Bash. Hook processes do get them.

**Sources:**
- https://code.claude.com/docs/en/plugins/components.md (section "Executables")
- https://code.claude.com/docs/en/plugins-reference (standard layout table)

## 2. `${CLAUDE_PLUGIN_ROOT}` expands in command files (high confidence)

The page's table of where each variable resolves lists "Skill, command, and agent content", anywhere in the Markdown body. Claude Code replaces the variable with the path when it loads the file.

- The docs do not say whether it also expands in commands written directly into plugin.json.
- Only `${user_config.*}` values that are not marked sensitive are substituted in this content.

**Sources:**
- https://code.claude.com/docs/en/plugins-reference ("Where each variable resolves")
- https://code.claude.com/docs/en/plugins/components.md

## 3. Permission rules in a plugin: unknown (low to medium confidence)

No documented way was found for a plugin to ship allow, deny or ask rules.

- The plugin.json field list has no key for permissions or settings, and unknown keys are removed.
- The only related feature is `commands.<name>.allowedTools`: the tools a command defined in plugin.json may use without asking.
- A search summary mentioned a settings.json at the plugin root that supports only `agent` and `subagentStatusLine`. None of the pages read confirms this.

The safe assumption is that a plugin cannot ship permission rules. This is not a documented fact.

**Sources:**
- https://code.claude.com/docs/en/plugins-reference (field list, "Unrecognized fields")
- https://code.claude.com/docs/en/settings-reference (seen only through search results)

## 4. A SubagentStart hook can add context (high confidence)

A SubagentStart hook cannot stop a subagent from starting, but it can give it context. The output shape is:

```json
{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":"..."}}
```

- The hook's input carries `agent_id` and `agent_type`, and the hook's matcher filters on `agent_type`.
- The added context is placed at the start of the subagent's conversation, before its first prompt.
- For the built-in `web-fetch` subagent, SubagentStart hooks run only from managed settings.

**Source:** https://code.claude.com/docs/en/hooks (SubagentStart section)

## 5. The main session can resume a finished subagent (high confidence)

When a subagent finishes, Claude receives its agent id. It resumes the subagent with the `SendMessage` tool, using that id or the agent's name. The resumed subagent keeps its whole conversation: earlier tool calls, results and reasoning. A new `Agent` call starts a fresh subagent instead.

Limits:
- The built-in Explore and Plan agents may finish without an id.
- A subagent the user stopped by hand cannot be resumed.
- Names may not survive a restart of the session, so use the id.
- `SendMessage` refuses a name that now belongs to a different agent.

Subagent transcripts are saved under `~/.claude/projects/<project>/<sessionId>/subagents/`.

**Source:** https://code.claude.com/docs/en/sub-agents (only the first 100,000 of 114,000 characters were read)

## 6. PreToolUse hooks: what blocks a tool call (high confidence)

- **Exit code 2** blocks the tool call.
- **Not blocking by default:** any other non-zero exit code, a hook that fails to start (for example, a missing interpreter), invalid JSON output, or a hook that times out. In each case the tool call goes ahead.
- **`"onFailure": "block"`** on a hook makes these failures block too. It needs Claude Code 2.1.295 or later.
- **On Windows without Git Bash**, any exit code other than 0 or 2 counts as a failure.

The `onFailure` details come from a summary of the first part of a long page. Read the exact wording again before relying on it.

**Source:** https://code.claude.com/docs/en/hooks (exit codes and "block the action when a hook fails")

## 7. A marketplace entry can point at a branch, tag or commit (high confidence)

Plugin sources of kind `github`, `url` and `git-subdir` accept `ref` and `sha`:

- `ref` names a branch or tag, and defaults to the repository's default branch.
- `sha` is a full 40-character commit id. When both are given, Claude Code uses `sha`.

Example from the docs:

```json
{"source":"github","repo":"your-org/formatter","ref":"v2.0.0","sha":"<40-char sha>"}
```

The marketplace itself can be pinned the same way. In `extraKnownMarketplaces`, the `ref` of a `github` or `git` source can be a branch, a tag or a full commit id. A commit id needs Claude Code 2.1.324 or later.

Plugin version:
- Without a `version` field, the plugin's version is its commit id, cut to 12 characters.
- A `version` field, in plugin.json or in the marketplace entry, wins over the commit id. Users then stay on that version until it changes.

**Sources:**
- https://code.claude.com/docs/en/plugins/marketplace-reference.md ("Plugin sources", "Marketplace sources")
- https://code.claude.com/docs/en/plugins/loading.md

## 8. The PreToolUse input identifies a subagent caller (high confidence)

When a subagent calls a tool, the same PreToolUse and PostToolUse hooks fire as in the main session. Their input includes two fields that identify the subagent:

- `agent_id`: a unique id for the subagent.
- `agent_type`: the agent's name, such as "Explore".

`agent_type` is also present in the main session when it was started with `--agent`. So the absence of `agent_id` is the safer sign that the caller is the main session.

Plugin agents are named `<plugin>:<name>` in the docs. It was not confirmed whether `agent_type` carries that full name or only `<name>`.

**Source:** https://code.claude.com/docs/en/hooks (common input fields)

## Minimum versions mentioned in the docs

| Feature | Needs Claude Code |
|---|---|
| `onFailure` | 2.1.295 or later |
| A commit id as a marketplace `ref` | 2.1.324 or later |
| `engines` | 2.1.323 or later |
| `CLAUDE_CODE_PLUGIN_DIRS` | 2.1.280 or later |

## Not checked

- The public changelog and GitHub releases.
- Any route for a plugin to ship permission rules, beyond the pages listed in section 3.
- Whether `${CLAUDE_PLUGIN_ROOT}` expands in commands written directly into plugin.json.
- The exact `agent_type` value for plugin agents.
- The last parts of the hooks and sub-agents pages.
- Behaviour on Windows beyond the notes above.
