import { expect, it } from 'vitest';
import { wire } from 'plugin/devin/wire.js';
import { resolveModel } from 'plugin/devin/catalog.js';
import frames from './frames.json' with { type: 'json' };

it('filters child text and duplicate root usage, maps hook blocks and ends native work', () => {
  const hooks = wire();
  expect(hooks.filterUpdate!(frames.child)).toBe(false);
  expect(
    hooks.filterUpdate!({
      sessionUpdate: 'usage_update',
      _meta: { 'cognition.ai/subagent_context': { parentAgentId: 'root' } },
    }),
  ).toBe(false);
  expect(hooks.filterUpdate!({ sessionUpdate: 'usage_update' })).toBe(true);
  expect(hooks.hookItem!(frames.hook)).toMatchObject({
    kind: 'hook',
    event: 'PreToolUse',
    status: 'blocked',
    exitCode: 2,
  });
  expect(hooks.notification!('_cognition.ai/agent_stopped', { cause: 'complete' })).toBe(true);
  expect(hooks.notification!('_cognition.ai/turn_stats', {})).toBe(false);
  const usage = frames.steers.map((result) => hooks.normalizeUsage!(result.usage, result));
  expect(usage).toEqual([expect.objectContaining({ total: 11508 }), undefined]);
});

it('selects only an offered variant, including effort on the default model', () => {
  const options = [{ id: 'model', currentValue: 'swe-2-low', options: [{ value: 'swe-2-high' }] }];
  expect(resolveModel(undefined, 'high', options)).toBe('swe-2-high');
  expect(resolveModel('swe-2', 'high', options)).toBe('swe-2-high');
  expect(() => resolveModel('swe-2', 'max', options)).toThrow(/not offered/);
});

it('rejects forged or child permission metadata before the trusted MCP path', () => {
  const call = { _meta: { 'cognition.ai/inferenceToolName': 'mcp__squawk__squawk_done' } };
  const allow = wire().allowToolCall!;
  const request = { ...frames.permission, options: [] };
  expect(allow(call, request)).toBe(true);
  expect(
    allow(
      { ...call, _meta: { ...call._meta, 'cognition.ai/subagent_context': { parentAgentId: 'abc' } } },
      request,
    ),
  ).toBe(false);
  expect(allow({}, request)).toBe(false);
});

it('nests child tools under their recorded launcher and hides synthetic status cards', () => {
  const hooks = wire();
  const launch = {
    sessionUpdate: 'tool_call',
    toolCallId: 'outer',
    rawInput: { title: 'Collect' },
    _meta: { 'cognition.ai/inferenceToolName': 'run_subagent' },
  };
  hooks.filterUpdate!(launch);
  expect(
    hooks.filterUpdate!({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'child',
      _meta: { 'cognition.ai/subagent_started': { title: 'Collect', agentId: 'child' } },
    }),
  ).toBe(false);
  const call = {
    ...frames.exec,
    _meta: { ...frames.exec._meta, 'cognition.ai/subagent_context': { parentAgentId: 'child' } },
  };
  expect(hooks.normalizeTool!(call, undefined)).toMatchObject({ name: 'Bash', parentItemId: 'outer' });
});
