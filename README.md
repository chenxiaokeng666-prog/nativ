# nativ

**Keep your AI coding agents on plan, in scope and honest, in whichever tool you use.**

[![npm](https://img.shields.io/npm/v/@njeybe/nativ)](https://www.npmjs.com/package/@njeybe/nativ)
![node](https://img.shields.io/badge/node-%3E%3D20-339933)
![license](https://img.shields.io/badge/license-MIT-blue)

```bash
npm install -g @njeybe/nativ     # the package is @njeybe/nativ, the command is nativ
cd your-project && nativ init    # set nativ up for this project
```

---

## What nativ does

AI coding agents are fast, but left alone they drift. They edit files that have nothing to do with the task. They ignore the database and API design you agreed on. They say "done" while the tests still fail. They forget what was decided last session. And every tool follows its own rules.

nativ gives every agent the same three things:

- **A plan.** The work is split into small tasks. Each task lists the files it may change, how to check it and what "done" means.
- **Contracts.** Your database, API and screen designs are written down once. Agents build against them, and nativ checks that the code still matches.
- **Rules enforced by code.** Checks inside each AI tool stop an agent from writing outside its task, reading your secrets or skipping the tests. They hold even when the model forgets the rules.

You stay the product owner. Agents handle the routine work and the routine decisions, and you are asked only about what matters.

## What you get

| | |
| :--- | :--- |
| **Agents stay in scope** | An agent may change only the files its task names. Anything else is blocked, or only flagged in `warn` mode. |
| **Code follows your design** | `nativ contract diff` finds routes and screens that drifted from the contracts. |
| **"Done" means done** | A task completes only after nativ runs its checks itself. An agent cannot just say they passed. |
| **A second opinion** | A separate verifier agent reviews the work against the contracts, and it cannot edit anything. |
| **A project that remembers** | Approved lessons and settled questions travel with later tasks, so the same gap is not raised twice. |
| **Secrets stay yours** | Agents never see passwords, keys or database rows. |
| **Work you can check** | Studio, a local dashboard, shows every agent at work. A pull request can carry an evidence pack that lists the riskiest files first. |
| **Your tools, one rulebook** | Claude Code, Codex CLI, Gemini CLI, Cursor, OpenCode and Antigravity, plus any tool that reads `AGENTS.md` or uses MCP. |

## Is nativ for you?

**A good fit if you:**

- build an app with a database, an API and screens, over many sessions;
- have seen agents ignore your schema, edit unrelated files or claim "done" too early;
- use more than one AI tool, or run several agents at once;
- want to leave agents working on their own and check the results later.

**Probably not yet if you:**

- mostly make small, one-off changes, since nativ adds a little structure to every task;
- want no setup at all;
- need a security sandbox. nativ is a guardrail for helpful agents that make mistakes, not a wall against one that tries to break out.

## Quick start

You need Node.js 20 or newer and Git. Other ways to install are in [docs/installation.md](docs/installation.md).

**1. Install nativ.**

```bash
npm install -g @njeybe/nativ
nativ --version
```

**2. Set up your project.**

```bash
cd your-project
nativ init
```

`init` creates the project's plan and contracts. They are kept outside your repository, so your code folder stays clean. Before `init`, nativ keeps nothing in the folder; `nativ where` says the folder is not set up yet. It also adds nativ's checks to the AI tools it finds on your computer, and it only ever adds its own entries: your settings and files are never overwritten.

For Claude Code, `init` prints a one-time command that installs the nativ plugin. Run it inside Claude Code. The plugin brings the checks, the role agents, the MCP tools and the project manager's playbook.

Want to start small? `nativ init --lite` sets up an empty plan with no contracts. You can turn more on later.

**3. Check that everything is connected.**

```bash
nativ doctor
```

Open Claude Code in the project once and accept the prompt to trust the folder. If you use Codex, run /hooks in Codex once and choose Trust. Codex also loads nativ's MCP server only once the project is trusted.

**4. Start working.** Ask your agent in plain words, for example:

- "Map this codebase with the explorer." (for existing code)
- "Design a booking feature with the architect."
- "Run the next task." or "Work through the plan."

## How it works

nativ splits the work between roles. Each role has one job and hands a clear result to the next.

```
┌──────────────────────────────────────┐
│  EXPLORER                            │
│  maps the existing code              │
└───────────────────┬──────────────────┘
                    │  codebase map
                    ▼
┌──────────────────────────────────────┐
│  ARCHITECT                           │  ◀── you approve each step
│  designs the contracts               │
└───────────────────┬──────────────────┘
                    │  contracts + task plan
                    ▼
┌──────────────────────────────────────┐
│  PROJECT MANAGER                     │
│  hands out one task at a time        │
└───────────────────┬──────────────────┘
                    │  one task + only its context
                    ▼
┌──────────────────────────────────────┐
│  WORKERS                             │
│  build inside the task's files       │
└───────────────────┬──────────────────┘
                    │  finished change
                    ▼
┌──────────────────────────────────────┐
│  VERIFIER                            │
│  checks the result independently     │
└──────────────────────────────────────┘
```

| Role | Its job |
| :--- | :--- |
| **Explorer** | Maps existing code: its parts, routes, data and conventions |
| **Architect** | Designs the contracts and plans the tasks. It stops for your approval after each step |
| **Project manager** | Your main chat session. It hands out one task at a time, starts the other agents and reports back to you |
| **Workers** | Build one task each, inside that task's files |
| **Verifier** | Checks finished work on its own. It cannot edit anything |
| **Researcher** | Looks things up on the web, without putting your project's names, paths or code in the search |
| **Documenter** | Updates the README, CHANGELOG and docs after a milestone passes. It cannot touch code |

Each role can run on a different model, or a different AI company. See [Models](#models).

## High Level Architecture

This section explains the parts of nativ and how one task moves through them. The diagram shows both. The terms in it, such as worktree, gate and milestone, are explained in the text below it.

```
 Studio, CLI, MCP tools, queue ──▶ nativ core ──▶ state folder
        ▲          ▲                               plan, contracts,
        │          │                               records, archives
 you ───┘          └─── AI tools, through hooks

 One task, step by step:

 task next ──▶ worker edits in its worktree ──▶ task complete (the gate)
                                                  │ passes      │ fails 3 times
                                                  ▼             ▼
                                        worktree merge     task blocked
                                                  │
                                                  ▼
                                   verifier checks the milestone
                                                  │
                                                  ▼
                                      milestone archive
```

### The parts

- **The CLI.** The `nativ` command. Its source is in `src/`, and the build writes the program to `dist/`. `bin/cli.js` starts it.
- **The MCP server.** MCP (Model Context Protocol) is the standard way an AI tool calls tools outside itself. nativ's MCP server offers `nativ_*` tools, such as `nativ_task_next`, so an agent can use nativ without a shell command.
- **The Claude Code plugin.** The `plugin/` folder holds the role agents (explorer, architect, worker, verifier, researcher and documenter), the skills, the commands and the hooks for Claude Code.
- **Studio.** The local web dashboard, opened with `nativ studio`. It runs on your machine.
- **The queue runner.** `nativ queue start --detach` works through the plan in the background, with no chat open.
- **Hooks.** A hook is a command that an AI tool runs at a set moment, such as before a file change. The Claude Code hooks are listed in `plugin/hooks/hooks.json`:

| When it runs | Command | What it does |
| :--- | :--- | :--- |
| Session starts | `nativ hook context` | Gives the session its role and rules |
| You send a message | `nativ hook inbox` | Passes on messages from you |
| Before a tool call | `nativ hook check` | Checks scope (files outside the task's target files), writes to the state folder, secret files and other guards. In `block` mode it stops the call; in `warn` mode it lets the call through with a message |
| After a tool call | `nativ hook event`, `nativ hook inbox` | Writes the event log. When an agent proposes a lesson or a plan change, it starts a review of that proposal |
| A subagent starts or stops | `nativ hook event` | Writes the event log |
| An agent stops | `nativ hook stop` | Reminds an agent that stops with work unfinished |

Codex, Cursor, Gemini CLI, Antigravity and OpenCode get the same checks through their own hook formats. OpenCode uses a plugin instead of hooks. Gemini CLI documents no setting that turns hooks on, so nativ cannot confirm they run.

- **The state folder.** The plan, the contracts and the records. By default it is outside your repository, in `~/.local/share/nativ/projects/<project-id>/` on Linux. It holds:
  - the plan, `master_plan.json`, which lists the milestones (groups of tasks) and their tasks;
  - the contracts: `db_schema.json` for the database, `api_contracts.json` for the API and `ui_specs.md` for the screens. A contract is the agreed design that the code must match;
  - the records: plan changes, escalations (a blocker that a task sends up for a decision), lessons (short facts that later workers must follow), the review digest (a list of agent decisions, each with an undo), the event log and similar files;
  - the milestone archives: the tasks of each finished milestone move to an archive file, and the plan keeps a one-line summary;

  Older projects keep this folder as `.ai/` inside the repository. The file names are in `src/modules/state/state-names.ts`.

### How one task flows

1. The project manager, your main chat session, runs `nativ task next`. It gets one task with only the context that task needs: the parts of the contracts it uses, the style rules, the approved lessons and any earlier escalations.
2. A worker, a separate agent, makes the change in its own worktree. A worktree is a second checkout of the repository on its own branch, so its edits stay apart until they are merged.
3. The worker runs `nativ task complete`. This is the gate. It runs the task's check command, which the plan names, in a clean copy of the project: a separate checkout that holds the task's changes and new files, but none of the files that `.gitignore` excludes, such as old build output. It also runs the project's checks and the scope check. A passing task is done. After three failed attempts the task is blocked.
4. `nativ worktree merge` merges the task's branch into the branch of your main checkout and removes the worktree.
5. The verifier, a read-only agent, checks the finished milestone against the contracts.
6. `nativ milestone archive` runs the full test suite, then moves the milestone's tasks to its archive file and leaves a one-line summary in the plan, so the next session starts small.

### Who decides

- An agent proposes a plan change or a lesson. A reviewer from another role reviews it.
- The review holds some items for you, such as a task that used its three attempts, text that would loosen a guardrail, or an item the reviewer marks for you. Some actions are always yours: destructive database changes, new credentials, releases, weaker guardrails, deleting state and changes to the agreed goals.
- You approve held items in Studio or in a terminal. Or you run `nativ delegate grant` to let the project manager decide held items for a set time. The grant ends by itself, and `nativ delegate revoke` ends it at once.
- Every decision goes to the review digest, a list you can read. Each decision can be undone.

### Providers and models

A provider is the company or route that runs a model. Each role has its own provider, model and effort. Effort is how much work the model spends on each answer. Set them in Studio on the **Models & providers** page, in `.nativ/config.json`, or with `nativ models set`. Only you can run that command. nativ never switches providers on its own.

### Code layers

The code in `src/` is split into five layers, L0 to L4. L0 holds the state and basic helpers. L1 holds the workflow: the plan, releases, lessons and governance. L2 holds the guards and the gate. L3 holds execution: the queue runner, the providers and the worktree merge. L4 holds the use cases that the commands call. A module imports only modules in its own layer or below it. The interfaces (the CLI, the hooks, the MCP server and Studio) sit above L4. For the full map, see [docs/architecture/modules.md](docs/architecture/modules.md).

### Secrets stay on your machine

Credentials stay in your `.env` files, your system credential store and the local nativ process. nativ never sends them off the machine. The one exception is a provider key, which goes only in the header of a call to that provider's own API. Agents cannot read the secret files. The database tools show structure only.

For the details of every command, setting and file, see the [full reference](docs/reference.md).

## A typical day

1. **Explore.** On existing code, the explorer maps what is already there.
2. **Design.** The architect writes the contracts and waits for your yes.
3. **Plan.** The architect adds tasks, each with its files, its checks and a "done when" list.
4. **Build.** The project manager gives each task to a worker, with only the context that task needs.
5. **Check.** When a worker finishes, nativ runs the task's checks before it marks the task done. A worker that tries to stop with its task unfinished is sent back to finish it or say why it cannot.
6. **Review.** The verifier checks the finished milestone against the contracts.
7. **Learn.** Agents propose lessons. Another agent reviews them, and you can undo any decision for 30 days.
8. **Tidy up.** `nativ milestone archive` folds a finished milestone into one line, so the next session starts small and cheap.

## Works with your tools

nativ adds its checks to each AI tool it finds, and the same rules run in all of them.

| Tool | How nativ connects |
| :--- | :--- |
| **Claude Code** | The plugin: checks before each change, a check when an agent stops with work still open, the role agents, the MCP tools and the project manager's playbook |
| **Codex CLI** | Hooks: checks before each change, a briefing at the start and your messages between steps |
| **Gemini CLI** | The same hooks. Gemini documents no setting that turns hooks on, so nativ cannot confirm they run |
| **Cursor** | Hooks: checks before each change and before each file read, a briefing and your messages |
| **OpenCode** | A small plugin that sends each tool call through nativ's checks |
| **Antigravity** | Hooks: checks before each change, a briefing and your messages |
| **Any other tool** | The rulebook in `AGENTS.md` and nativ's MCP tools. nativ still runs each task's checks before the task can complete |

Keep rule files for other tools too, such as Cursor rules or Copilot instructions? `nativ check instructions` shows where they contradict nativ's rulebook or have drifted from it.

## Studio

`nativ studio` opens a dashboard in your browser at <http://localhost:4983>. It runs on your machine and loads nothing from the internet.

- **Home:** what needs you, which agents are running, and usage and spend.
- **Activity:** a live lane for each agent, with its console and transcript.
- **Review:** the changed files ranked by risk, the decisions waiting for you, and every decision the agents made, with undo.
- **Tasks, Flow and Scorecard:** the plan, how the work connected, and how often each role and model got a task right the first time.
- **Models & providers:** pick the provider, model and effort for each role.

## Run it hands-free

`nativ queue start --detach` works through the plan in the background, with no chat open. It runs several workers at once, merges each finished task into a branch for its milestone, checks the milestone, updates the docs and archives it. At a usage limit it pauses, then picks up again when the limit resets. It never changes the branch you have checked out: you merge each milestone branch yourself. More in [docs/queue.md](docs/queue.md).

## Choose how strict

- **Profiles** set the overall pace: `prototype` for spikes and hackathons, `solo` for everyday work (the default) and `enterprise` for strict review. Switch with `nativ profile solo`.
- **Enforcement** decides what happens when an agent steps outside its task. `block` (the default) stops the change and tells the agent why. `warn` lets it through with the reason, as the `prototype` profile does. The check cannot be switched off: a stored `off` reads as `warn`. The setting is `enforcement` in `.nativ/config.json`.
- **Parts** let you switch off what you do not use, such as the database tools or Studio: `nativ parts off db`.

## Models

Each role can run on its own provider and model: a strong model for the architect, for example, and a cheaper one for workers. Set them on the Studio **Models & providers** page, under `roles` in `.nativ/config.json`, or in a terminal with `nativ models set <role> --provider <route> --model <id>`. Only the owner can run that command; agents are refused. `nativ models` shows which providers you can reach and what each role will use.

nativ never switches providers on its own. In Claude Code, when the project manager starts an agent without naming a model, nativ fills in the one you chose for that role.

nativ's own model calls, such as agent reviews and triage, can use your Claude Code, Codex, Gemini CLI or Antigravity sign-in, or an Anthropic, OpenAI or Google API key set in a `NATIV_*_API_KEY` variable. The queue's milestone check needs Claude Code for now. The details are in [Providers](docs/reference.md#providers).

## Safety

- **Secrets stay on your machine.** Agents cannot read `.env` files, key files or nativ's saved keys. The database tools show structure only, never passwords or rows. A plugin cannot carry permission rules, so `nativ init` also offers to add the secret-file rules to your Claude Code settings, and writes them only after you type yes.
- **You keep the big decisions.** Only you approve destructive database changes, new credentials, releases, weaker guardrails, deleting state and changes to the agreed goals. nativ brings each one to you as a short decision card with a recommended option. For a set time, you can let the project manager decide held plan changes and lessons with `nativ delegate grant`; it ends by itself and `nativ delegate revoke` ends it at once.
- **Honest limits.** nativ is a guardrail, not a sandbox. It stops honest mistakes; it cannot stop a program that sets out to get around it. Run untrusted code in a container or a virtual machine. [SECURITY.md](SECURITY.md) has the details.

## Common commands

| Command | What it does |
| :--- | :--- |
| `nativ init` | Set nativ up in a project |
| `nativ doctor` | Check that everything is connected; `--fix` repairs what it can |
| `nativ status` | Progress for each milestone |
| `nativ task next` | The next task, with only the context it needs |
| `nativ task quick "<goal>"` | Add and start a small one-off task in one step |
| `nativ verify` | Run the checks for a task, a milestone or everything |
| `nativ contract diff` | Code that drifted from the API and screen contracts |
| `nativ evidence <id>` | The evidence for a pull request, ready to paste |
| `nativ risk <id>` | The changed files, riskiest first, with the reasons |
| `nativ scorecard` | How often each role and model got it right the first time, and what it cost |
| `nativ studio` | Open the dashboard |
| `nativ queue start` | Work through the plan in the background |
| `nativ update` | Refresh nativ's files and hooks in a project after you upgrade |
| `nativ delegate grant` | Let the project manager decide held items for a set time (24 hours by default, 14 days at most); you run it in a terminal |

Every command, setting and guardrail is in the [full reference](docs/reference.md).

## Learn more

- [Full reference](docs/reference.md): every command, setting and guardrail
- [Installation](docs/installation.md): other ways to install
- [Queue](docs/queue.md): running the plan hands-free
- [Self-healing](docs/self-healing.md): how agents retry, escalate and recover on their own
- [Check packs](docs/check-packs.md): ready-made checks for common stacks
- [Provider CLIs](docs/provider-clis.md): how nativ works with each AI tool
- [For maintainers](docs/reference.md#for-maintainers): building, testing and releasing nativ
- [CHANGELOG](CHANGELOG.md) and [SECURITY](SECURITY.md)

## Upgrading

```bash
npm install -g @njeybe/nativ@latest
nativ update      # in each project: refreshes nativ's files and hooks
nativ doctor
```

Read the [CHANGELOG](CHANGELOG.md) before you upgrade across a major version.

## License

MIT (c) JB Natividad. See [LICENSE](LICENSE).

## Third-party notices

- **Phosphor Icons** (`@phosphor-icons/core` 2.1.1) is vendored into Studio under the MIT license:

  ```
  MIT License

  Copyright (c) 2023 Phosphor Icons

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
  ```

- **taste-skill** by Leonxlnx (MIT). The bundled copy keeps its own LICENSE under
  `templates/design/taste/`.
