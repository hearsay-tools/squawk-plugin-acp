import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
import frames from './copilot-frames.json' with { type: 'json' };

const args = process.argv.slice(2);
if (!args.includes('--acp')) {
  console.log('Copilot CLI 1.0.129');
  process.exit(0);
}
const mode = process.env.FAKE_CASE;
const event = (value) => {
  if (process.env.FAKE_EVENTS) appendFileSync(process.env.FAKE_EVENTS, `${value}\n`);
};
async function probeBridge(server) {
  if (server?.name !== 'squawk' || server.type !== 'http') return;
  const response = await fetch(server.url, {
    method: 'POST',
    headers: Object.fromEntries(server.headers.map((h) => [h.name, h.value])),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  const body = await response.json();
  if (body.result.tools.some((t) => t.name === 'squawk_report')) event('bridge-ready');
}
const record = (value) => {
  if (mode) appendFileSync('wire', JSON.stringify(value) + '\n');
};
record({ args });
const sessionId = '<id-1>';
const send = (data) => console.log(JSON.stringify({ jsonrpc: '2.0', ...data }));
const update = (update) => send({ method: 'session/update', params: { sessionId, update } });
let prompt;
let count = 0;
function finish() {
  record({ done: prompt });
  send({ id: prompt, result: { stopReason: 'end_turn', usage: frames.usage[count - 1] } });
}
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  const { id, method } = request;
  event(method);
  record(request);
  const reply = (result) => send({ id, result });
  if (method === 'initialize')
    reply({ protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } } });
  else if (method === 'session/load' || method === 'session/new') {
    if (!mode) await probeBridge(request.params.mcpServers[0]);
    if (mode === 'auth') send({ id, error: frames.auth });
    else if (method === 'session/load' && mode === 'missing') send({ id, error: frames.missing });
    else {
      if (method === 'session/load') {
        update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'replay' } });
        update(frames.shell);
      }
      update({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'probe' }] });
      if (mode === 'unsafe') frames.configOptions.find((o) => o.id === 'allow_all').currentValue = 'on';
      reply({ sessionId, configOptions: frames.configOptions });
    }
  } else if (method === 'session/set_config_option') {
    if (mode === 'model-error') send({ id, error: { code: -32602, message: 'Model denied' } });
    else reply({ configOptions: frames.configOptions });
  } else if (method === 'session/prompt') {
    prompt = id;
    count++;
    if (mode === 'form' || mode === 'stop' || (mode === 'boundary' && count === 1)) {
      update(frames.question);
      send({ id: 0, method: 'elicitation/create', params: frames.form });
    } else if (mode === 'shell' || mode === 'conflict' || mode === 'child') {
      update({ ...frames.shell, ...(mode === 'child' ? { _meta: frames.child._meta } : {}) });
      if (mode === 'conflict') frames.permission.toolCall.rawInput.command = 'other';
      send({ id: 0, method: 'session/request_permission', params: frames.permission });
    } else if (!mode) {
      update(frames.mcp);
      send({ id: 0, method: 'session/request_permission', params: frames.mcpPermission });
    } else if (mode) finish();
  } else if (method === 'session/cancel') send({ id: prompt, result: { stopReason: 'cancelled' } });
  else if (!method && !mode) event(request.result?.outcome?.optionId);
  else if (!method && mode !== 'stop') finish();
  else if (method) reply({});
}
