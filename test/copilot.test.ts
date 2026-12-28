import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { AgentRunSpec, UiEvent } from '@hearsay-tools/squawk/plugin';
import { AcpAgentSession } from '@hearsay-tools/squawk/plugin/acp';
import { createAgent } from 'plugin/copilot/agent.js';
import { createAgent as devinAgent } from 'plugin/devin/agent.js';
import { wire } from 'plugin/copilot/wire.js';
import { copilotForm } from 'plugin/copilot/forms.js';
import { loginEnv } from 'plugin/copilot/environment.js';
import { launchTools, toolPolicy } from 'plugin/copilot/policy.js';
// Selected scrubbed Squawk docs/runners/copilot-fixtures frames (CLI 1.0.129).
import frames from './copilot-frames.json' with { type: 'json' };

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function start(
  mode: string,
  extra: Partial<AgentRunSpec> = {},
  answer?: (event: UiEvent, session: AcpAgentSession) => void,
) {
  const cwd = mkdtempSync(join(tmpdir(), 'copilot-test-'));
  dirs.push(cwd);
  const spec: AgentRunSpec = {
    cwd,
    userPrompt: 'hello',
    systemPrompt: 'initial',
    timeoutMs: 8000,
    toolGrant: { kind: 'explicit', tools: ['Bash', 'AskUserQuestion'] },
    ...extra,
  };
  const agent = createAgent(
    mode === 'absent' ? join(cwd, 'absent') : join(import.meta.dirname, 'bin/copilot'),
    spec,
    {
      PATH: process.env.PATH,
      HOME: cwd,
      FAKE_CASE: mode,
    },
  );
  const session = new AcpAgentSession(agent, spec, undefined, {
    autoEndAfterFirstTurn: true,
    onUiEvent: (event) => answer?.(event, session),
  });
  const log = () =>
    readFileSync(join(cwd, 'wire'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  return { session, log };
}
const resume = { resume: true, sessionId: '<id-1>', resumeFallbackSystemPrompt: 'fallback' };
it.each(['missing', 'resume'])(
  'Continue: %s suppresses replay and restores only missing sessions',
  async (mode) => {
    const { session, log } = start(mode, resume);
    expect(await session.result).toMatchObject({ text: '', toolCalls: [], tokensUsed: 34304 });
    expect(log().some((r) => r.method === 'session/load')).toBe(true);
    expect(log().some((r) => r.method === 'session/new')).toBe(mode === 'missing');
    const text = log().find((r) => r.method === 'session/prompt').params.prompt[0].text;
    expect(text).not.toContain('initial');
    expect(text.includes('fallback')).toBe(mode === 'missing');
  },
);
function startDevin(mode: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'devin-isolation-'));
  dirs.push(cwd);
  const spec: AgentRunSpec = { cwd, userPrompt: 'hello', timeoutMs: 8000, toolGrant: { kind: 'unset' } };
  const agent = devinAgent(
    mode === 'absent' ? join(cwd, 'absent') : join(import.meta.dirname, 'bin/devin'),
    spec,
    {
      HOME: cwd,
      PATH: process.env.PATH,
      FAKE_CASE: mode,
    },
  );
  return new AcpAgentSession(agent, spec, undefined, { autoEndAfterFirstTurn: true }).result;
}
it('does not replace a signed-out session or couple startup failures', async () => {
  const auth = start('auth', resume);
  const absent = start('absent');
  const good = start('ok', { model: 'auto' });
  await Promise.all([
    expect(startDevin('ok')).resolves.toMatchObject({ sessionId: 'fake-session' }),
    expect(startDevin('absent')).rejects.toThrow(/Install the Devin/),
    expect(startDevin('signed-out')).rejects.toThrow(/log in/),
    expect(auth.session.result).rejects.toThrow(/copilot login/),
    expect(absent.session.result).rejects.toThrow(/Install Copilot/),
    expect(good.session.result).resolves.toMatchObject({ tokensUsed: 34304 }),
  ]);
  expect(auth.log().map((r) => r.method)).not.toContain('session/new');
  expect(good.log().find((r) => r.method === 'session/set_config_option').params).toMatchObject({
    configId: 'model',
    value: 'auto',
  });
});
it.each(['unsafe', 'model-error', 'unlisted'])('refuses %s before prompting', async (mode) => {
  const { session, log } = start(mode, { model: mode === 'unlisted' ? 'other' : 'auto' });
  await expect(session.result).rejects.toThrow(/manual permissions|Model denied|not offered/);
  expect(log().some((r) => r.method === 'session/prompt')).toBe(false);
});
it('launches only granted tools even if no approval is requested', async () => {
  const { session, log } = start('ok', {
    toolGrant: { kind: 'inherited', tools: ['Read', 'Agent', 'task', 'view,bash'] },
  });
  await session.result;
  expect(log()[0].args).toEqual([
    '--acp',
    '--no-auto-update',
    '--disable-builtin-mcps',
    '--sync-session=off',
    '--available-tools=view',
  ]);
});
it('rejects unsafe settings instead of falling back to defaults', () => {
  expect(() => start('blocked', { toolGrant: { kind: 'explicit', tools: [] } })).toThrow(/no supported/);
  expect(() => start('blocked', { toolGrant: { kind: 'unset', bashAllowlist: ['git status'] } })).toThrow(
    /prefixes/,
  );
  expect(() => start('blocked', { effort: 'high' })).toThrow(/effort/);
  expect(() => start('blocked', { minimal: true })).toThrow(/minimal/);
  expect(() => start('blocked', { additionalDirectories: ['/tmp'] })).toThrow(/directories/);
});
it.each(['shell', 'conflict', 'child', 'denied'])(
  'requires the original granted command: %s',
  async (mode) => {
    const { session, log } = start(
      mode === 'denied' ? 'shell' : mode,
      mode === 'denied' ? { toolGrant: { kind: 'explicit', tools: ['Read'] } } : {},
    );
    await session.result;
    expect(log().find((r) => r.id === 0).result.outcome).toEqual(
      mode === 'shell' ? { outcome: 'selected', optionId: 'allow_once' } : { outcome: 'cancelled' },
    );
  },
);
it('accepts a correlated trusted MCP name only for the parent', () => {
  const hooks = wire(['squawk-squawk_report']);
  const req = { ...frames.mcpPermission, options: [] };
  expect(hooks.allowToolCall!(frames.mcp, req)).toBe(true);
  const original = { ...frames.mcp, _meta: frames.child._meta };
  hooks.filterUpdate!(original);
  expect(hooks.allowToolCall!(original, req)).toBe(false);
  expect(
    toolPolicy(
      { kind: 'explicit', tools: [] },
      { ...req, toolCall: frames.mcp, options: [{ kind: 'allow_once', name: 'Allow', optionId: 'ok' }] },
      false,
      ['squawk_squawk_report'],
    ),
  ).toEqual({ outcome: 'selected', optionId: 'ok' });
});
it('queues input through a question and accounts once per response', async () => {
  const { session, log } = start('boundary', {}, (event, live) => {
    if (event.type !== 'ask.requested') return;
    live.sendMessage([{ type: 'text', text: 'next' }]);
    live.respondQuestion(event.requestId, 'Question 1: blue');
  });
  expect((await session.result).tokensUsed).toBe(51650);
  expect(log().find((r) => r.id === 0).result).toEqual({ action: 'accept', content: { color: 'blue' } });
  expect(
    log()
      .filter((r) => r.method === 'session/prompt' || r.done)
      .map((r) => r.method ?? 'done'),
  ).toEqual(['session/prompt', 'done', 'session/prompt', 'done']);
});
it('Stop cancels the form before leaving the prompt', async () => {
  const { session, log } = start('stop', {}, (event, live) => {
    if (event.type === 'ask.requested') live.interrupt();
  });
  await session.result;
  expect(log().some((r) => r.method === 'session/cancel')).toBe(true);
  expect(log().find((r) => r.id === 0).result).toEqual({ action: 'cancel' });
});
it('refuses unsupported keys, constraints, and choices', () => {
  const parsed = copilotForm(frames.form);
  expect('answer' in parsed && parsed.answer('red')).toEqual({ action: 'cancel' });
  for (const key of ['constructor', '__proto__', 'prototype', 'bad key']) {
    expect(
      copilotForm({ requestedSchema: { type: 'object', properties: { [key]: { type: 'string' } } } }),
    ).toHaveProperty('refused');
  }
  expect(
    copilotForm({
      requestedSchema: { type: 'object', properties: { color: { type: 'string', pattern: 'x' } } },
    }),
  ).toHaveProperty('refused');
});
it('preserves cache and reasoning deltas and resets for a new process', () => {
  const count = wire([]).normalizeUsage!;
  const [a, b] = frames.usage;
  expect(count(a, {})).toMatchObject({ total: 34304 });
  expect(count(a, {})).toBeUndefined();
  expect(count({ ...b, thoughtTokens: 2, cachedWriteTokens: 3 }, {})).toEqual({
    input: 17330,
    output: 16,
    total: 17346,
    cacheRead: 16896,
    cacheWrite: 3,
    reasoning: 2,
  });
  expect(wire([]).normalizeUsage!(a, {})).toMatchObject({ total: 34304 });
});
it('limits step defaults and strips GitHub handoff tokens without modifying the source', () => {
  const tools = launchTools({
    cwd: '.',
    userPrompt: 'hello',
    toolGrant: {
      kind: 'step-default',
      tools: ['Read', 'Edit', 'Write', 'Grep', 'Glob', 'Bash', 'AskUserQuestion', 'Skill', 'Agent'],
    },
  });
  expect(tools).toEqual(['view', 'grep', 'glob', 'edit', 'create', 'bash', 'ask_user', 'skill']);
  const source = {
    HOME: 'home',
    GH_TOKEN: 'fake',
    github_token: 'fake',
    COPILOT_GITHUB_TOKEN: 'fake',
    GH_ENTERPRISE_TOKEN: 'fake',
  };
  expect(loginEnv(source)).toEqual({ HOME: 'home' });
  expect(source.GH_TOKEN).toBe('fake');
});
it('rejects duplicate or child forms and consumes each id once', () => {
  const hooks = wire(['ask_user']);
  const question = () => hooks.elicitationAsk!(frames.form);
  expect(question()).toHaveProperty('refused');
  hooks.filterUpdate!(frames.question);
  expect(question()).toHaveProperty('questions');
  expect(question()).toHaveProperty('refused');
  hooks.filterUpdate!(frames.question);
  expect(question()).toHaveProperty('refused');
  hooks.normalizeUsage!(undefined, {});
  hooks.filterUpdate!({ ...frames.question, _meta: frames.child._meta });
  expect(question()).toHaveProperty('refused');
});
