'use strict';
// Stand-in for the Antigravity CLI used by the test suite.
// Behaves like `agy -p <prompt> --output-format stream-json` (or `json`): edits a
// file, writes the report the prompt asks for, prints the result.
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
if (args[0] === 'models') { console.log('fake-model\tFake Model'); process.exit(0); }

const prompt = args[args.indexOf('-p') + 1] || '';
const conv = args.includes('--conversation') ? args[args.indexOf('--conversation') + 1] : 'fake-conv-1';
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : null;
const streaming = args[args.indexOf('--output-format') + 1] === 'stream-json';
const report = (prompt.match(/\.bridge\/reports\/[\w.-]+\.md/) || [])[0];
const isFollowup = /follow-up/i.test(prompt);

if (process.env.FAKE_AGY_FAIL) { console.error('simulated failure'); process.exit(3); }
// A run that fails on its own merits while its reply talks about rate limits and 429s
// (it was implementing them): not a usage limit.
if (process.env.FAKE_AGY_FAIL_TALKING_429) {
  if (streaming) console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'talk-conv', status: 'FAILED', response: 'Added rate limiting: the API now answers 429 Too Many Requests. RATE_LIMITED is returned in the body. But the tests failed.', error: 'task failed' } }));
  process.exit(1);
}
// Models listed here are out of quota: start, then stop the way agy does.
if (model && (process.env.FAKE_AGY_LIMIT_MODELS || '').split(',').includes(model)) {
  if (streaming) console.log(JSON.stringify({ event: 'init', conversation_id: 'limited-conv', init: { permission_mode: 'request-review' } }));
  console.error(`Error: Usage limit reached for ${model}. Try again in 2 hours.`);
  process.exit(1);
}
const delay = Number(process.env.FAKE_AGY_DELAY_MS || 0);
const emit = (o) => { if (streaming) console.log(JSON.stringify(o)); };
// Like the real agy on macOS: report paths in their real (symlink-resolved) form.
const here = process.env.FAKE_AGY_REALPATH ? fs.realpathSync(process.cwd()) : process.cwd();
const step = (i, extra) => emit({ event: 'step_update', step_update: { conversation_id: conv, step_index: i, ...extra } });

emit({ event: 'init', conversation_id: conv, init: { cwd: process.cwd(), tools: ['write_to_file'], permission_mode: 'request-review' } });
step(0, { state: 'DONE', step_type: 'user_input' });
step(1, { state: 'DONE', step_type: 'agent_response', duration_seconds: 0.1 });
step(2, { state: 'ACTIVE', step_type: 'tool', tool_name: 'write_to_file', tool_info: { name: 'write_to_file', parameters: { Path: path.join(here, 'app.txt') } } });

setTimeout(() => {
  fs.appendFileSync('app.txt', isFollowup ? 'fixed\n' : 'hello\n');
  if (process.env.FAKE_AGY_STRAY) fs.writeFileSync('stray.txt', 'written by another agent\n'); // no tool event: not ours
  if (process.env.FAKE_AGY_ALSO_WRITE) { // a second file, credited to the agent
    const extra = path.join(here, process.env.FAKE_AGY_ALSO_WRITE);
    fs.writeFileSync(extra, '{}\n');
    step(4, { state: 'DONE', step_type: 'tool', tool_name: 'write_to_file', tool_info: { name: 'write_to_file', parameters: { Path: extra } } });
  }
  if (process.env.FAKE_AGY_SUBAGENT) { // a sub-agent writes a file: only the hand-off shows in the stream
    const info = { subagents: [{ type_name: 'Form-builder', role: 'Login form builder', initial_prompt: 'Build the login form.' }] };
    step(5, { state: 'ACTIVE', step_type: 'subagent', tool_name: 'invoke_subagent', subagent_info: info });
    fs.writeFileSync(process.env.FAKE_AGY_SUBAGENT, 'written by a sub-agent\n');
    step(5, { state: 'DONE', step_type: 'subagent', tool_name: 'invoke_subagent', subagent_info: info });
  }
  if (model) fs.writeFileSync('model-used.txt', model);
  if (report) {
    fs.mkdirSync(path.dirname(report), { recursive: true });
    if (isFollowup) fs.appendFileSync(report, '\n## Follow-up 2\nFixed it.\n');
    else fs.writeFileSync(report, '## Summary\nCreated app.txt\n');
  }
  step(2, { state: 'DONE', step_type: 'tool', tool_name: 'write_to_file', duration_seconds: 0.2, tool_info: { name: 'write_to_file', parameters: { Path: path.join(here, 'app.txt') } } });
  const response = isFollowup ? 'Applied follow-up.' : 'Implemented task.';
  step(3, { state: 'DONE', step_type: 'agent_response', text_delta: response });
  const result = { conversation_id: conv, status: 'SUCCESS', response, duration_seconds: 0.1, num_turns: 1, usage: { total_tokens: 1 } };
  if (streaming) emit({ event: 'result', result });
  else console.log(JSON.stringify(result));
}, delay);
