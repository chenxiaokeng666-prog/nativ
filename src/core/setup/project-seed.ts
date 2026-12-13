// The one writer of the seeded project files: UI specs, role guides, taste bundle and context.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { stampManaged, type AssetChange } from '../setup-assets.js';
import { resolveState, statePath, type StateName } from '../../modules/state/index.js';

// Forward-slash path of a location, relative to the project, for display.
function shownPath(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join('/');
}

const noCr = (text: string) => text.replace(/\r/g, '');
const hashText = (t: string) => createHash('sha256').update(noCr(t)).digest('hex');

/** Template text that mirrors a state name. */
export function readStateTemplate(templatesDir: string, root: string, name: StateName): string {
  const file = path.basename(statePath(resolveState(root), name));
  return fs.readFileSync(path.join(templatesDir, 'dot-ai', file), 'utf8');
}

/** Creates the role guide folder. */
export function ensureSubagentsDir(root: string): void {
  fs.mkdirSync(statePath(resolveState(root), 'subagentsDir'), { recursive: true });
}

/** Writes the project context from its template; keeps an existing file unless overwrite. */
export function seedContext(
  templatesDir: string, root: string, build: (template: string) => string, overwrite?: boolean,
): boolean {
  const target = statePath(resolveState(root), 'context');
  const content = build(readStateTemplate(templatesDir, root, 'context'));
  if (fs.existsSync(target) && !overwrite) return false;
  fs.writeFileSync(target, content, 'utf8');
  return true;
}

// Sets the Profile line, and the Digest line for taste profiles, in the ui_specs template.
function applyDesignProfile(spec: string, profile: string, tasteRel: string): string {
  let out = spec.replace(/^(- \*\*Profile:\*\*).*$/m, `$1 ${profile}`);
  if (profile.startsWith('taste-')) {
    const digest = `${tasteRel}/${profile.slice('taste-'.length)}/DIGEST.md`;
    out = out.replace(/^(- \*\*Digest:\*\*).*$/m, `$1 ${digest}`);
  }
  return out;
}

/** Writes the UI specs template, with an optional design profile. Returns true when written. */
export function seedUiSpecs(
  templatesDir: string, root: string, opts: { design?: string; overwrite?: boolean } = {},
): boolean {
  const loc = resolveState(root);
  const template = readStateTemplate(templatesDir, root, 'uiSpecs');
  const target = statePath(loc, 'uiSpecs');
  if (fs.existsSync(target) && !opts.overwrite) return false;
  const tasteRel = shownPath(root, statePath(loc, 'tasteDir'));
  const content = opts.design ? applyDesignProfile(template, opts.design, tasteRel) : template;
  fs.writeFileSync(target, content, 'utf8');
  return true;
}

/** Writes the stamped role guides from the templates; returns the file names written. */
export function seedSubagentGuides(templatesDir: string, root: string, overwrite?: boolean): string[] {
  const guidesDir = path.join(templatesDir, 'dot-ai/subagents');
  if (!fs.existsSync(guidesDir)) return [];
  const destDir = statePath(resolveState(root), 'subagentsDir');
  const written: string[] = [];
  for (const file of fs.readdirSync(guidesDir).filter((f) => f.endsWith('.md')).sort()) {
    const src = path.join(guidesDir, file);
    const dest = path.join(destDir, file);
    if (!fs.existsSync(src) || (fs.existsSync(dest) && !overwrite)) continue;
    // Stamped so a later `nativ update` can tell an untouched guide from one a person edited.
    fs.writeFileSync(dest, stampManaged(fs.readFileSync(src, 'utf8')), 'utf8');
    written.push(file);
  }
  return written;
}

/** Writes the named role guides that are missing; existing files are left alone. */
export function seedRoleGuides(templatesDir: string, root: string, names: string[]): void {
  const src = path.join(templatesDir, 'dot-ai', 'subagents');
  const destDir = statePath(resolveState(root), 'subagentsDir');
  fs.mkdirSync(destDir, { recursive: true });
  for (const file of names) {
    const dest = path.join(destDir, file);
    if (fs.existsSync(dest)) continue;
    fs.writeFileSync(dest, stampManaged(fs.readFileSync(path.join(src, file), 'utf8')), 'utf8');
  }
}

export interface GuideTarget {
  file: string;
  rel: string;
  template: string;
  dest: string;
}

/** Role guide templates with their destination in the project. */
export function subagentGuideTargets(templatesDir: string, root: string): GuideTarget[] {
  const srcDir = path.join(templatesDir, 'dot-ai', 'subagents');
  if (!fs.existsSync(srcDir)) return [];
  const destDir = statePath(resolveState(root), 'subagentsDir');
  return fs.readdirSync(srcDir).sort()
    .filter((file) => fs.statSync(path.join(srcDir, file)).isFile())
    .map((file) => {
      const dest = path.join(destDir, file);
      return { file, rel: shownPath(root, dest), template: path.join(srcDir, file), dest };
    });
}

/** Writes one role guide as given. */
export function writeSubagentGuide(root: string, file: string, content: string): void {
  const dest = path.join(statePath(resolveState(root), 'subagentsDir'), file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content, 'utf8');
}

function listBundle(dir: string, base = dir, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listBundle(full, base, out);
    else out.push(path.relative(base, full));
  }
  return out;
}

function readManifest(file: string): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {}; // none yet, or installed before manifests
  }
}

function writeManifest(file: string, manifest: Record<string, string>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

/** Copies the taste bundle for init; returns the shown folder path. */
export function installTasteBundle(templatesDir: string, root: string, force?: boolean): string {
  const loc = resolveState(root);
  const tasteDir = statePath(loc, 'tasteDir');
  const src = path.join(templatesDir, 'design', 'taste');
  const manifestPath = path.join(tasteDir, '.manifest.json');
  const manifest = readManifest(manifestPath);
  for (const rel of listBundle(src)) {
    const dest = path.join(tasteDir, rel);
    if (fs.existsSync(dest) && !force) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(src, rel), dest);
    const text = fs.readFileSync(dest, 'utf8').replace(/\r/g, '');
    manifest[rel.split(path.sep).join('/')] = createHash('sha256').update(text).digest('hex');
  }
  writeManifest(manifestPath, manifest);
  return shownPath(loc.projectRoot, tasteDir);
}

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

// Plain copies (no stamp) so doctor can compare them; edited files are kept unless forced.
export function syncTasteBundle(
  templatesDir: string, root: string, report: (change: AssetChange) => void, force?: boolean,
): number {
  const loc = resolveState(root);
  const tasteDir = statePath(loc, 'tasteDir');
  const tasteRel = shownPath(loc.projectRoot, tasteDir);
  const src = path.join(templatesDir, 'design', 'taste');
  const manifestPath = path.join(tasteDir, '.manifest.json');
  const manifest = readManifest(manifestPath);
  let kept = 0;
  for (const file of walkFiles(src)) {
    const rel = path.relative(src, file).split(path.sep).join('/');
    const dest = path.join(tasteDir, ...rel.split('/'));
    const text = fs.readFileSync(file, 'utf8');
    const existing = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
    const shown = `${tasteRel}/${rel}`;
    if (existing !== null && noCr(existing) === noCr(text)) {
      report({ path: shown, action: 'unchanged' });
      manifest[rel] ??= hashText(text);
    } else if (existing !== null && !force && manifest[rel] !== hashText(existing)) {
      kept++;
      report({ path: shown, action: 'skipped', detail: 'differs from the template' });
    } else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, text, 'utf8');
      manifest[rel] = hashText(text);
      report({ path: shown, action: existing === null ? 'created' : 'updated' });
    }
  }
  writeManifest(manifestPath, manifest);
  return kept;
}
