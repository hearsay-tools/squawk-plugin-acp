import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { copilot } from 'plugin/copilot/definition.js';
import { devin } from 'plugin/devin/definition.js';

it.each([
  { runner: devin, viewBox: [48, 48, 330, 330], digest: '9210b01f278cf7e8d9e046faa5ad67bad3d28dec18596d2ccdc045d0a29c09cb' },
  { runner: copilot, viewBox: [0, 0, 16, 16], digest: '8813608802546dff2b8072e19fcfe917005494a0ec15a2d6cc0c382d3ae012c3' },
])('ships the $runner.id path and fallback icon', ({ runner, viewBox, digest }) => {
  expect(runner.display).toMatchObject({
    icon: 'bot',
    logo: { viewBox, path: expect.stringMatching(/^[MmZzLlHhVvCcSsQqTtAa0-9., +\-]+Z$/) },
  });
  // Pin all upstream d attributes in order, including Copilot’s separate eyes.
  const { logo } = runner.display as typeof runner.display & { logo: { path: string } };
  expect(createHash('sha256').update(logo.path).digest('hex')).toBe(digest);
});
