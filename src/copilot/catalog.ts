import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  z,
  type ModelOption,
  type RunnerLoginStatus,
  type SkillCatalog,
  type SkillDiscoveryOptions,
} from '@hearsay-tools/squawk/plugin';
import { AcpTransport, AcpRpcError, initializeSchema, recordSchema } from '@hearsay-tools/squawk/plugin/acp';
import { loginEnv } from './environment.ts';
import { skillProbe, spawnSessionLeader } from '@hearsay-tools/squawk/plugin/runtime';

export const flags = ['--acp', '--no-auto-update', '--disable-builtin-mcps', '--sync-session=off'];
const config = z.array(
  z.object({
    id: z.string(),
    currentValue: z.string().optional(),
    options: z
      .array(
        z.object({
          value: z.string().min(1),
          name: z.string(),
          description: z.string().optional(),
          _meta: z.object({ copilotEnablement: z.string().optional() }).nullish(),
        }),
      )
      .optional(),
  }),
);

export function models(options: unknown): ModelOption[] {
  const offered = config.parse(options).find((item) => item.id === 'model')?.options ?? [];
  const result = new Map<string, ModelOption>();
  for (const { value, name, description, _meta } of offered) {
    if (_meta?.copilotEnablement && _meta.copilotEnablement !== 'enabled') continue;
    if (!result.has(value)) result.set(value, { id: value, label: name, description: description ?? '' });
  }
  return [...result.values()];
}

export function checkSettings(options: unknown, model?: string) {
  const settings = config.parse(options);
  const permission = settings.filter((item) => item.id === 'allow_all');
  if (permission.length !== 1 || permission[0]?.currentValue !== 'off')
    throw new Error('Copilot must use manual permissions (allow_all=off).');
  if (model && !models(options).some((item) => item.id === model))
    throw new Error(`Copilot model ${model} not offered for this account.`);
}

// A no-prompt session sees the same account-specific model list as a task.
const commands = z.object({
  sessionId: z.string(),
  update: z.object({
    sessionUpdate: z.literal('available_commands_update'),
    availableCommands: z.array(z.object({ name: z.string(), description: z.string().optional() })),
  }),
});
function probe(options: SkillDiscoveryOptions) {
  const spawn: NonNullable<SkillDiscoveryOptions['spawn']> = (bin, args, cwd, env) => {
    const clean = loginEnv(env);
    return options.spawn?.(bin, args, cwd, clean) ?? spawnSessionLeader(bin, args, { cwd, env: clean });
  };
  return skillProbe('copilot', [...flags, '--available-tools=view'], { ...options, spawn }, async (child) => {
    let list: z.infer<typeof commands> | undefined;
    const rpc = new AcpTransport(
      { input: child.stdin, output: child.stdout },
      {
        notification(method, params) {
          if (method === 'session/update') list = commands.safeParse(params).data ?? list;
        },
        request() {
          throw new AcpRpcError(-32601, 'No tools during discovery');
        },
      },
    );
    try {
      initializeSchema.parse(await rpc.request('initialize', { protocolVersion: 1, clientCapabilities: {} }));
      const result = recordSchema.parse(
        await rpc.request('session/new', { cwd: options.cwd, mcpServers: [] }),
      );
      z.string().min(1).parse(result.sessionId);
      return {
        options: result.configOptions,
        skills: list && list.sessionId === result.sessionId ? list.update.availableCommands : [],
      };
    } finally {
      rpc.close();
    }
  });
}
export async function discoverModels(options: SkillDiscoveryOptions) {
  return models((await probe(options)).options);
}
export async function discoverSkills(options: SkillDiscoveryOptions): Promise<SkillCatalog> {
  const { skills } = await probe(options);
  return {
    skills: skills.map(({ name, description }) => ({
      id: name,
      name,
      description: description ?? '',
      scope: 'other',
    })),
    problems: [],
  };
}

// A version response proves installation, not sign-in. Session creation is the
// first authenticated RPC; never send a prompt or launch the login flow here.
export const login: RunnerLoginStatus = {
  parse: () => null,
  async inspect(result) {
    if (result.exitCode === 127) return 'not-installed';
    if (result.exitCode !== 0 || result.timedOut || result.errorCode) return null;
    const cwd = mkdtempSync(join(tmpdir(), 'copilot-status-'));
    try {
      await probe({ cwd, timeoutMs: 8000 });
      return 'connected';
    } catch (error) {
      return error instanceof AcpRpcError && error.code === -32000 ? 'disconnected' : null;
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  },
};
