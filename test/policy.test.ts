import { expect, it } from 'vitest';
import { beforeTool } from 'plugin/devin/policy.js';
import { devin } from 'plugin/devin/definition.js';

it('keeps delegation only where the same rules protect parent and child without exposing a bridge', () => {
  const grant = { kind: 'explicit', tools: ['Agent', 'Read'] } as const;
  expect(beforeTool({ grant }, 'run_subagent', {})).toBe(true);
  expect(beforeTool({ grant }, 'read', {})).toBe(true);
  expect(beforeTool({ grant }, 'write', {})).toBe(false);
  const policy = { grant, bridge: ['mcp__squawk__squawk_done'] };
  expect(beforeTool(policy, 'run_subagent', {})).toBe(false);
  expect(beforeTool(policy, 'mcp__squawk__squawk_done', {})).toBe(true);
  expect(beforeTool(policy, 'mcp__squawk__unknown', {})).toBe(false);
  expect(beforeTool(policy, 'mcp__other__squawk_done', {})).toBe(false);
});

it('degrades on no CLI, login required and timeouts, including successful signed-out probes', async () => {
  const { parse } = await devin.loadLogin();
  const ok = { exitCode: 0, stdout: 'Logged in', stderr: '' };
  expect(parse(ok)).toBe('connected');
  expect(parse({ ...ok, stdout: 'Not logged in' })).toBe('disconnected');
  expect(parse({ ...ok, timedOut: true })).toBeNull();
  expect(parse({ ...ok, exitCode: null, errorCode: 'ENOENT' })).toBeNull();
});
