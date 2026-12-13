# Check packs

A check pack tells nativ which checks fit a kind of project. A pack is one JSON file in `packs/`. You can add a pack without writing code.

## Shipped packs

These files are the best examples:

- `packs/go.json`: the simplest one (detect by `go.mod`).
- `packs/node-typescript.json`
- `packs/js-web.json`: uses `requires` and `{pm}`.
- `packs/python.json`
- `packs/flutter.json`

## Format

The format is defined in `src/core/packs/pack-schema.ts`. It is strict: a field that is not listed here is an error.

Top level fields (all required):

- `id`: lowercase letters, digits and `-`, starting with a letter or digit. It must equal the file name without its json extension.
- `name`: a readable name.
- `formatVersion`: must be the number `1`.
- `detect`: when the pack applies (see below).
- `checks`: a list with at least one check.

### detect rules

All fields are optional.

- `allFiles`: every listed file must exist.
- `anyFiles`: at least one listed file must exist.
- `packageJson.anyDependency`: `package.json` lists at least one of these dependencies.
- `packageJson.scripts`: `package.json` has these scripts.
- `pyproject.anyDependency`: the project's pyproject file lists at least one of these dependencies.

### checks

Each check has:

- `id`: required, a short name such as `lint`.
- `kind`: required, a label such as `unit`, `integration` or `static-config`.
- `command`: required, the command to run.
- `timeoutSeconds`: optional, a positive whole number.
- `requires`: optional, the same shape as `detect`. The check runs only when it matches. Example: run `lint` only when `package.json` has a `lint` script.

### Placeholders

Commands may hold two placeholders. `nativ checks suggest` fills them:

- `{pm}`: the package manager from the lockfile. a pnpm lock file gives pnpm, a yarn lock file gives yarn, a bun lock file gives bun, an npm lock file gives npm. With no lock file it is npm.
- `{testFile}`: the first file passed with `--files` that looks like a test file. A check that needs `{testFile}` is skipped when none is given.

The schema itself does not check placeholders. They are plain text in `command`.

## Add a pack

1. Copy the closest file in `packs/`, for example `packs/go.json`.
2. Rename it to `<id>.json` and set `id` to the same value.
3. Set `name` and `detect`.
4. List the checks. Keep commands fast and set `timeoutSeconds`.
5. Run the test below.

## Test a pack

```bash
node tests/test-pack-schema.mjs
```

The test validates every git-tracked pack in `packs/`. Run `git add packs/<id>.json` first, or the file is not tested. A failure names the file and the field, for example `Invalid check pack packs/<id>.json: checks.0.command: ...`.

## Suggest checks

```bash
nativ checks suggest [targetDir] [--files <list>] [--json]
```

This lists the checks from every pack that matches the project.

- `targetDir`: the project folder.
- `--files <list>`: comma-separated files the task touches. It fills `{testFile}`.
- `--json`: print the suggestions as JSON.

To try a new pack on a project, run `nativ checks suggest <dir>` and read the list.

Checks marked `perFile: true` are never suggested by `nativ checks suggest`, because their command holds a literal `{files}` placeholder.

## Run per-file checks

```bash
nativ check quick [targetDir] [--files a,b] [--json]
```

This runs only the `perFile` checks of matching packs, with `{files}` replaced by the changed files (quoted for the shell). The default files are the git changed files. It prints pass or fail for each check and exits nonzero when one fails. It is a quick local check: it never completes a task or writes proof, and the task's full `verificationCommand` still gates. When no per-file check applies, it says so.

## Try a check

```bash
nativ checks try <pack>:<check> [targetDir] [--files <list>]
```

This runs one suggested check once in a clean copy of the project. It records a proof: pack, check, command hash, commit, pass or fail, duration and time. A later run of the same check replaces its proof.

If a clean copy is not available, the check runs in place, a warning is printed and no proof is recorded. The command exits with 1 when the check fails.
