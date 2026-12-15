// Tool name maps per CLI, from docs/provider-clis.md. Add a CLI by adding a map.
export type HookTool =
  | 'read'
  | 'write'
  | 'edit'
  | 'bash'
  | 'web-search'
  | 'web-fetch'
  | 'spawn'
  | 'other';

const CLAUDE_TOOLS: Record<string, HookTool> = {
  Read: 'read',
  Write: 'write',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Bash: 'bash',
  PowerShell: 'bash',
  WebSearch: 'web-search',
  WebFetch: 'web-fetch',
  Agent: 'spawn',
  Task: 'spawn',
};

const GEMINI_TOOLS: Record<string, HookTool> = {
  read_file: 'read',
  read_many_files: 'read',
  write_file: 'write',
  replace: 'edit',
  run_shell_command: 'bash',
  google_web_search: 'web-search',
  web_fetch: 'web-fetch',
};

const CODEX_TOOLS: Record<string, HookTool> = {
  apply_patch: 'edit',
  Edit: 'edit',
  Write: 'write',
  Bash: 'bash',
  exec_command: 'bash',
  shell: 'bash',
  spawn_agent: 'spawn',
  Agent: 'spawn',
};

const ANTIGRAVITY_TOOLS: Record<string, HookTool> = {
  write_to_file: 'write',
  write_file: 'write',
  replace_file_content: 'edit',
  multi_replace_file_content: 'edit',
  run_command: 'bash',
  search_web: 'web-search',
  read_url_content: 'web-fetch',
};

// Cursor (docs/provider-clis.md#cursor): Write covers creating and editing files, Delete removes one.
const CURSOR_TOOLS: Record<string, HookTool> = {
  Write: 'write',
  Delete: 'write',
  Read: 'read',
  Shell: 'bash',
  Task: 'spawn',
  WebFetch: 'web-fetch',
  WebSearch: 'web-search',
};

// OpenCode 1.19 built-in tool ids (docs/provider-clis.md#opencode); its shell keeps the id bash.
const OPENCODE_TOOLS: Record<string, HookTool> = {
  write: 'write',
  edit: 'edit',
  apply_patch: 'edit',
  read: 'read',
  bash: 'bash',
  task: 'spawn',
  webfetch: 'web-fetch',
  websearch: 'web-search',
};

export const TOOL_MAPS: Record<string, Record<string, HookTool>> = {
  claude: CLAUDE_TOOLS,
  gemini: GEMINI_TOOLS,
  codex: CODEX_TOOLS,
  antigravity: ANTIGRAVITY_TOOLS,
  cursor: CURSOR_TOOLS,
  opencode: OPENCODE_TOOLS,
};

export function mapToolName(dialect: string, rawTool: string): HookTool {
  const map = TOOL_MAPS[dialect];
  if (!map) return 'other';
  return map[rawTool] ?? 'other';
}
