import {
  acpPromptUsage,
  acpTextFailure,
  acpToolPolicy,
  recordSchema,
  type AcpHooks,
} from '@hearsay-tools/squawk/plugin/acp';
import { Children } from './children.ts';
import { form } from '../shared/forms.ts';
import { toolName } from './policy.ts';

type Frame = Record<string, unknown>;
const meta = (update: Frame) => recordSchema.safeParse(update._meta).data ?? {};
const field = (update: Frame, key: string) => meta(update)[`cognition.ai/${key}`];
function nativeName(call: Frame) {
  const name = field(call, 'inferenceToolName');
  return typeof name === 'string' ? name : '';
}
export function isChild(metadata: Frame) {
  const context = metadata['cognition.ai/subagent_context'];
  return context !== undefined && recordSchema.safeParse(context).data?.parentAgentId !== 'root';
}
function tool(call: Frame) {
  const name = nativeName(call);
  return name ? { name: toolName(name), input: call.rawInput } : {};
}
export const toolPolicy = acpToolPolicy({
  nativeName,
  tool,
  mcpTool(call) {
    const match = /^mcp__(.+?)__(.+)$/.exec(nativeName(call));
    return match ? { server: match[1]!, tool: match[2]! } : undefined;
  },
});

export function wire(): AcpHooks {
  const children = new Children();
  const seen = new Set<string>();
  return {
    clientCapabilities: { _meta: { 'cognition.ai/subagentSupport': true } },
    allowToolCall(call, request) {
      const name = nativeName(call);
      if (!name || (nativeName(request.toolCall) && nativeName(request.toolCall) !== name)) return false;
      return !name.startsWith('mcp__squawk__') || (!isChild(meta(call)) && !isChild(meta(request.toolCall)));
    },
    elicitationAsk: (params) => form(params, field(params, 'allowOther') === true),
    normalizeTool(update) {
      const parentItemId = children.parent(field(update, 'subagent_context'));
      return { ...tool(update), ...(parentItemId ? { parentItemId } : {}) };
    },
    filterUpdate(update) {
      if (nativeName(update) === 'run_subagent' && update.sessionUpdate === 'tool_call')
        children.launch(update.toolCallId, update.rawInput);
      if (field(update, 'subagent_started')) {
        children.start(field(update, 'subagent_started'));
        return false;
      }
      if (field(update, 'subagent_completed')) {
        children.complete(field(update, 'subagent_completed'));
        return false;
      }
      if (update.sessionUpdate === 'usage_update') return field(update, 'subagent_context') === undefined;
      return (
        !isChild(meta(update)) ||
        !['agent_message_chunk', 'agent_thought_chunk'].includes(String(update.sessionUpdate))
      );
    },
    normalizeUsage(usage, result) {
      const parsed = acpPromptUsage(usage);
      const id = field(result, 'userMessageId');
      if (parsed && typeof id === 'string' && id) {
        if (seen.has(id)) return undefined;
        seen.add(id);
      }
      return parsed;
    },
    hookItem(update) {
      if (field(update, 'eventType') !== 'hook_execution') return;
      const blocked = field(update, 'decision') === 'block';
      const duration = field(update, 'durationMs');
      const code = field(update, 'exitCode');
      return {
        kind: 'hook',
        id: String(update.toolCallId),
        event: field(update, 'phase') === 'pre_tool' ? 'PreToolUse' : 'Hook',
        status: blocked ? 'blocked' : update.status === 'failed' ? 'failed' : 'completed',
        entries: [],
        ...(typeof duration === 'number' ? { durationMs: duration } : {}),
        ...(typeof code === 'number' ? { exitCode: code } : {}),
      };
    },
    updateError: acpTextFailure(/^Unknown command: \//),
    notification: (method) => method === '_cognition.ai/agent_stopped',
  };
}
