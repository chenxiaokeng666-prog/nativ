// `contractDrift` settings in .nativ/config.json. Read loosely like `codeStyle`: bad values fall back to defaults.
import fs from 'node:fs';
import { parseJsonLoose, resolveState, statePath } from '../../modules/state/index.js';
import { isPartEnabled, loadSettings } from '../../modules/settings/index.js';
import type { DriftKind, DriftMode } from './types.js';

export interface ContractDriftSettings {
  /** Undocumented routes and UI component drift. */
  mode: DriftMode;
  /** Contract endpoints no code serves. Separate, because contracts are often designed ahead of code. */
  missingRoutes: DriftMode;
  /** Route patterns to leave out, as `/path` or `METHOD /path`; `*` matches anything. */
  ignore: string[];
  api: boolean;
  ui: boolean;
}

const MODES: DriftMode[] = ['warn', 'block', 'off'];

export function loadContractDriftSettings(root: string): ContractDriftSettings {
  const out: ContractDriftSettings = { mode: 'warn', missingRoutes: 'warn', ignore: [], api: true, ui: true };
  try {
    const parts = loadSettings(root).parts;
    out.api = isPartEnabled(parts, 'contracts');
    out.ui = isPartEnabled(parts, 'design');
  } catch {
    // Unreadable settings: keep every part on, as a missing parts setting does.
  }
  try {
    const raw = fs.readFileSync(statePath(resolveState(root), 'config'), 'utf8');
    const cfg = parseJsonLoose<{ contractDrift?: any }>(raw)?.contractDrift;
    if (!cfg || typeof cfg !== 'object') return out;
    if (MODES.includes(cfg.mode)) out.mode = cfg.mode;
    if (MODES.includes(cfg.missingRoutes)) out.missingRoutes = cfg.missingRoutes;
    if (Array.isArray(cfg.ignore)) out.ignore = cfg.ignore.filter((x: unknown) => typeof x === 'string');
  } catch {
    // Missing or unreadable config: defaults.
  }
  return out;
}

export function modeForKind(settings: ContractDriftSettings, kind: DriftKind): DriftMode {
  return kind === 'missing-route' ? settings.missingRoutes : settings.mode;
}
