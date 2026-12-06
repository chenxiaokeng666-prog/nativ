# Modules

nativ's code is grouped into modules. This page says what a module is, which modules exist and
the rules between them. The source of truth is `docs/architecture/module-map.json`. This page
explains it and does not copy it; when the two differ, the map is right.

## What a module is

A module is a named group of source files with one job. The map lists, for each module:

- its layer (L0 to L4),
- its part (core or an optional part, see below),
- the files it owns, as paths and globs.

Every tracked TypeScript file under `src` has exactly one owner: a module, an interface group or
a tool.

Modules are logical first. No file moves because of the map. Each module is meant to get a small
entry file at src/modules/<name>/index.ts that re-exports the files it owns. Other code imports
through that entry. Those entry files are not part of the map and may not exist yet.

## The modules

| Module | Layer | Part | What it holds |
| :--- | :--- | :--- | :--- |
| state | L0 | core | locks, root resolution, doc paths, redaction, the scanner |
| settings | L0 | core | config, profiles, model routing, prices |
| db | L0 | db | database inspection and diff |
| release | L1 | core | version handling |
| plan | L1 | core | plan status, edits, plan changes, task claims, milestone archive |
| learning | L1 | core | lessons |
| insights | L1 | core | activity, scorecard, telemetry; golden evals as an optional part |
| governance | L1 | core | decider, review digest, architect edits, inbox, attention, governor store |
| setup | L1 | core | setup and the assets it writes |
| guards | L2 | core | enforcement, credential and web guards, identity, hooks logic |
| gate | L2 | core | verifier, checks, attempts, human gate, test integrity |
| contracts | L2 | contracts | governor, spec slices, design rules, code style, test generator |
| execution | L3 | queue | runner, providers, worktree merge, notify, stop flag |
| studio | L4 | studio | server helpers the Studio routes use |

The layers are: L0 state and leaves, L1 workflow model, L2 guards, L3 execution, L4 use cases.

## Interfaces and tools

Interfaces sit above L4. They are the CLI, the hook commands, the MCP server and the Studio
routes and UI. They call modules and hold no state rules of their own. A tool, such as the
benchmark, is outside the layers and may use any module.

An interface may import any module. Interface-to-interface imports are not module cycles. The
map lists the two that exist today (CLI to MCP, CLI to Studio routes) and reports them
separately.

## The layer rule

A module may import only modules named for it in the map's allowed edges, and those are always
modules in a lower layer or the same layer. Imports never go upward. The edge table has no
cycles. Core modules never import optional parts.

## One writer per state file

Each state file has one owning module, and only that module writes it. The map lists the
owners. For example, the plan module owns the master plan file and the plan changes file, the
governance module owns escalations and the review digest, and the contracts module owns the
database schema, API contracts and code style files. Other modules ask the owner to make a
change.

Undo works the same way. Each kind of undoable change (lesson, plan change, style, escalation,
task add) has an owner module, and undo goes through that owner. It does not edit the file
directly.

## Core and optional parts

Each module has a part. Core is always present. Other parts (db, contracts, queue, studio) can
be left out of an install. Inside a module, optional parts mark globs that can be left out, such
as golden evals in insights and design rules and style in contracts. Core code must not depend
on an optional part.

## How interfaces call modules

The CLI, hooks, MCP server and Studio routes call a module through its entry file. They do not
reach into its internal files or write its state files themselves. A command that needs a
change in plan state calls the plan module. This keeps one behavior behind each action, whatever
the surface that asked for it.

## What the test enforces

The module map test reads the map and checks that:

- the module names and layers are the expected ones,
- every tracked src file has exactly one owner,
- allowed edges use known names, point only downward, and form no cycle,
- core modules do not list optional parts as dependencies,
- each state file and undo kind has the single owner the map names.

The test checks the map and the file ownership. It does not yet read import statements in the
source, so an upward import in code is not caught by it. Entry files and an import-level check
are the next step.
