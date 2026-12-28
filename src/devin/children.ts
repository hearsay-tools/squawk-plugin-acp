import { recordSchema } from '@hearsay-tools/squawk/plugin/acp';

// A child id is not a call id. Only associate a unique launcher; two simultaneous
// children with the same title are safer left flat than attributed to the wrong agent.
export class Children {
  private pending = new Map<string, string>();
  private parents = new Map<string, string>();

  launch(call: unknown, input: unknown) {
    const title = recordSchema.safeParse(input).data?.title;
    if (typeof call === 'string' && typeof title === 'string') this.pending.set(call, title);
  }
  start(value: unknown) {
    const child = recordSchema.safeParse(value).data;
    if (typeof child?.agentId !== 'string') return;
    const matches = [...this.pending].filter(([, title]) => title === child.title);
    if (matches.length === 1) this.parents.set(child.agentId, matches[0]![0]);
    for (const [call] of matches) this.pending.delete(call);
  }
  parent(context: unknown) {
    const id = recordSchema.safeParse(context).data?.parentAgentId;
    return typeof id === 'string' ? this.parents.get(id) : undefined;
  }
  complete(value: unknown) {
    const id = recordSchema.safeParse(value).data?.agentId;
    if (typeof id === 'string') this.parents.delete(id);
  }
}
