import { expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startPluginTestCockpit } from '@hearsay-tools/squawk/plugin/test';

it('starts and stops a task with the installed plugin and a fake CLI', async () => {
  const binDir = mkdtempSync(join(tmpdir(), 'devin-bin-'));
  const events = join(binDir, 'events');
  const fake = new URL('./fake.mjs', import.meta.url);
  writeFileSync(
    join(binDir, 'devin'),
    `#!/usr/bin/env node\nprocess.env.FAKE_EVENTS = ${JSON.stringify(events)};\nimport(${JSON.stringify(fake.href)});\n`,
    { mode: 0o700 },
  );
  try {
    const cockpit = await startPluginTestCockpit({ binDir });
    try {
      expect(await cockpit.get('/models?runner=devin')).toMatchObject({ models: [{ id: 'swe-2-high' }] });
      expect(await cockpit.get(`/p/${cockpit.project}/runner-skills?runner=devin`)).toMatchObject({
        skills: [{ id: 'probe' }],
      });
      const id = await cockpit.startTask({ runner: 'devin', task: 'Wait until cancelled.' });
      const wait = { timeout: 20_000, interval: 100 };
      await vi.waitFor(() => expect(readFileSync(events, 'utf8')).toContain('session/prompt'), wait);
      await vi.waitFor(async () => {
        expect(await cockpit.get(`/p/${cockpit.project}/runs/${id}`)).toMatchObject({
          runner: 'devin',
          steps: [expect.objectContaining({ backend: 'devin', sessionId: 'fake-session' })],
        });
      }, wait);
      expect(await cockpit.cancelTask(id)).toBe(true);
      await vi.waitFor(() => expect(readFileSync(events, 'utf8')).toContain('session/cancel'), wait);
    } finally {
      await cockpit.close();
    }
  } finally {
    rmSync(binDir, { recursive: true, force: true });
  }
}, 90_000);
