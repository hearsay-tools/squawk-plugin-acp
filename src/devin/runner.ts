import type {
  AgentEvent,
  AgentRunner,
  AgentRunSpec,
  AgentToolCallMeta,
  SessionOptions,
} from '@hearsay-tools/squawk/plugin';
import { QuietSession } from '../shared/session.ts';
import { AcpRunner } from '@hearsay-tools/squawk/plugin/acp';
import { buildChildEnv } from '@hearsay-tools/squawk/plugin/runtime';
import { devin, override } from './definition.ts';
import { createAgent } from './agent.ts';
import { isChild } from './wire.ts';

class Session extends QuietSession {
  constructor(
    bin: string | undefined,
    spec: AgentRunSpec,
    event: ((event: AgentEvent) => void) | undefined,
    options: SessionOptions,
    timeout?: number,
  ) {
    const env = buildChildEnv({ backend: 'devin', extraEnv: spec.env });
    super(createAgent(bin ?? 'devin', spec, env), spec, event, options, timeout);
  }
  isSubagentToolCall(meta: AgentToolCallMeta) {
    return isChild(meta);
  }
}
export class DevinRunner extends AcpRunner implements AgentRunner {
  constructor() {
    super({
      backend: devin.id,
      envBin: override,
      Session,
      facts: devin.facts,
      specSupport: devin.specSupport,
      mock: devin.mock,
    });
  }
}
