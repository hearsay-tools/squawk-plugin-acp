// Also imported by the out-of-process hook. Keep this module free of host dependencies.
import type { ToolGrant } from '@hearsay-tools/squawk/plugin';

const tools = new Map(
  Object.entries({
    read: 'Read',
    notebook_read: 'Read',
    grep: 'Grep',
    glob: 'Glob',
    edit: 'Edit',
    notebook_edit: 'Edit',
    write: 'Write',
    exec: 'Bash',
    run_subagent: 'Agent',
    read_subagent: 'Agent',
    ask_user_question: 'AskUserQuestion',
    skill: 'Skill',
    webfetch: 'WebFetch',
    todo_write: 'TodoWrite',
  }),
);
export const toolName = (native: string) => tools.get(native) ?? native;
export const nativeTools = [
  ...tools.keys(),
  'apply_patch',
  'get_output',
  'write_to_process',
  'kill_shell',
  'mcp_list_servers',
  'mcp_list_tools',
  'mcp_call_tool',
  'mcp_read_resource',
  'request_scope',
  'exit_plan_mode',
];

export interface Policy {
  grant: ToolGrant;
  // The hook does not identify children. Never give one the parent's bridge.
  bridge?: string[];
}

export function permits({ grant, bridge }: Policy, tool: string): boolean {
  if (!tool) return false;
  if (bridge) {
    if (tool === 'run_subagent' || tool === 'read_subagent' || tool === 'mcp_call_tool') return false;
    if (tool.startsWith('mcp__squawk__')) return bridge.includes(tool);
    if (tool === 'mcp_list_tools' || tool === 'mcp_list_servers') return true;
  }
  if (tool === 'write_to_process' && grant.bashAllowlist?.length) return false;
  if (grant.kind === 'unset') return true;
  if (tool === 'apply_patch') return grant.tools.includes('Edit') && grant.tools.includes('Write');
  if (['get_output', 'write_to_process', 'kill_shell'].includes(tool)) return grant.tools.includes('Bash');
  return grant.tools.includes(tool) || grant.tools.includes(toolName(tool));
}

export function beforeTool(policy: Policy, tool: unknown, input: unknown): boolean {
  if (typeof tool !== 'string' || !permits(policy, tool)) return false;
  const prefixes = policy.grant.bashAllowlist;
  if (tool !== 'exec' || !prefixes?.length) return true;
  const command = (input as { command?: unknown } | null)?.command;
  return (
    typeof command === 'string' &&
    !/[;&|`$<>\\\n\r]/.test(command) &&
    prefixes.some((prefix) => !!prefix.trim() && (command === prefix || command.startsWith(`${prefix} `)))
  );
}
