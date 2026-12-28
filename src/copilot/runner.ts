import type { AgentEvent, AgentRunner, AgentRunSpec, SessionOptions } from '@hearsay-tools/squawk/plugin';
import { AcpAgentSession, AcpRunner } from '@hearsay-tools/squawk/plugin/acp';
import { buildChildEnv } from '@hearsay-tools/squawk/plugin/runtime';
import { copilot, override } from './definition.ts';
import { createAgent } from './agent.ts';

class Session extends AcpAgentSession {
  constructor(
    bin: string | undefined,
    spec: AgentRunSpec,
    event: ((event: AgentEvent) => void) | undefined,
    options: SessionOptions,
    timeout?: number,
  ) {
    const env = buildChildEnv({ backend: 'copilot', extraEnv: spec.env });
    super(createAgent(bin ?? 'copilot', spec, env), spec, event, options, timeout);
  }
}
export class CopilotRunner extends AcpRunner implements AgentRunner {
  constructor() {
    super({
      backend: copilot.id,
      envBin: override,
      Session,
      facts: copilot.facts,
      specSupport: copilot.specSupport,
      mock: copilot.mock,
    });
  }
}
