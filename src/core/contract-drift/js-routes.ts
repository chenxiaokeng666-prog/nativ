// Static route extraction for one JS/TS file: Express, Fastify, Hono, Koa router and NestJS decorators.
import type { CodeRoute } from './types.js';
import { blankComments, lineAt, readArgs, stringValue, escapeRegExp } from './source-text.js';
import { normalizeMethod } from './route-path.js';

type Framework = CodeRoute['framework'];

export interface RawRoute {
  method: string;
  path: string;
  line: number;
  framework: Framework;
  receiver: string;
}

/** A mount found in a file: a local receiver or another file gets `prefix` in front of its routes. */
export interface RawMount {
  /** null when the prefix is an expression the scan cannot resolve. */
  prefix: string | null;
  receiver: string;
  local?: string;
  spec?: string;
}

export interface FileScan {
  routes: RawRoute[];
  mounts: RawMount[];
  receiverPrefix: Map<string, string>;
  /** Local receivers mounted under a prefix the scan could not resolve. */
  unknownPrefix: Set<string>;
  imports: Map<string, string>;
  nestGlobalPrefix?: string;
}

const SERVER_MODULE = new RegExp('^(?:express|fastify|hono|koa|@koa/router|koa-router|polka|restify|fastify-plugin)$'
  + '|^(?:@nestjs|@hono|@fastify|hono)/');
const CLIENT_MODULE = new RegExp('^(?:axios|ky|got|ofetch|node-fetch|superagent|supertest|undici|redaxios'
  + '|cross-fetch)(?:/|$)');
const SERVER_INIT = new RegExp('^(?:await\\s+)?(?:express\\s*\\(|express\\.Router\\s*\\(|Router\\s*\\('
  + '|new\\s+(?:Hono|OpenAPIHono|Router|KoaRouter)\\b|(?:Fastify|fastify)\\s*\\(|polka\\s*\\(|restify\\.createServer)');
const CLIENT_INIT = new RegExp('^(?:await\\s+)?(?:(?:axios|ky|got|ofetch)\\s*\\.\\s*(?:create|extend)\\b'
  + '|create(?:Api|Http|Fetch)?Client\\b|new\\s+[\\w$]*Client\\b|(?:request|supertest)\\s*\\()');
const NOT_SERVERS = new Set([
  'req', 'res', 'ctx', 'c', 'headers', 'map', 'cache', 'searchParams', 'cookies', 'params', 'query', 'body',
  'redis', 'store', 'storage', 'localStorage', 'sessionStorage', 'axios', 'http', 'https', 'fetch', 'client',
  'this', 'window', 'document', 'url', 'URL', 'Reflect', 'Object', 'Map', 'WeakMap', 'process',
]);
const VERB_CALL = /\b([A-Za-z_$][\w$]*)\s*\.\s*(get|post|put|patch|delete|del|all)\s*\(/g;
const MOUNT_CALL = /\b([A-Za-z_$][\w$]*)\s*\.\s*(use|route|register)\s*\(/g;
const QUICK_FILTER = /\.\s*(?:get|post|put|patch|delete|del|all|route|use|register)\s*\(|@Controller|setGlobalPrefix/;
const CHAIN_VERB = /^\s*\.\s*(get|post|put|patch|delete|del|all)\s*\(/;

function importsOf(text: string): { imports: Map<string, string>; specs: string[] } {
  const imports = new Map<string, string>();
  const specs: string[] = [];
  const named = (list: string, spec: string, sep: RegExp) => {
    for (const part of list.split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(sep).pop()?.trim();
      if (name && /^[\w$]+$/.test(name)) imports.set(name, spec);
    }
  };
  for (const m of text.matchAll(/\bimport\s+(?:type\s+)?([^'"`;]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
    specs.push(m[2]);
    const clause = m[1];
    const star = /\*\s*as\s+([\w$]+)/.exec(clause);
    if (star) imports.set(star[1], m[2]);
    const def = /^([\w$]+)/.exec(clause);
    if (def && def[1] !== 'type') imports.set(def[1], m[2]);
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) named(braces[1], m[2], /\s+as\s+/);
  }
  for (const m of text.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) specs.push(m[1]);
  for (const m of text.matchAll(/(?:const|let|var)\s+([\w$]+|\{[^}]*\})\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    specs.push(m[2]);
    if (m[1].startsWith('{')) named(m[1].slice(1, -1), m[2], /\s*:\s*/);
    else imports.set(m[1], m[2]);
  }
  return { imports, specs };
}

function bindingsOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /(?:const|let|var)\s+([\w$]+)\s*(?::\s*[\w$.<>, ]+)?\s*=\s*([^;\n]{0,200})/g;
  for (const m of text.matchAll(re)) if (!out.has(m[1])) out.set(m[1], m[2].trim());
  return out;
}

function frameworkOf(spec: string | undefined, init?: string): Framework {
  const s = `${spec ?? ''} ${init ?? ''}`;
  if (/hono/i.test(s)) return 'hono';
  if (/fastify/i.test(s)) return 'fastify';
  if (/koa|new\s+Router\b/i.test(s)) return 'koa';
  return 'express';
}

function initPrefix(init: string): string {
  const base = /\.basePath\s*\(\s*['"]([^'"]+)['"]/.exec(init);
  if (base) return base[1];
  const koa = /new\s+(?:Router|KoaRouter)\s*\(\s*\{[^}]*\bprefix\s*:\s*['"]([^'"]+)['"]/.exec(init);
  return koa ? koa[1] : '';
}

/** A route handler call has a handler after the path: not only an options object or a data value. */
function looksLikeHandler(args: string[]): boolean {
  if (args.length < 2) return false;
  const last = args[args.length - 1];
  return !!last && !/^[{'"`\d[]/.test(last);
}

export function scanJsFile(raw: string): FileScan | null {
  if (!QUICK_FILTER.test(raw)) return null;
  const text = blankComments(raw);
  const { imports, specs } = importsOf(text);
  const bindings = bindingsOf(text);
  const pathArg = pathResolver(bindings);
  const serverSpec = specs.find((s) => SERVER_MODULE.test(s));
  const clientImport = specs.some((s) => CLIENT_MODULE.test(s));
  const nestOnly = !!serverSpec && specs.filter((s) => SERVER_MODULE.test(s)).every((s) => s.startsWith('@nestjs/'));
  const paramCache = new Map<string, boolean>();
  const isParam = (name: string) => {
    if (!paramCache.has(name)) {
      const n = escapeRegExp(name);
      const re = new RegExp(`(?:function\\b[^(]*\\(|\\()\\s*[^()]*\\b${n}\\b[^()]*\\)\\s*(?::\\s*[^={]+)?(?:=>|\\{)`);
      paramCache.set(name, re.test(text));
    }
    return paramCache.get(name)!;
  };
  const kindCache = new Map<string, Framework | null>();
  const receiverKind = (name: string): Framework | null => {
    if (kindCache.has(name)) return kindCache.get(name)!;
    let kind: Framework | null = null;
    const init = bindings.get(name);
    const spec = imports.get(name);
    if (init !== undefined && CLIENT_INIT.test(init)) kind = null;
    else if (init !== undefined && SERVER_INIT.test(init)) kind = frameworkOf(serverSpec, init);
    else if (spec && CLIENT_MODULE.test(spec)) kind = null;
    else if (NOT_SERVERS.has(name)) kind = null;
    else if (serverSpec) kind = frameworkOf(serverSpec);
    else if (!clientImport && isParam(name)) kind = frameworkOf(name);
    kindCache.set(name, kind);
    return kind;
  };

  const receiverPrefix = new Map<string, string>();
  for (const [name, init] of bindings) {
    if (SERVER_INIT.test(init)) {
      const p = initPrefix(init);
      if (p) receiverPrefix.set(name, p);
    }
  }

  const routes: RawRoute[] = [];
  const push = (verb: string, p: string, index: number, receiver: string, fw: Framework) => {
    const method = normalizeMethod(verb);
    if (!method || !p.startsWith('/')) return;
    routes.push({ method, path: p, line: lineAt(text, index), framework: fw, receiver });
  };
  for (const m of nestOnly ? [] : text.matchAll(VERB_CALL)) {
    const fw = receiverKind(m[1]);
    if (!fw) continue;
    const open = m.index! + m[0].length - 1;
    const { args } = readArgs(text, open);
    const p = pathArg(args[0]);
    if (p !== null && looksLikeHandler(args)) push(m[2], p, m.index!, m[1], fw);
  }

  const mounts: RawMount[] = [];
  for (const m of nestOnly ? [] : text.matchAll(MOUNT_CALL)) {
    const fw = receiverKind(m[1]);
    if (!fw) continue;
    const open = m.index! + m[0].length - 1;
    const { args, end } = readArgs(text, open);
    const first = pathArg(args[0]);
    const add = (prefix: string | null, target: string) => addMount(mounts, m[1], prefix, target, bindings, imports);
    if (m[2] === 'route' && args.length === 1 && first?.startsWith('/')) {
      readRouteChain(text, end, first, m.index!, m[1], fw, push);
    } else if (m[2] === 'route' && args.length === 1 && args[0].startsWith('{')) {
      readFastifyRoute(args[0], m.index!, m[1], push, pathArg);
    } else if ((m[2] === 'use' || m[2] === 'route') && first !== null && first.startsWith('/')) {
      for (const target of args.slice(1)) add(first, target);
    } else if (m[2] === 'use' && args.length > 0 && isMountTarget(args[0], bindings, imports)) {
      for (const target of args) add('', target);
    } else if (m[2] === 'use' && args.length > 1 && /^[\w$.`]/.test(args[0]) && !/\)$/.test(args[0])) {
      for (const target of args.slice(1)) add(null, target); // prefix from config or env
    } else if (m[2] === 'register' && args.length >= 1) {
      const value = /\bprefix\s*:\s*([^,}]+)/.exec(args[1] ?? '')?.[1];
      add(value === undefined ? '' : pathArg(value), args[0]);
    }
  }

  const nest = scanNest(text, routes);
  const unknownPrefix = new Set(mounts.filter((m) => m.local && m.prefix === null).map((m) => m.local!));
  return { routes, mounts, receiverPrefix, unknownPrefix, imports, nestGlobalPrefix: nest };
}

/** Resolves a path argument: string literals, string constants, templates and `+` joins of those. */
function pathResolver(bindings: Map<string, string>): (arg: string | undefined) => string | null {
  const constants = new Map<string, string>();
  for (const [name, init] of bindings) {
    const v = /^(['"])([^'"]*)\1$/.exec(init.replace(/;$/, '').trim());
    if (v) constants.set(name, v[2]);
  }
  const one = (arg: string): string | null => {
    const t = arg.trim();
    if (/^[\w$]+$/.test(t)) return constants.get(t) ?? null;
    const tpl = /^`([^`]*)`$/.exec(t);
    if (tpl) {
      let known = true;
      const out = tpl[1].replace(/\$\{\s*([^}]*?)\s*\}/g, (_, n: string, at: number) => {
        const c = constants.get(n);
        if (c !== undefined) return c;
        if (at === 0) known = false; // a leading unknown part hides the real prefix
        return '{param}';
      });
      return known ? out : null;
    }
    return stringValue(t);
  };
  return (arg) => {
    if (!arg) return null;
    const parts = arg.split(/\s\+\s/);
    const values = parts.map(one);
    return values.every((v) => v !== null) ? values.join('') : null;
  };
}

/** True when a `use()` argument is a router or sub-app, not a path prefix. */
function isMountTarget(arg: string, bindings: Map<string, string>, imports: Map<string, string>): boolean {
  const t = arg.trim();
  if (/^(?:await\s+)?(?:require|import)\s*\(/.test(t) || /\)$/.test(t)) return true;
  const id = /^([\w$]+)(?:\s*\.\s*routes\s*\(\s*\))?$/.exec(t)?.[1];
  if (!id) return false;
  return imports.has(id) || SERVER_INIT.test(bindings.get(id) ?? '');
}

function readRouteChain(
  text: string, from: number, p: string, index: number, receiver: string, fw: Framework,
  push: (verb: string, p: string, index: number, receiver: string, fw: Framework) => void,
): void {
  let at = from;
  for (let guard = 0; guard < 10; guard++) {
    const m = CHAIN_VERB.exec(text.slice(at, at + 200));
    if (!m) return;
    const open = at + m[0].length - 1;
    push(m[1], p, index, receiver, fw);
    at = readArgs(text, open).end;
  }
}

function readFastifyRoute(
  obj: string, index: number, receiver: string,
  push: (verb: string, p: string, index: number, receiver: string, fw: Framework) => void,
  pathArg: (arg: string | undefined) => string | null,
): void {
  const url = pathArg(/\b(?:url|path)\s*:\s*([^,}\n]+)/.exec(obj)?.[1]);
  const method = /\bmethod\s*:\s*(\[[^\]]*\]|['"`]\w+['"`])/.exec(obj)?.[1];
  if (!url || !method) return;
  for (const v of method.match(/\w+/g) ?? []) push(v, url, index, receiver, 'fastify');
}

function addMount(
  mounts: RawMount[], receiver: string, prefix: string | null, target: string,
  bindings: Map<string, string>, imports: Map<string, string>,
): void {
  const t = target.trim();
  const req = /^(?:await\s+)?(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/.exec(t);
  if (req) {
    mounts.push({ prefix, receiver, spec: req[1] });
    return;
  }
  const id = /^([\w$]+)(?:\s*\.\s*routes\s*\(\s*\))?$/.exec(t)?.[1];
  if (!id) return;
  if (imports.has(id)) mounts.push({ prefix, receiver, spec: imports.get(id) });
  else if (bindings.has(id)) mounts.push({ prefix, receiver, local: id });
}

function decoratorPath(args: string[]): string | null {
  if (!args.length || !args[0]) return '';
  const s = stringValue(args[0]);
  if (s !== null) return s;
  return /\bpath\s*:\s*['"`]([^'"`]*)['"`]/.exec(args[0])?.[1] ?? null;
}

function scanNest(text: string, routes: RawRoute[]): string | undefined {
  const global = /\bsetGlobalPrefix\s*\(\s*['"`]([^'"`]+)['"`]/.exec(text)?.[1];
  if (!text.includes('@Controller')) return global;
  const controllers: { index: number; prefix: string }[] = [];
  for (const m of text.matchAll(/@Controller\s*\(/g)) {
    const p = decoratorPath(readArgs(text, m.index! + m[0].length - 1).args);
    if (p !== null) controllers.push({ index: m.index!, prefix: p });
  }
  for (const m of text.matchAll(/@(Get|Post|Put|Patch|Delete|All)\s*\(/g)) {
    const owner = controllers.filter((c) => c.index < m.index!).pop();
    const p = decoratorPath(readArgs(text, m.index! + m[0].length - 1).args);
    const method = normalizeMethod(m[1]);
    if (!owner || p === null || !method) continue;
    const full = `/${owner.prefix}/${p}`;
    routes.push({ method, path: full, line: lineAt(text, m.index!), framework: 'nest', receiver: '@nest' });
  }
  return global;
}
