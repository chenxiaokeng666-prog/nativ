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

- `id`: lowercase letters, digits and `-`, starting with a letter or digit. It must equal the file name without `.json`.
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
- `pyproject.anyDependency`: `pyproject.toml` lists at least one of these dependencies.

### checks

Each check has:

- `id`: required, a short name such as `lint`.
- `kind`: required, a label such as `unit`, `integration` or `static-config`.
- `command`: required, the command to run.
- `timeoutSeconds`: optional, a positive whole number.
- `requires`: optional, the same shape as `detect`. The check runs only when it matches. Example: run `lint` only when `package.json` has a `lint` script.

### Placeholders

Commands may hold two placeholders:

- `{pm}`: the project's package manager.
- `{testFile}`: the test file to run.

The schema does not check placeholders. They are plain text in `command`.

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

## Planned

Commands to suggest and try packs on a project (`nativ checks suggest`, `nativ checks try`) are planned. They are not part of this guide until they exist.
