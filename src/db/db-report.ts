// Database status, inspect and diff as data, shared by the CLI and the MCP tools.
// Structure only and masked URLs: never row data, never credentials.
import type { DatabaseEnv, DatabaseStatus, SchemaDiff, TableSchema } from './types.js';
import { diffSchemas, loadContractTables } from './diff.js';
import { resolveConnections } from './env-parser.js';
import { disconnectedStatus, introspectDatabase, type IntrospectionResult } from './introspector.js';

export const ENGINE_LABEL: Record<string, string> = {
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  sqlite: 'SQLite',
  mongodb: 'MongoDB',
  firestore: 'Firebase Firestore',
};

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

/** One line of tool output; err lines go to stderr. */
export interface ReportLine {
  text: string;
  err?: boolean;
}

/** Plain lines plus whether the run counts as failed. */
export interface ReportText {
  lines: ReportLine[];
  failed: boolean;
}

function localMessage(engine: string, host: string, port: number): string {
  if (engine === 'mysql') {
    if (LOCAL_HOSTS.has(host)) return 'Ensure MySQL is started in XAMPP Control Panel.';
    return `Ensure the MySQL server at ${host}:${port} is running and reachable.`;
  }
  return `Ensure the PostgreSQL service is running on ${host}:${port}.`;
}

/**
 * Actionable hint when a local MySQL/PostgreSQL server refuses the connection. Only host and port are
 * read from the URL; credentials are never touched.
 */
export function localStackDiagnostic(
  url: string,
  engine: string,
  status: DatabaseStatus,
  fragmentedKeys?: string[],
): string | null {
  if (engine !== 'mysql' && engine !== 'postgresql') return null;
  if (!/ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|connection refused/i.test(status.error ?? '')) return null;
  let host = '';
  let port = engine === 'mysql' ? 3306 : 5432;
  try {
    const parsed = new URL(url);
    host = parsed.hostname;
    if (parsed.port) port = Number(parsed.port);
  } catch {
    return null;
  }
  const label = ENGINE_LABEL[engine];
  const action = localMessage(engine, host, port);
  if (fragmentedKeys?.length) {
    const shown = fragmentedKeys.filter((k) => /HOST|DATABASE|_DB$|DB_NAME$/.test(k));
    return `Detected fragmented ${label} config (${(shown.length ? shown : fragmentedKeys).join(', ')}). ${action}`;
  }
  return LOCAL_HOSTS.has(host) ? `${label} refused connections on ${host}:${port}. ${action}` : null;
}

function unconfigured(targetDir: string, env: DatabaseEnv): IntrospectionResult {
  const conns = resolveConnections(targetDir);
  const missingKey = conns.templateInfo?.missingKeys.find((k) => k.targetEnv === env);
  if (!missingKey) {
    const key = env === 'dev' ? 'DEV_DATABASE_URL (or DATABASE_URL)' : 'PROD_DATABASE_URL';
    return { status: disconnectedStatus(`No ${env} database configured. Set ${key} in .env`), tables: [] };
  }
  const engineLabel = missingKey.engine ? ` (${ENGINE_LABEL[missingKey.engine] ?? missingKey.engine})` : '';
  const templateName = conns.templateInfo?.templateFile ?? '.env.example';
  const suggestion = `Found "${missingKey.key}"${engineLabel} in ${templateName}, but it is not set in your .env`;
  const status = disconnectedStatus(
    `No ${env} database configured. ${suggestion}`,
    missingKey.engine ?? 'postgresql',
    '',
    { sourceKey: missingKey.key, detectedFromExample: true, exampleFile: templateName, suggestion },
  );
  return { status, tables: [] };
}

export async function introspectEnv(targetDir: string, env: DatabaseEnv): Promise<IntrospectionResult> {
  const conns = resolveConnections(targetDir);
  const conn = conns[env];
  if (!conn) return unconfigured(targetDir, env);
  const result = await introspectDatabase(conn.url);
  result.status.sourceKey = conn.sourceKey;
  result.status.detectedFromExample = conn.detectedFromExample;
  result.status.exampleFile = conn.exampleFile;
  if (conn.synthesized) result.status.synthesized = true;
  if (result.status.connected) return result;
  const fragmented = env === 'dev' && conn.synthesized ? conns.templateInfo.fragmentedConfig?.sourceKeys : undefined;
  const keys = fragmented ?? (conn.synthesized ? [conn.sourceKey] : undefined);
  const diagnostic = localStackDiagnostic(conn.url, conn.engine, result.status, keys);
  if (diagnostic) result.status.suggestion = diagnostic;
  return result;
}

/** DB_HOST -> DB_*, PROD_DB_HOST -> PROD_DB_*, PGHOST -> PG*. */
export function keyFamily(key: string): string {
  const m = /^(.*_)[^_]*$/.exec(key);
  return m ? `${m[1]}*` : `${key.slice(0, 2)}*`;
}

export type InspectReport =
  | { kind: 'unavailable'; result: IntrospectionResult }
  | { kind: 'missing'; result: IntrospectionResult; word: string }
  | { kind: 'ok'; result: IntrospectionResult; tables: TableSchema[]; collection: boolean };

export async function inspectReport(
  targetDir: string,
  env: DatabaseEnv,
  table?: string,
): Promise<InspectReport> {
  const result = await introspectEnv(targetDir, env);
  if (!result.status.connected) return { kind: 'unavailable', result };
  const collection = result.status.entityType === 'collection';
  if (!table) return { kind: 'ok', result, tables: result.tables, collection };
  const wanted = table.toLowerCase();
  const tables = result.tables.filter((t) => t.name.toLowerCase() === wanted);
  if (tables.length) return { kind: 'ok', result, tables, collection };
  return { kind: 'missing', result, word: collection ? 'Collection' : 'Table' };
}

export type DiffReport =
  | { kind: 'unavailable'; env: 'dev' | 'prod'; error?: string | null }
  | { kind: 'ok'; diff: SchemaDiff };

export async function diffReport(targetDir: string, target: 'prod' | 'contract'): Promise<DiffReport> {
  const dev = await introspectEnv(targetDir, 'dev');
  if (!dev.status.connected) return { kind: 'unavailable', env: 'dev', error: dev.status.error };
  if (target === 'contract') {
    return { kind: 'ok', diff: diffSchemas(dev.tables, loadContractTables(targetDir)) };
  }
  const prod = await introspectEnv(targetDir, 'prod');
  if (!prod.status.connected) return { kind: 'unavailable', env: 'prod', error: prod.status.error };
  return { kind: 'ok', diff: diffSchemas(dev.tables, prod.tables) };
}

const json = (value: unknown): ReportLine => ({ text: JSON.stringify(value, null, 2) });

/** JSON text of `db status`; offline databases are data, never a failure. */
export async function dbStatusJson(targetDir: string): Promise<ReportText> {
  const [dev, prod] = await Promise.all([introspectEnv(targetDir, 'dev'), introspectEnv(targetDir, 'prod')]);
  return { lines: [json({ dev: dev.status, prod: prod.status })], failed: false };
}

/** JSON text of `db inspect`. */
export async function dbInspectJson(targetDir: string, env: DatabaseEnv, table?: string): Promise<ReportText> {
  const report = await inspectReport(targetDir, env, table);
  if (report.kind === 'unavailable') {
    return { lines: [json({ status: report.result.status, tables: [] })], failed: true };
  }
  if (report.kind === 'missing') {
    const text = `\n✖ ${report.word} "${table}" not found in ${env.toUpperCase()}.\n`;
    return { lines: [{ text, err: true }], failed: true };
  }
  return { lines: [json({ status: report.result.status, tables: report.tables })], failed: false };
}

/** JSON text of `db diff`. */
export async function dbDiffJson(targetDir: string, target: 'prod' | 'contract'): Promise<ReportText> {
  const report = await diffReport(targetDir, target);
  if (report.kind === 'ok') return { lines: [json(report.diff)], failed: false };
  if (report.env === 'dev') {
    return { lines: [{ text: `\n✖ Dev database unavailable: ${report.error}\n`, err: true }], failed: true };
  }
  const tip = '  Tip: use --target contract to compare Dev against .ai/db_schema.json instead.\n';
  const lines = [{ text: `\n✖ Prod database unavailable: ${report.error}`, err: true }, { text: tip }];
  return { lines, failed: true };
}
