import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import type { AgentRunSpec } from '@hearsay-tools/squawk/plugin';
import { AcpRpcError, type AcpAgent, type AcpInput, type AcpSession } from '@hearsay-tools/squawk/plugin/acp';
import { checkSettings, flags } from './catalog.ts';
import { launchTools, toolPolicy } from './policy.ts';
import { loginEnv } from './environment.ts';
import { wire } from './wire.ts';

// The kit replaces every AcpRpcError on load. Expose only Copilot's missing-session
// error to that fallback, on this one wire. Authentication must not lose history.
function guardOpen(acp: AcpSession) {
  const open = acp.open.bind(acp);
  acp.open = async (options) => {
    try {
      return await open(options);
    } catch (error) {
      if (!(error instanceof AcpRpcError)) throw error;
      if (
        options.sessionId &&
        error.code === -32002 &&
        error.message.includes(`Session ${options.sessionId} not found`)
      )
        throw error;
      if (error.code === -32000) throw new Error('Copilot authentication required. Run copilot login.');
      throw new Error(`Copilot session failed: ${error.message}`, { cause: error });
    }
  };
}

export function createAgent(executable: string, spec: AgentRunSpec, env: NodeJS.ProcessEnv): AcpAgent {
  if (spec.effort) throw new Error('Copilot does not support verified effort pins.');
  // Squawk supplies the run-state and temp folders to every task. They are
  // optional access, not a request to widen Copilot's native filesystem policy.
  const state = spec.env?.HSQ_TASK_DIR ?? spec.env?.HSQ_ARTIFACTS_DIR;
  const extra = spec.additionalDirectories?.some(
    (dir) => dir !== spec.env?.TMPDIR && !(state && resolve(state).startsWith(resolve(dir) + sep)),
  );
  if (spec.minimal || extra)
    throw new Error('Copilot does not support minimal mode or additional directories.');
  const tools = launchTools(spec);
  return {
    backend: 'copilot',
    label: 'Copilot',
    mcpName: 'squawk',
    loadFallback: true,
    launch: {
      executable,
      args: [...flags, `--available-tools=${tools.join(',')}`],
      env: loginEnv(env),
      temp: mkdtempSync(join(tmpdir(), 'squawk-copilot-')),
      missing: 'Install Copilot CLI and run copilot login, or set HSQ_COPILOT_BIN.',
    },
    hooks: wire(tools),
    toolPolicy,
    startOptions(options) {
      checkSettings(options, spec.model);
      return {};
    },
    openingSystemPrompt(opening) {
      if (opening === 'resumed') return undefined;
      return opening === 'replaced'
        ? (spec.resumeFallbackSystemPrompt ?? spec.systemPrompt)
        : spec.systemPrompt;
    },
    inputGate(session) {
      guardOpen(session.acp);
      // A second session/prompt cancels the first, despite advertised steering.
      const queue: AcpInput[] = [];
      return {
        blocked: false,
        defer(input) {
          if (session.idle && !queue.length) return false;
          queue.push(input);
          return true;
        },
        refused: () => false,
        release() {
          while (queue[0]?.settled || queue[0]?.discarded) queue.shift();
          if (session.open && session.idle && queue.length) session.dispatch(queue.shift()!);
        },
      };
    },
    redact: () => '',
  };
}
