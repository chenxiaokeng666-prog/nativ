import fs from 'node:fs';
import path from 'node:path';
import { resolveState } from '../modules/state/index.js';
import { resolveAssetDir } from '../modules/state/index.js';

export interface ModelPricing {
  inputPerM: number;
  outputPerM: number;
  /** 5-minute ephemeral cache writes. */
  cacheWritePerM: number;
  cacheReadPerM: number;
}

export interface PricedModel extends ModelPricing {
  family: string;
  tier: number | null;
}

type PriceTable = Record<string, PricedModel>;

const SHIPPED_FILE = path.join(resolveAssetDir(import.meta.url, 'data'), 'model-prices.json');

function readModels(file: string): PriceTable {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  return parsed.models ?? {};
}

/** Shipped prices, with the project model-prices file merged over them. */
export function loadModelPrices(root?: string): PriceTable {
  const shipped = readModels(SHIPPED_FILE);
  if (!root) return shipped;
  const override = path.join(resolveState(root).settingsDir, 'model-prices.json');
  if (!fs.existsSync(override)) return shipped;
  return { ...shipped, ...readModels(override) };
}

/** Exact ID, then longest known prefix (dated or `-fast` variants); null when unpriced. */
export function findModelPricing(model: string, root?: string): PricedModel | null {
  const table = loadModelPrices(root);
  if (table[model]) return table[model];
  const prefix = Object.keys(table)
    .filter((id) => model.startsWith(`${id}-`))
    .sort((a, b) => b.length - a.length)[0];
  return prefix ? table[prefix] : null;
}

export interface TierRule {
  pattern: string;
  tier: number;
}

const EFFORT_SUFFIX = /-(low|medium|high|xhigh|max)$/;

function readRules(file: string): TierRule[] {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  return parsed.tierRules ?? [];
}

/** Project rules come first so they override and extend the shipped ones. */
export function loadTierRules(root?: string): TierRule[] {
  const shipped = readRules(SHIPPED_FILE);
  const override = root ? path.join(resolveState(root).settingsDir, 'model-prices.json') : '';
  if (!override || !fs.existsSync(override)) return shipped;
  return [...readRules(override), ...shipped];
}

/** Explicit per-model tier, else the first family rule (effort suffix stripped), else null. */
export function resolveModelTier(model: string, root?: string): number | null {
  const explicit = findModelPricing(model, root)?.tier;
  if (typeof explicit === 'number') return explicit;
  const id = model.replace(EFFORT_SUFFIX, '');
  const rule = loadTierRules(root).find((r) => new RegExp(r.pattern).test(id));
  return rule ? rule.tier : null;
}

export interface EffortRule {
  pattern: string;
  /** Levels the family takes; an empty list means it takes none (null). */
  efforts: string[];
}

function readEffortRules(file: string): EffortRule[] {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  return parsed.effortRules ?? [];
}

/** Project rules come first so they override and extend the shipped ones. */
export function loadEffortRules(root?: string): EffortRule[] {
  const shipped = readEffortRules(SHIPPED_FILE);
  const override = root ? path.join(resolveState(root).settingsDir, 'model-prices.json') : '';
  if (!override || !fs.existsSync(override)) return shipped;
  return [...readEffortRules(override), ...shipped];
}

/** Efforts from the first matching family rule (effort suffix stripped), else null. */
export function resolveModelEfforts(model: string, root?: string): string[] | null {
  const id = model.replace(EFFORT_SUFFIX, '');
  const rule = loadEffortRules(root).find((r) => new RegExp(r.pattern).test(id));
  if (!rule || rule.efforts.length === 0) return null;
  return rule.efforts;
}

export interface AgentAliasRule {
  pattern: string;
  /** The family alias Claude Code's Agent tool takes as its model. */
  alias: string;
}

function readAliasRules(file: string): AgentAliasRule[] {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  return parsed.agentAliasRules ?? [];
}

/** Project rules come first so they override and extend the shipped ones. */
export function loadAgentAliasRules(root?: string): AgentAliasRule[] {
  const shipped = readAliasRules(SHIPPED_FILE);
  const override = root ? path.join(resolveState(root).settingsDir, 'model-prices.json') : '';
  if (!override || !fs.existsSync(override)) return shipped;
  return [...readAliasRules(override), ...shipped];
}

/** The Agent tool alias for a model id from the first matching rule, or null for a model it cannot run. */
export function resolveAgentModelAlias(model: string | null | undefined, root?: string): string | null {
  const id = (model ?? '').trim().toLowerCase();
  if (!id) return null;
  const rule = loadAgentAliasRules(root).find((r) => new RegExp(r.pattern).test(id));
  return rule ? rule.alias : null;
}
