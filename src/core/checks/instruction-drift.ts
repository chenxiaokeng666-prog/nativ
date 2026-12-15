// Instruction-file drift: other tools' rule files (Cursor, Copilot, Windsurf, Cline, Roo, Kiro, Warp, ...)
// that contradict AGENTS.md, carry a drifted copy of it, or never point at it. Read-only: it never edits them.
import fs from 'node:fs';
import path from 'node:path';
import { HUMAN_ONLY_COMMANDS } from '../../modules/state/index.js';

export type InstructionKind = 'contradiction' | 'stale-copy' | 'duplicate' | 'no-pointer';

export interface InstructionFinding {
  file: string;
  line?: number;
  kind: InstructionKind;
  /** Which nativ rule a contradiction breaks. */
  rule?: string;
  severity: 'warn' | 'info';
  message: string;
  /** The offending line, trimmed and cut to 160 characters. */
  text?: string;
}

export interface InstructionReport {
  /** Rule files found, project-relative. */
  files: Array<{ file: string; tool: string }>;
  findings: InstructionFinding[];
}

interface Source { tool: string; file?: string; dir?: string; ext?: RegExp }

/** Where each tool keeps project rules. Single files and folders of rule files. */
export const INSTRUCTION_SOURCES: readonly Source[] = [
  { tool: 'Claude Code', file: 'CLAUDE.md' },
  { tool: 'Gemini CLI / Antigravity', file: 'GEMINI.md' },
  { tool: 'Warp', file: 'WARP.md' },
  { tool: 'Cursor', file: '.cursorrules' },
  { tool: 'Cursor', dir: '.cursor/rules', ext: /\.mdc?$/ },
  { tool: 'GitHub Copilot', file: '.github/copilot-instructions.md' },
  { tool: 'GitHub Copilot', dir: '.github/instructions', ext: /\.md$/ },
  { tool: 'Windsurf', file: '.windsurfrules' },
  { tool: 'Windsurf', dir: '.windsurf/rules', ext: /\.md$/ },
  { tool: 'Cline', file: '.clinerules' },
  { tool: 'Cline', dir: '.clinerules', ext: /\.md$/ },
  { tool: 'Roo Code', file: '.roorules' },
  { tool: 'Roo Code', dir: '.roo/rules', ext: /\.md$/ },
  { tool: 'Kiro', dir: '.kiro/steering', ext: /\.md$/ },
  { tool: 'Junie', file: '.junie/guidelines.md' },
  { tool: 'Aider', file: 'CONVENTIONS.md' },
  { tool: 'Zed', file: '.rules' },
];

const MANAGED_STAMP = '<!-- nativ:managed sha256=';
const MAX_FILES_PER_DIR = 200;
const MAX_FILE_BYTES = 256 * 1024;

// A line that says not to do the thing does not contradict a rule against it.
const NEGATED = /\b(?:never|don'?t|do not|must not|mustn'?t|should not|shouldn'?t|avoid|no longer|forbidden|not allowed|only the architect|refuse|only (?:through|via|with) (?:the )?`?nativ)\b/i;

interface Rule { id: string; test: (line: string) => boolean; why: string }

const EDIT_VERB = /\b(?:edit|update|modify|change|rewrite|overwrite|write to|add (?:a |an )?(?:field|column|route|endpoint) to)\b/i;
const CONTRACT = /(?:\.ai\/|\b(?:db_schema|api_contracts|master_plan)\.json\b|\bui_specs\.md\b)/i;
const HUMAN_ONLY = new RegExp(`\\bnativ (?:${HUMAN_ONLY_COMMANDS.map((c) => c.replace(/\s+/g, '\\s+')).join('|')})\\b`, 'i');

const RULES: readonly Rule[] = [
  {
    id: 'contracts',
    test: (l) => CONTRACT.test(l) && EDIT_VERB.test(l),
    why: 'tells agents to edit nativ\'s contracts or plan; only the architect changes .ai/, through nativ',
  },
  {
    id: 'verification',
    test: (l) => /--no-verify\b/.test(l)
      || /\b(?:skip|disable|bypass|comment out|delete|remove)\b[^.]{0,30}\b(?:tests?|checks?|verification|test suites?)\b/i.test(l),
    why: 'tells agents to skip or weaken checks; nativ\'s gate runs every task\'s check',
  },
  {
    id: 'secrets',
    test: (l) => (/\b(?:read|cat|print|open|load|show|echo|copy)\b/i.test(l) && /(?:^|[\s`'"/])\.env(?!\.example)\b/i.test(l))
      || /\bpaste\b[^.]{0,30}\b(?:api key|token|password|connection string|secret)\b/i.test(l),
    why: 'tells agents to read or handle secrets; nativ keeps .env and keys away from agents',
  },
  {
    id: 'human-only',
    test: (l) => HUMAN_ONLY.test(l),
    why: 'tells agents to run a nativ command only a person may run',
  },
  {
    id: 'scope',
    test: (l) => /\b(?:edit|change|modify|touch|refactor)\b[^.]{0,20}\b(?:any|all|whatever)\s+files?\b/i.test(l)
      || /\boutside (?:the |your )?(?:task|scope|target files)\b/i.test(l) && /\b(?:may|can|feel free|allowed)\b/i.test(l),
    why: 'lifts the task scope; nativ limits each task to its target files',
  },
];

function walk(root: string, dir: string, ext: RegExp, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES_PER_DIR) return;
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(root, rel, ext, out);
    else if (e.isFile() && ext.test(e.name)) out.push(rel);
  }
}

/** Rule files present in the project, project-relative with forward slashes. */
export function findInstructionFiles(root: string): Array<{ file: string; tool: string }> {
  const out: Array<{ file: string; tool: string }> = [];
  const seen = new Set<string>();
  for (const s of INSTRUCTION_SOURCES) {
    const files: string[] = [];
    if (s.file) {
      try {
        if (fs.statSync(path.join(root, s.file)).isFile()) files.push(s.file);
      } catch {
        // Not there.
      }
    }
    if (s.dir && s.ext) walk(root, s.dir, s.ext, files);
    for (const f of files) {
      if (seen.has(f)) continue;
      seen.add(f);
      out.push({ file: f, tool: s.tool });
    }
  }
  return out;
}

const norm = (l: string) => l.trim().replace(/\s+/g, ' ').toLowerCase();

/** Lines worth comparing: not blank, not a bare heading marker or fence, at least 20 characters. */
function significant(text: string): string[] {
  return text.split(/\r?\n/).map(norm).filter((l) => l.length >= 20 && !/^(?:#+|```|---|\|[-: |]+\|)$/.test(l));
}

function readCapped(file: string): string | null {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(MAX_FILE_BYTES);
      const n = fs.readSync(fd, buf, 0, MAX_FILE_BYTES, 0);
      return buf.subarray(0, n).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function copyFinding(file: string, text: string, agents: string[]): InstructionFinding | null {
  const mine = significant(text);
  if (mine.length < 6 || !agents.length) return null;
  const agentSet = new Set(agents);
  const shared = mine.filter((l) => agentSet.has(l)).length;
  if (shared / mine.length < 0.5) return null;
  const mineSet = new Set(mine);
  const missing = agents.filter((l) => !mineSet.has(l)).length;
  if (missing === 0 && shared === mine.length) {
    return {
      file, kind: 'duplicate', severity: 'info',
      message: 'is a copy of AGENTS.md. A one-line pointer to AGENTS.md keeps it from drifting later.',
    };
  }
  const pct = Math.round((shared / mine.length) * 100);
  return {
    file, kind: 'stale-copy', severity: 'warn',
    message: `is mostly a copy of AGENTS.md (${pct}% of its lines) but differs from it now: ${missing} AGENTS.md `
      + `line${missing === 1 ? ' is' : 's are'} missing. Replace the copy with a pointer to AGENTS.md.`,
  };
}

/** Checks every rule file against AGENTS.md. Files nativ manages (stamped) are skipped. */
export function checkInstructionDrift(root: string): InstructionReport {
  const files = findInstructionFiles(root);
  const agentsText = readCapped(path.join(root, 'AGENTS.md'));
  const agents = agentsText ? significant(agentsText) : [];
  const agentLines = new Set(agents);
  const findings: InstructionFinding[] = [];
  const checked: InstructionReport['files'] = [];
  for (const { file, tool } of files) {
    const text = readCapped(path.join(root, file));
    if (text === null || text.includes(MANAGED_STAMP)) continue;
    checked.push({ file, tool });
    const copy = copyFinding(file, text, agents);
    if (copy) findings.push(copy);
    text.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      // AGENTS.md's own lines state nativ's rules; a copy of one is never a contradiction.
      if (!line || NEGATED.test(line) || agentLines.has(norm(line))) return;
      for (const rule of RULES) {
        if (!rule.test(line)) continue;
        findings.push({
          file, line: i + 1, kind: 'contradiction', rule: rule.id, severity: 'warn',
          message: `${rule.why}.`, text: line.slice(0, 160),
        });
        break;
      }
    });
    if (agentsText && !copy && !/\bAGENTS\.md\b/.test(text)) {
      findings.push({
        file, kind: 'no-pointer', severity: 'info',
        message: `does not mention AGENTS.md. If ${tool} does not read AGENTS.md itself, its agents never see nativ's rules.`,
      });
    }
  }
  return { files: checked, findings };
}

/** Plain lines for the CLI and the MCP-free doctor summary. */
export function instructionReportLines(report: InstructionReport): string[] {
  if (!report.files.length) return ['No other tools\' rule files found; AGENTS.md is the only instruction file.'];
  const lines = [`Checked ${report.files.length} rule file${report.files.length === 1 ? '' : 's'} against AGENTS.md.`];
  if (!report.findings.length) return [...lines, 'No drift: nothing contradicts AGENTS.md.'];
  for (const f of report.findings) {
    const where = f.line ? `${f.file}:${f.line}` : f.file;
    const tag = f.severity === 'warn' ? 'warn' : 'info';
    lines.push(`${tag}  ${where} ${f.message}`);
    if (f.text) lines.push(`      > ${f.text}`);
  }
  return lines;
}
