import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const SHIPPED_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/model-prices.json');

function readModels(file: string): PriceTable {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  return parsed.models ?? {};
}

/** Shipped prices, with `.nativ/model-prices.json` of the project merged over them. */
export function loadModelPrices(root?: string): PriceTable {
  const shipped = readModels(SHIPPED_FILE);
  if (!root) return shipped;
  const override = path.join(root, '.nativ', 'model-prices.json');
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
