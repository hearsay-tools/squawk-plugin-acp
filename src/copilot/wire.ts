import { acpPromptUsage, recordSchema, type AcpHooks } from '@hearsay-tools/squawk/plugin/acp';
import { copilotForm } from './forms.ts';
import { input, nativeName, tool } from './policy.ts';

type Frame = Record<string, unknown>;
function child(frame: Frame) {
  const meta = recordSchema.safeParse(frame._meta).data?.['github.com/copilot'];
  return meta !== undefined && recordSchema.safeParse(meta).data?.agentId !== undefined;
}

// The permission repeats the exact command but replaces the description with an
// executable list. Project only simple commands into that shape before the kit
// compares inputs. Never reconstruct or change the command itself.
function correlateShell(call: Frame) {
  const args = input(call);
  if (call.kind !== 'execute' || typeof args?.command !== 'string') return;
  const command = args.command;
  if (Object.keys(args).some((key) => !['command', 'description'].includes(key))) return;
  const first = /^([\w./-]+)(?:\s|$)/.exec(command)?.[1];
  if (!first || /[;&|`$<>\\\n\r]/.test(command)) return;
  call.rawInput = { command, commands: [first] };
  return true;
}

export function wire(tools: readonly string[]): AcpHooks {
  let previous: ReturnType<typeof acpPromptUsage>;
  const seen = new Set<string>();
  const blocked = new Set<string>();
  const questions = new Set<string>();
  return {
    filterUpdate(update) {
      const id = update.toolCallId;
      if (typeof id === 'string') {
        if (child(update)) blocked.add(id);
        if (update.sessionUpdate === 'tool_call') {
          if (seen.has(id)) blocked.add(id);
          seen.add(id);
          if (update.kind === 'execute' && !correlateShell(update)) blocked.add(id);
          if (nativeName(update) === 'ask_user') questions.add(id);
        }
        if (update.status === 'completed' || update.status === 'failed') questions.delete(id);
      }
      return (
        !child(update) ||
        !['agent_message_chunk', 'agent_thought_chunk'].includes(String(update.sessionUpdate))
      );
    },
    normalizeTool: tool,
    allowToolCall(call, request) {
      const id = nativeName(call);
      const patch = request.toolCall;
      if (
        !tools.includes(id) ||
        blocked.has(patch.toolCallId) ||
        child(call) ||
        child(request) ||
        child(patch)
      )
        return false;
      if (patch.title === undefined || patch.title === call.title) return true;
      return id.startsWith('squawk-') && patch.title === id.slice('squawk-'.length);
    },
    elicitationAsk(params) {
      const id = params.toolCallId;
      if (
        !tools.includes('ask_user') ||
        typeof id !== 'string' ||
        !questions.delete(id) ||
        blocked.has(id) ||
        child(params)
      )
        return { refused: 'No eligible Copilot question.' };
      return copilotForm(params);
    },
    normalizeUsage(usage) {
      seen.clear();
      blocked.clear();
      questions.clear();
      const snapshot = acpPromptUsage(usage);
      if (!snapshot || (previous && snapshot.total <= previous.total)) return;
      const delta = { ...snapshot };
      for (const key of ['input', 'output', 'total', 'reasoning', 'cacheRead', 'cacheWrite'] as const) {
        const value = snapshot[key];
        if (value !== undefined) delta[key] = Math.max(0, value - (previous?.[key] ?? 0));
      }
      previous = { ...previous, ...snapshot };
      return delta;
    },
  };
}
