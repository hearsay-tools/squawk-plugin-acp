import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeTool } from './policy.ts';

// Devin treats other non-zero exit codes as diagnostics, not denials.
try {
  const folder = process.argv[2]!;
  const policy = JSON.parse(readFileSync(join(folder, 'policy.json'), 'utf8'));
  const event = JSON.parse(readFileSync(0, 'utf8'));
  if (event.hook_event_name === 'SessionStart' && event.session_id) {
    writeFileSync(join(folder, 'active'), event.session_id, { mode: 0o600 });
  } else if (
    event.hook_event_name !== 'PreToolUse' ||
    !beforeTool(policy, event.tool_name, event.tool_input)
  ) {
    process.stderr.write('Tool blocked by the Squawk task grant.');
    process.exitCode = 2;
  }
} catch {
  process.exitCode = 2;
}
