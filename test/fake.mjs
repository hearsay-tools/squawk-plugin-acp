import { createInterface } from 'node:readline';
import { appendFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import frames from './frames.json' with { type: 'json' };

const args = process.argv.slice(2);
if (!args.includes('acp')) {
  if (args[0] === 'models')
    console.log(JSON.stringify({ families: [{ variants: [{ model_uid: 'swe-2-high', label: 'SWE' }] }] }));
  else if (args[0] === 'skills') console.log(JSON.stringify([{ name: 'probe', description: 'demo' }]));
  else console.log(args.includes('--version') ? 'devin 3000.18.13 (ff4183aacc5a)' : 'Logged in');
  process.exit(0);
}
const mode = process.env.FAKE_CASE;
const record = (value) => {
  if (mode) appendFileSync('wire', JSON.stringify(value) + '\n');
};
const send = (data) => console.log(JSON.stringify({ jsonrpc: '2.0', ...data }));
const config = args[args.indexOf('--config') + 1];
const hooks = JSON.parse(readFileSync(config)).hooks;
const hook = (event, name, input) =>
  spawnSync(hooks[event][0].hooks[0].command, {
    shell: true,
    input: JSON.stringify({
      hook_event_name: event,
      session_id: mode === 'wrong-hook' ? 'other' : 'fake-session',
      tool_name: name,
      tool_input: input,
    }),
  }).status;
record({ args, config: JSON.parse(readFileSync(config)) });
const sessionId = 'fake-session';
const update = (update) => send({ method: 'session/update', params: { sessionId, update } });
let prompt;
const finish = () => send({ id: prompt, result: { stopReason: 'end_turn' } });
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  const { id, method } = request;
  if (process.env.FAKE_EVENTS) appendFileSync(process.env.FAKE_EVENTS, `${method}\n`);
  record(request);
  const reply = (result) => send({ id, result });
  if (method === 'initialize')
    reply({
      protocolVersion: 1,
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'affogato', version: '3000.18.13' },
    });
  else if (method === 'session/load' && mode === 'missing')
    send({ id, error: { code: -32016, message: 'Session not found' } });
  else if (method === 'session/new' || method === 'session/load') {
    if (mode !== 'no-hook' && mode !== 'late-hook') hook('SessionStart');
    if (method === 'session/load')
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'old history' } });
    reply({ ...(method === 'session/new' ? { sessionId } : {}), configOptions: [] });
    if (mode === 'late-hook') hook('SessionStart');
  } else if (method === 'session/prompt') {
    prompt = id;
    if (mode === 'signed-out') send({ id, error: { code: -32000, message: 'Please log in to use Devin.' } });
    else if (mode === 'form' || mode === 'stop')
      send({ id: 'form', method: 'elicitation/create', params: { ...frames.form, sessionId } });
    else if (mode === 'permission' || mode === 'late') {
      if (mode === 'late') finish();
      update(frames.exec);
      send({ id: 'perm', method: 'session/request_permission', params: { ...frames.permission, sessionId } });
    } else if (mode === 'policy') {
      const check = (tool, command) => hook('PreToolUse', tool, { command });
      record({
        decisions: [
          check('write'),
          check('edit'),
          check('unknown'),
          check('run_subagent'),
          check('exec', 'git status'),
          check('exec', 'git status; echo bad'),
          check('exec', 'pwd'),
        ],
      });
      finish();
    } else if (mode) finish();
  } else if (method === 'session/cancel') send({ id: prompt, result: { stopReason: 'cancelled' } });
  else if (method) reply({});
  else if (mode === 'late')
    send({ method: '_cognition.ai/agent_stopped', params: { sessionId, cause: 'complete' } });
  else if (mode !== 'stop') finish();
}
