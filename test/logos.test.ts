import { expect, it } from 'vitest';
import { copilot } from 'plugin/copilot/definition.js';
import { devin } from 'plugin/devin/definition.js';

it.each([
  { runner: devin, viewBox: [48, 48, 330, 330], start: 'M70 159.333' },
  { runner: copilot, viewBox: [0, 0, 16, 16], start: 'M7.998 15.035' },
])('ships the $runner.id path and fallback icon', ({ runner, viewBox, start }) => {
  expect(runner.display).toMatchObject({
    icon: 'bot',
    logo: { viewBox, path: expect.stringMatching(/^[MmZzLlHhVvCcSsQqTtAa0-9., +\-]+Z$/) },
  });
  expect(runner.display).toHaveProperty('logo.path', expect.stringContaining(start));
});
