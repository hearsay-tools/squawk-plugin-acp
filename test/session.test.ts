import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, afterEach } from 'vitest';
import type { AgentRunSpec, UiEvent } from '@hearsay-tools/squawk/plugin';
import { QuietSession } from 'plugin/shared/session.js';
import { createAgent } from 'plugin/devin/agent.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function start(
  mode: string,
  extra: Partial<AgentRunSpec> = {},
  answer?: (event: UiEvent, session: QuietSession) => void,
) {
  const cwd = mkdtempSync(join(tmpdir(), 'devin-test-'));
  dirs.push(cwd);
  const spec: AgentRunSpec = {
    cwd,
    userPrompt: 'hello',
    systemPrompt: 'initial',
    toolGrant: { kind: 'explicit', tools: ['Bash'] },
    timeoutMs: 8000,
    ...extra,
  };
  const agent = createAgent(
    mode === 'absent' ? join(cwd, 'absent') : join(import.meta.dirname, 'bin/devin'),
    spec,
    {
      PATH: process.env.PATH,
      HOME: cwd,
      XDG_DATA_HOME: cwd,
      FAKE_CASE: mode,
    },
  );
  const session = new QuietSession(agent, spec, undefined, {
    autoEndAfterFirstTurn: mode !== 'late',
    onUiEvent: (event) => answer?.(event, session),
  });
  const wire = () =>
    readFileSync(join(cwd, 'wire'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  return { session, wire, temp: agent.launch.temp };
}

it('applies native denies and the same pre-execution hook to every caller, without permission requests', async () => {
  const { session, wire, temp } = start('policy', {
    toolGrant: { kind: 'inherited', tools: ['Bash'], bashAllowlist: ['git status'] },
  });
  await session.result;
  expect(wire()[0].config.permissions.deny).toEqual(
    expect.arrayContaining(['edit', 'write', 'run_subagent']),
  );
  expect(wire()[0].args.slice(-3)).toEqual(['acp', '--process-model', 'in-process']);
  expect(wire().at(-1).decisions).toEqual([2, 2, 2, 2, 0, 2, 2]);
  expect(existsSync(temp)).toBe(false);
});

it('waits for the policy receipt when session/new answers before SessionStart', async () => {
  const { session, wire } = start('late-hook');
  await session.result;
  expect(wire().filter((row) => row.method === 'session/prompt')).toHaveLength(1);
});

it.each(['wrong-hook', 'no-hook'])('refuses a prompt without a matching receipt: %s', async mode => {
  const { session, wire } = start(mode);
  await expect(session.result).rejects.toThrow(/hook/i);
  expect(wire().some((row) => row.method === 'session/prompt')).toBe(false);
});

it.each(['resume', 'missing'])(
  'Continue: %s suppresses replay and sends the fallback brief only on replacement',
  async (mode) => {
    const { session, wire } = start(mode, {
      resume: true,
      sessionId: 'fake-session',
      resumeFallbackSystemPrompt: 'fallback',
    });
    expect((await session.result).text).toBe('');
    expect(wire().some((row) => row.method === 'session/load')).toBe(true);
    const text = wire().find((row) => row.method === 'session/prompt').params.prompt[0].text;
    if (mode === 'missing') expect(text).toContain('fallback');
    else {
      expect(text).toContain('initial');
      expect(text).not.toContain('fallback');
    }
  },
);

it('maps the recorded form to a card and returns the selected value', async () => {
  const { session, wire } = start('form', {}, (event, live) => {
    if (event.type === 'ask.requested')
      live.respondQuestion(event.requestId, `${event.questions[0]!.header}: Red`);
  });
  await session.result;
  expect(wire().find((row) => row.id === 'form').result).toEqual({
    action: 'accept',
    content: { q0: 'Red' },
  });
});

it('Stop cancels an open form and sends session/cancel', async () => {
  const { session, wire } = start('stop', {}, (event, live) => {
    if (event.type === 'ask.requested') live.interrupt();
  });
  await session.result;
  expect(wire().some((row) => row.method === 'session/cancel')).toBe(true);
  expect(wire().find((row) => row.id === 'form').result).toEqual({ action: 'cancel' });
});

it.each([
  ['Bash', 'allow_once'],
  ['Read', 'reject_once'],
])('correlates sparse shell permission under %s', async (tool, optionId) => {
  const { session, wire } = start('permission', { toolGrant: { kind: 'explicit', tools: [tool] } });
  await session.result;
  expect(wire().find((row) => row.id === 'perm').result.outcome).toEqual({ outcome: 'selected', optionId });
});

it.each([
  ['absent', /install/i],
  ['signed-out', /log in/i],
] as const)('fails only the affected session: %s', async (mode, reason) => {
  const { session, temp } = start(mode);
  await expect(session.result).rejects.toThrow(reason);
  expect(existsSync(temp)).toBe(false);
});

it('leaves native permission choices to the user on an unset grant', async () => {
  const { session, wire } = start('permission', { toolGrant: { kind: 'unset' } }, (event, live) => {
    if (event.type === 'permission.requested') live.respondPermission(event.requestId, 'reject_once');
  });
  await session.result;
  expect(wire().find((row) => row.id === 'perm').result.outcome).toEqual({
    outcome: 'selected',
    optionId: 'reject_once',
  });
});

it('takes a late permission after done without accepting another prompt', async () => {
  let closedToInput = false;
  const { session, wire } = start('late', { toolGrant: { kind: 'unset' } }, (event, live) => {
    if (event.type === 'turn.completed' && live.open) live.endWhenQuiet();
    if (event.type === 'permission.requested') {
      closedToInput = live.closingQuietly && !live.sendMessage([{ type: 'text', text: 'not sent' }]);
      live.respondPermission(event.requestId, 'reject_once');
    }
  });
  await session.result;
  expect(closedToInput).toBe(true);
  expect(wire().find((row) => row.id === 'perm').result.outcome.optionId).toBe('reject_once');
});
