import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentRunSpec } from '@hearsay-tools/squawk/plugin';
import { shellQuote, squawkToolNames } from '@hearsay-tools/squawk/plugin/runtime';
import { type AcpAgent, AcpSession } from '@hearsay-tools/squawk/plugin/acp';
import { nativeTools, permits, type Policy } from './policy.ts';
import { resolveModel } from './catalog.ts';
import { toolPolicy, wire } from './wire.ts';

function configure(temp: string, policy: Policy) {
  const script = fileURLToPath(new URL('./hook.js', import.meta.url));
  const command = [process.execPath, script, temp].map((arg) => shellQuote(arg)).join(' ') + ' || exit 2';
  const entry = [{ matcher: '', hooks: [{ type: 'command', command, timeout: 10 }] }];
  const config = {
    version: 1,
    auto_update: false,
    subagents_enabled: permits(policy, 'run_subagent'),
    permissions: {
      ask: policy.grant.bashAllowlist?.length ? ['exec'] : [],
      deny: nativeTools.filter((name) => !permits(policy, name)),
    },
    hooks: { SessionStart: entry, PreToolUse: entry },
  };
  const path = join(temp, 'config.json');
  writeFileSync(join(temp, 'policy.json'), JSON.stringify(policy), { mode: 0o600 });
  writeFileSync(path, JSON.stringify(config), { mode: 0o600 });
  return path;
}

export function createAgent(executable: string, spec: AgentRunSpec, env: NodeJS.ProcessEnv): AcpAgent {
  if (typeof AcpSession.prototype.setMode !== 'function')
    throw new Error('Update Squawk to a build with ACP permission correlation.');
  if (process.platform === 'win32') throw new Error('Devin task hooks require a POSIX shell.');
  const policy: Policy = { grant: spec.toolGrant };
  if (spec.squawkTools) policy.bridge = squawkToolNames(spec.env ?? {}).map((name) => `mcp__squawk__${name}`);
  const temp = mkdtempSync(join(tmpdir(), 'squawk-devin-'));
  try {
    const config = configure(temp, policy);
    let activated = false;
    return {
      backend: 'devin',
      label: 'Devin',
      mcpName: 'squawk',
      loadFallback: true,
      launch: {
        executable,
        args: ['--config', config, 'acp', '--process-model', 'in-process'],
        env,
        temp,
        missing: 'Install the Devin CLI and run devin auth login, or set HSQ_DEVIN_BIN.',
      },
      hooks: wire(),
      toolPolicy,
      resolveModel,
      openingSystemPrompt: (opening) =>
        opening === 'replaced' ? (spec.resumeFallbackSystemPrompt ?? spec.systemPrompt) : spec.systemPrompt,
      async beforeConfigure(signal, sessionId) {
        // SessionStart can finish after the CLI has acknowledged session/new.
        const deadline = performance.now() + 3000;
        do {
          signal.throwIfAborted();
          let receipt: string | undefined;
          try {
            receipt = readFileSync(join(temp, 'active'), 'utf8');
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
          if (receipt === sessionId) {
            activated = true;
            return;
          }
          if (receipt) break;
          await delay(50, undefined, { signal });
        } while (performance.now() < deadline);
        throw new Error('Devin did not activate the task policy hook. Refusing to send the prompt.');
      },
      startMode() {
        if (!activated) throw new Error('Update Squawk to a build with ACP startup checks.');
        return 'accept-edits';
      },
      redact: () => '',
    };
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    throw error;
  }
}
