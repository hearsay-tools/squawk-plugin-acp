import type { AgentRunSpec, ToolGrant } from '@hearsay-tools/squawk/plugin';
import { squawkToolNames, unknownToolGrant } from '@hearsay-tools/squawk/plugin/runtime';
import { acpToolPolicy, recordSchema } from '@hearsay-tools/squawk/plugin/acp';

// Neither native delegation nor a generic MCP dispatcher can enforce a parent's grant.
const names = new Map(
  Object.entries({
    view: 'Read',
    grep: 'Grep',
    glob: 'Glob',
    edit: 'Edit',
    create: 'Write',
    bash: 'Bash',
    ask_user: 'AskUserQuestion',
    skill: 'Skill',
  }),
);
function permitted(grant: ToolGrant) {
  switch (grant.kind) {
    case 'unset':
      return [...names.keys()];
    case 'explicit':
    case 'inherited':
    case 'step-default':
      return [...names]
        .filter(([id, name]) => grant.tools.includes(name) || grant.tools.includes(id))
        .map(([id]) => id);
    default:
      return unknownToolGrant(grant);
  }
}
export function launchTools(spec: AgentRunSpec) {
  const tools = permitted(spec.toolGrant);
  if (spec.toolGrant.bashAllowlist?.length && tools.includes('bash'))
    throw new Error('Copilot cannot enforce shell prefixes on calls without approval.');
  if (!tools.length) throw new Error('Copilot cannot safely launch with no supported tools.');
  if (spec.squawkTools) {
    const bridge = squawkToolNames(spec.env ?? {});
    if (bridge.some((name) => !/^[a-zA-Z0-9_]+$/.test(name)))
      throw new Error('Unsupported Copilot MCP tool name.');
    if (bridge.length) tools.push('tool_search_tool', ...bridge.map((name) => `squawk-${name}`));
  }
  return tools;
}

type Frame = Record<string, unknown>;
export const input = (call: Frame) => recordSchema.safeParse(call.rawInput).data;
export function nativeName(call: Frame) {
  const args = input(call);
  if (!args) return '';
  switch (call.kind) {
    case 'execute':
      return typeof args.command === 'string' ? 'bash' : '';
    case 'read':
      return typeof args.path === 'string' ? 'view' : '';
    case 'edit':
      return typeof args.file_text === 'string' ? 'create' : 'edit';
    case 'search':
      return typeof args.pattern === 'string' ? 'grep' : '';
    case 'other': {
      if (call.title === 'ask_user') return 'ask_user';
      if (typeof call.title === 'string' && /^squawk-[a-zA-Z0-9_]+$/.test(call.title)) return call.title;
      if (typeof args.skill === 'string') return 'skill';
    }
  }
  return '';
}
export function tool(call: Frame) {
  const id = nativeName(call);
  return id ? { name: names.get(id) ?? id.slice('squawk-'.length), input: call.rawInput } : {};
}
export const toolPolicy = acpToolPolicy({
  nativeName,
  tool,
  mcpTool(call) {
    const id = nativeName(call);
    return id.startsWith('squawk-') ? { server: 'squawk', tool: id.slice('squawk-'.length) } : undefined;
  },
});
