import type { AgentEvent, AgentRunSpec, SessionOptions } from '@hearsay-tools/squawk/plugin';
import { AcpAgentSession, type AcpAgent } from '@hearsay-tools/squawk/plugin/acp';
import { AUTO_END_DELAY_MS } from '@hearsay-tools/squawk/plugin/runtime';

// A background command may open another turn and request permission after done.
export class QuietSession extends AcpAgentSession {
  private timer?: NodeJS.Timeout;
  constructor(
    agent: AcpAgent,
    spec: AgentRunSpec,
    event: ((event: AgentEvent) => void) | undefined,
    options: SessionOptions,
    timeout?: number,
  ) {
    super(
      agent,
      spec,
      event,
      {
        ...options,
        onUiEvent: (update) => {
          if (update.type === 'turn.started') clearTimeout(this.timer);
          if (update.type === 'turn.completed') this.arm();
          options.onUiEvent?.(update);
        },
      },
      timeout,
    );
    const cleanup = () => clearTimeout(this.timer);
    void this.result.then(cleanup, cleanup);
  }
  get closingQuietly() {
    return this.windingDown;
  }
  endWhenQuiet() {
    if (!this.open) return;
    this.stopInput();
    this.arm();
  }
  private arm() {
    if (!this.windingDown) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.idle) this.end();
    }, AUTO_END_DELAY_MS);
  }
}
