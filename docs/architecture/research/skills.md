# Skill file facts

Checked 2026-12-06 against Anthropic's Claude Code documentation, the open Agent Skills specification, and the Codex and Gemini CLI documentation. CLI version numbers were not recorded.

## 1. Is there a frontmatter key for file globs or paths?

Yes in Claude Code, but not in the open specification.

- **Claude Code:** the `paths` key holds glob patterns for the files that activate the skill. It accepts a comma-separated string or a YAML list. There is no `globs` key.
- **Open Agent Skills specification:** there is no path or glob key.

**Open specification keys:**
- Required: `name` and `description`.
- Optional: `license`, `compatibility`, `metadata`, and `allowed-tools` (experimental).

**Specification limits:**
- `name`: at most 64 characters, using lowercase letters, digits and hyphens. It must match the name of the folder that holds the skill.
- `description`: at most 1,024 characters.
- `compatibility`: at most 500 characters.
- `metadata`: a map of string keys to string values.
- `allowed-tools`: a space-separated string.

**Claude Code keys:** all are optional, but `description` is recommended.
- `name`: defaults to the folder name.
- `description`
- `when_to_use`: appended to `description`. The two together are cut to 1,536 characters in the skill list.
- `argument-hint`
- `arguments`: named arguments, given in order.
- `disable-model-invocation`
- `user-invocable`
- `allowed-tools`
- `disallowed-tools`
- `model`
- `effort`
- `context`: the value `fork` runs the skill in a separate subagent.
- `agent`: the subagent type to use with `context: fork`.
- `background`
- `hooks`
- `paths`
- `shell`: `bash` or `powershell`.
- `metadata`
- `license`
- `compatibility`

Claude Code ignores keys it does not recognise, without an error. A `globs` key would therefore have no effect.

**Sources:** https://code.claude.com/docs/en/skills, https://agentskills.io/specification

**Confidence:** high. Both are primary sources. Only the first 100,000 of the skills page's 112,188 characters were read, so a key mentioned only in the last part could be missing from this list.

## 2. Where Claude Code finds skills on disk

| Scope | Path |
| :- | :- |
| Enterprise | `.claude/skills/<name>/SKILL.md` inside the managed settings folder (for example `/etc/claude-code/.claude/skills/` on Linux) |
| Personal | `~/.claude/skills/<name>/SKILL.md` |
| Project | `<repo>/.claude/skills/<name>/SKILL.md` |
| Subfolder | `<subdir>/.claude/skills/<name>/SKILL.md`, loaded for sessions started in that folder or below it |
| Added folder | `.claude/skills/` in a folder passed with `--add-dir` |
| Plugin source | `<plugin>/skills/<name>/SKILL.md`; the plugin manifest's `skills` key can add more folders |
| Installed plugin | `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/skills/<name>/SKILL.md` |
| Synced from claude.ai | skills in ~/.claude/skills/synced/, plugins in ~/.claude/plugins/synced/ |

**Plugin folders:**
- The plugins folder is ~/.claude/plugins, unless the `CLAUDE_CODE_PLUGIN_CACHE_DIR` environment variable points elsewhere.
- Marketplace plugins are copied into `cache/<marketplace>/<plugin>/<version>/`. `${CLAUDE_PLUGIN_ROOT}` points to that folder.
- The plugins folder also holds installed_plugins.json and known_marketplaces.json, the marketplace copies in `marketplaces/<name>/`, and saved plugin data in `data/<id>/`.

**Plugins loaded where they are, not copied:**
- plugins given with `--plugin-dir`;
- plugins under `.claude/skills/` that have a .claude-plugin/plugin.json file;
- plugins from a marketplace added from a local folder by relative path.

**Other rules:**
- A plugin with a `SKILL.md` at its root, no `skills/` folder and no `skills` key loads as one skill.
- Order of precedence: enterprise first, then personal, then project.
- Plugin skills are named `/plugin-name:skill-name`, so they never clash with other skills.
- Claude Code does not look in a project's `.claude/plugins/` folder.

**Sources:**
- https://code.claude.com/docs/en/skills
- https://code.claude.com/docs/en/plugins/loading.md ("Find plugins on disk")
- https://code.claude.com/docs/en/plugins-reference ("Standard layout")

**Confidence:** high, except for the enterprise folder. Only its Linux location is documented; Windows and macOS were not checked.

## 3. Other agent CLIs

### Codex CLI (OpenAI): confirmed

- Same folder layout: a `SKILL.md` with `name` and `description`, plus optional scripts, references and assets.
- Repository skills: .agents/skills in each folder from the working folder up to the repository root.
- Personal skills: $HOME/.agents/skills.
- Built-in skills ship with Codex.
- Symbolic links to skill folders are followed.
- ~/.codex/config.toml is used only to turn a skill off, through a `[[skills.config]]` entry.
- ~/.codex/skills is not documented. Treat any claim that Codex reads it as unconfirmed.

**Sources:** https://developers.openai.com/codex/skills, https://learn.chatgpt.com/docs/build-skills

**Confidence:** medium. This comes from search-result summaries, not the full pages.

### Gemini CLI (Google): confirmed, but experimental

The feature must be turned on in settings.

- Workspace skills: .gemini/skills/, also read from .agents/skills/.
- Personal skills: ~/.gemini/skills/, also read from ~/.agents/skills/.
- A skill is found at `<skills folder>/<name>/SKILL.md`.
- Extensions and built-in skills can also provide skills.
- Precedence: workspace skills first, then personal, then extensions, then built-in.

**Sources:** https://geminicli.com/docs/cli/skills/, https://geminicli.com/docs/cli/creating-skills/, https://geminicli.com/docs/cli/using-agent-skills/

**Confidence:** medium. This comes from search-result summaries, and the order of precedence is the least certain part.

### Antigravity (Google): unconfirmed

A single search result says it reads:
- .agents/skills/ in the workspace;
- ~/.gemini/config/skills/;
- ~/.gemini/skills/.

**Source:** https://antigravity.google/docs/skills

### Shared convention

Codex and Gemini CLI both use .agents/skills/. Claude Code documents only `.claude/skills/` and does not mention .agents/skills/.

## Not checked

- The last part of the Claude Code skills page.
- The managed skills folder on Windows and macOS.
- The full Codex and Gemini pages, including version numbers and any keys those tools add or ignore.
- Other CLIs, such as Cursor, Copilot CLI, OpenCode and Amp.
- Whether Codex or Gemini honour `paths`. Assume not, since `paths` is not in the open specification.
