import http from 'http';
import request from 'supertest';
import { io as connect } from 'socket.io-client';
import { app } from '../src/app.js';
import { initSocketServer } from '../src/socket/socketServer.js';
import { runAgent, createToolbox, AGENT_TOOLS } from '../src/services/agent.js';
import { chatWithTools } from '../src/services/llm.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';
import { installFetchMock, jsonResponse, textResponse } from './helpers/fetchMock.js';

const mock = installFetchMock();
let server;
let url;
let cookie;

const serverJs = "import express from 'express';\nconst app = express();\napp.get('/users', (req, res) => res.json(db.query('SELECT * FROM users WHERE name = ' + req.query.name)));\n";

function mockGitHub() {
  const repo = 'https://gh.test/repos/octo/demo';
  mock.on(`${repo}/contents/`, () => textResponse('Not Found', 404)); // registered first = lowest priority
  mock.on(`${repo}/languages`, () => jsonResponse({ JavaScript: 9000 }));
  mock.on(`${repo}/git/trees/`, () =>
    jsonResponse({
      tree: [
        { path: 'README.md', type: 'blob', size: 40 },
        { path: 'src', type: 'tree' },
        { path: 'src/server.js', type: 'blob', size: serverJs.length },
        { path: 'src/routes/users.js', type: 'blob', size: 10 },
      ],
    })
  );
  mock.on(`${repo}/commits`, () => jsonResponse([{ commit: { message: 'update\n\nmore', author: { date: '2026-11-30T09:00:00Z' } } }]));
  mock.on(`${repo}/readme`, () => textResponse('# Demo\nA tiny API.'));
  mock.on(`${repo}/contents/src/server.js`, () => textResponse(serverJs));
  mock.on(/^https:\/\/gh\.test\/repos\/octo\/demo$/, () =>
    jsonResponse({ full_name: 'octo/demo', description: 'Demo API', default_branch: 'main', stargazers_count: 3, pushed_at: new Date().toISOString() })
  );
}

const toolCall = (id, name, args) => ({ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } });
const assistant = (content, tool_calls) => ({ role: 'assistant', content, ...(tool_calls ? { tool_calls } : {}) });
const llmMessage = (message) => jsonResponse({ choices: [{ message }] });

beforeAll(async () => {
  await connectTestDb('agent');
  server = http.createServer(app);
  initSocketServer(server);
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${server.address().port}`;
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Agent Tester', email: `agent.${Date.now()}@example.com`, password: 'CorrectHorse42' });
  cookie = res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
});
afterAll(async () => {
  mock.restore();
  await new Promise((resolve) => server.close(resolve));
  await disconnectTestDb();
});
beforeEach(() => mock.reset());

describe('runAgent loop', () => {
  const fakeToolbox = (results = {}) => ({
    calls: [],
    async run(name, args) {
      this.calls.push({ name, args });
      if (!results[name]) throw new Error(`Unknown tool "${name}".`);
      return results[name](args);
    },
  });

  test('calls tools in the order the model asks, feeds results back, then answers', async () => {
    const replies = [
      assistant('', [toolCall('c1', 'get_repo_overview', { repo: 'octo/demo' })]),
      assistant('', [toolCall('c2', 'read_file', { repo: 'octo/demo', path: 'src/server.js' })]),
      assistant('## Problems\n1. SQL injection in `src/server.js` line 3'),
    ];
    const seen = [];
    const complete = async ({ messages }) => {
      seen.push(messages.map((m) => m.role));
      return replies.shift();
    };
    const toolbox = fakeToolbox({
      get_repo_overview: () => ({ result: { files: 3 }, summary: 'octo/demo: 3 files' }),
      read_file: () => ({ result: '1  code', summary: 'src/server.js (1 lines)' }),
    });
    const events = [];

    const out = await runAgent({ task: 'Audit octo/demo', complete, toolbox, onEvent: (e) => events.push(e) });

    expect(out.status).toBe('done');
    expect(out.answer).toContain('SQL injection');
    expect(toolbox.calls.map((c) => c.name)).toEqual(['get_repo_overview', 'read_file']);
    expect(out.steps).toEqual([
      expect.objectContaining({ name: 'get_repo_overview', ok: true, summary: 'octo/demo: 3 files', round: 1 }),
      expect.objectContaining({ name: 'read_file', ok: true, round: 2 }),
    ]);
    // Third request carries: system, user, assistant(call), tool, assistant(call), tool
    expect(seen[2]).toEqual(['system', 'user', 'assistant', 'tool', 'assistant', 'tool']);
    expect(events.map((e) => e.type)).toEqual(['thinking', 'tool_call', 'tool_result', 'thinking', 'tool_call', 'tool_result', 'thinking', 'answer']);
  });

  test('reports tool errors, unknown tools and bad arguments back to the model instead of crashing', async () => {
    const replies = [
      assistant('', [toolCall('a', 'delete_repo', {}), toolCall('b', 'read_file', '{not json'), toolCall('c', 'read_file', { path: 'x' })]),
      assistant('Could not read the files.'),
    ];
    let toolMessages;
    const complete = async ({ messages }) => {
      if (replies.length === 1) toolMessages = messages.filter((m) => m.role === 'tool');
      return replies.shift();
    };
    const toolbox = fakeToolbox({ read_file: () => { throw new Error('File not found: x'); } });

    const out = await runAgent({ task: 't', complete, toolbox });

    expect(out.status).toBe('done');
    expect(out.steps.map((s) => s.ok)).toEqual([false, false, false]);
    expect(JSON.parse(toolMessages[0].content).error).toMatch(/Unknown tool/);
    expect(JSON.parse(toolMessages[1].content).error).toMatch(/not valid JSON/);
    expect(JSON.parse(toolMessages[2].content).error).toBe('File not found: x');
    expect(toolMessages.map((m) => m.tool_call_id)).toEqual(['a', 'b', 'c']);
  });

  test('stops after the step limit and asks for an answer without tools', async () => {
    const requests = [];
    const complete = async (req) => {
      requests.push(req);
      return req.tools ? assistant('', [toolCall(`c${requests.length}`, 'list_my_audits', {})]) : assistant('Best effort answer');
    };
    const toolbox = fakeToolbox({ list_my_audits: () => ({ result: [], summary: '0 recent audits' }) });

    const out = await runAgent({ task: 't', complete, toolbox, maxSteps: 3 });

    expect(out.status).toBe('limit');
    expect(out.steps).toHaveLength(3);
    expect(out.answer).toBe('Best effort answer');
    expect(requests).toHaveLength(4);
    expect(requests[3].tools).toBeUndefined();
  });

  test('shortens tool results from older rounds so each request stays small', async () => {
    const big = 'x'.repeat(4000);
    const requests = [];
    const replies = [
      assistant('', [toolCall('c1', 'read_file', { path: 'a.js' })]),
      assistant('', [toolCall('c2', 'read_file', { path: 'b.js' })]),
      assistant('', [toolCall('c3', 'read_file', { path: 'c.js' })]),
      assistant('done'),
    ];
    const complete = async ({ messages }) => {
      requests.push(messages.filter((m) => m.role === 'tool').map((m) => m.content.length));
      return replies.shift();
    };
    const toolbox = fakeToolbox({ read_file: () => ({ result: big, summary: '' }) });
    await runAgent({ task: 't', complete, toolbox });

    // Round 3 sees round 1 shortened and round 2 in full; round 4 sees rounds 1-2 shortened.
    expect(requests[2][0]).toBeLessThan(1400);
    expect(requests[2][1]).toBe(4000);
    expect(requests[3].slice(0, 2).every((n) => n < 1400)).toBe(true);
    expect(requests[3][2]).toBe(4000);
  });

  test('a failed request keeps the steps done so far', async () => {
    let n = 0;
    const complete = async () => {
      n += 1;
      if (n === 2) throw new Error('provider down');
      return assistant('', [toolCall('c1', 'list_my_audits', {})]);
    };
    const toolbox = fakeToolbox({ list_my_audits: () => ({ result: [], summary: '0 recent audits' }) });
    await expect(runAgent({ task: 't', complete, toolbox })).rejects.toMatchObject({
      message: 'provider down',
      steps: [expect.objectContaining({ name: 'list_my_audits', ok: true })],
    });
  });

  test('does not start another round once stopped', async () => {
    const controller = new AbortController();
    const complete = async () => {
      controller.abort();
      return assistant('', [toolCall('c1', 'list_my_audits', {})]);
    };
    const toolbox = fakeToolbox({ list_my_audits: () => ({ result: [], summary: '' }) });
    const out = await runAgent({ task: 't', complete, toolbox, signal: controller.signal });
    expect(out.status).toBe('stopped');
  });
});

describe('agent tools', () => {
  test('fetches a repository once per run and reuses it across tools', async () => {
    mockGitHub();
    const toolbox = createToolbox({ userId: '000000000000000000000000' });

    const overview = await toolbox.run('get_repo_overview', { repo: 'https://github.com/octo/demo' });
    const checks = await toolbox.run('run_quality_checks', { repo: 'octo/demo' });
    const listed = await toolbox.run('list_files', { repo: 'OCTO/demo', path_prefix: 'src/routes/' });

    expect(overview.result).toMatchObject({ repository: 'octo/demo', file_count: 3, recent_commit_messages: ['update'] });
    expect(checks.result.score).toBeGreaterThanOrEqual(0);
    expect(checks.result.failed_checks.every((c) => c.passed === false)).toBe(true);
    expect(listed.result.files).toEqual(['src/routes/users.js']);
    expect(mock.calls.filter((c) => c.url.endsWith('/languages'))).toHaveLength(1);
  });

  test('read_file returns numbered lines, explains missing files and enforces the read limit', async () => {
    mockGitHub();
    const toolbox = createToolbox({ userId: '000000000000000000000000' });

    const file = await toolbox.run('read_file', { repo: 'octo/demo', path: '/src/server.js' });
    expect(file.result).toMatch(/^\s+3 {2}app\.get/m);
    expect(file.summary).toBe('src/server.js (4 lines)');

    await expect(toolbox.run('read_file', { repo: 'octo/demo', path: 'nope.js' })).rejects.toThrow(/File not found: nope\.js/);
    await expect(toolbox.run('read_file', { repo: 'octo/demo', path: '../secret' })).rejects.toThrow(/Invalid file path/);
    for (let i = 0; i < 3; i += 1) await toolbox.run('read_file', { repo: 'octo/demo', path: 'src/server.js' });
    await expect(toolbox.run('read_file', { repo: 'octo/demo', path: 'src/server.js' })).rejects.toThrow(/read limit/);
  });

  test('personal tools work when the user has no data yet', async () => {
    const toolbox = createToolbox({ userId: '000000000000000000000000' });
    expect((await toolbox.run('get_my_resume_review')).result.found).toBe(false);
    expect((await toolbox.run('list_my_audits')).result).toEqual([]);
    await expect(toolbox.run('rm_rf', {})).rejects.toThrow(/Unknown tool/);
  });
});

test('chatWithTools sends tool definitions and returns tool calls', async () => {
  let body;
  mock.on('https://llm.test/', (u, options) => {
    body = JSON.parse(options.body);
    return llmMessage({ role: 'assistant', content: null, tool_calls: [toolCall('x', 'list_my_audits', {})] });
  });
  const reply = await chatWithTools({ messages: [{ role: 'user', content: 'hi' }], tools: AGENT_TOOLS });
  expect(body.tools).toHaveLength(AGENT_TOOLS.length);
  expect(body.tool_choice).toBe('auto');
  expect(reply).toEqual({ role: 'assistant', content: '', tool_calls: [toolCall('x', 'list_my_audits', {})] });

  await chatWithTools({ messages: [{ role: 'user', content: 'hi' }] });
  expect(body.tools).toBeUndefined();
  expect(body.tool_choice).toBeUndefined();
});

test('chatWithTools retries once when the provider rejects a malformed tool call', async () => {
  let calls = 0;
  mock.on('https://llm.test/', () => {
    calls += 1;
    return calls === 1
      ? jsonResponse({ error: { code: 'tool_use_failed', message: 'Failed to call a function' } }, 400)
      : llmMessage({ role: 'assistant', content: 'ok' });
  });
  await expect(chatWithTools({ messages: [], tools: AGENT_TOOLS })).resolves.toMatchObject({ content: 'ok' });
  expect(calls).toBe(2);
});

test('waits when the provider hits its per-minute token limit, then retries', async () => {
  let calls = 0;
  mock.on('https://llm.test/', () => {
    calls += 1;
    return calls === 1
      ? jsonResponse({ error: { message: 'Rate limit reached ... tokens per minute (TPM): Limit 8000. Please try again in 0.2s.' } }, 429)
      : llmMessage({ role: 'assistant', content: 'ok' });
  });
  const waits = [];
  await expect(chatWithTools({ messages: [], tools: AGENT_TOOLS, onWait: (s) => waits.push(s) })).resolves.toMatchObject({ content: 'ok' });
  expect(waits).toEqual([1]);
  expect(calls).toBe(2);
});

test('does not wait for long rate limits and explains them in plain words', async () => {
  mock.on('https://llm.test/', () => jsonResponse({ error: { message: 'tokens per minute (TPM). Please try again in 45.5s.' } }, 429));
  await expect(chatWithTools({ messages: [], tools: AGENT_TOOLS })).rejects.toMatchObject({
    statusCode: 429,
    message: expect.stringMatching(/per-minute token limit.*about 46 seconds/),
  });
});

describe('agent over Socket.IO', () => {
  const open = () => connect(url, { transports: ['websocket'], extraHeaders: { Cookie: cookie }, reconnection: false });

  test('streams each step live, saves the run, and serves it over REST', async () => {
    mockGitHub();
    const replies = [
      assistant('', [toolCall('c1', 'get_repo_overview', { repo: 'octo/demo' })]),
      assistant('', [toolCall('c2', 'read_file', { repo: 'octo/demo', path: 'src/server.js' })]),
      assistant('1. SQL injection in `src/server.js`'),
    ];
    mock.on('https://llm.test/', (u, options) => {
      const body = JSON.parse(options.body);
      expect(body.tools.map((t) => t.function.name)).toContain('read_file');
      return llmMessage(replies.shift());
    });

    const socket = open();
    const events = await new Promise((resolve, reject) => {
      const got = [];
      socket.on('connected_status', () => socket.emit('agent_run', { task: 'Audit octo/demo and tell me the 3 biggest problems' }));
      socket.on('agent_event', (e) => {
        got.push(e);
        if (e.type === 'error') reject(new Error(e.message));
        if (e.type === 'finished') resolve(got);
      });
    });
    socket.close();

    expect(events.map((e) => e.type)).toEqual([
      'started', 'thinking', 'tool_call', 'tool_result', 'thinking', 'tool_call', 'tool_result', 'thinking', 'answer', 'finished',
    ]);
    expect(events[3]).toMatchObject({ name: 'get_repo_overview', ok: true });
    expect(events[6]).toMatchObject({ name: 'read_file', ok: true, summary: 'src/server.js (4 lines)' });
    expect(events.at(-1).status).toBe('done');
    const runId = events[0].runId;
    expect(events.every((e) => e.runId === runId)).toBe(true);

    const list = await request(app).get('/api/v1/agent/runs').set('Cookie', cookie).expect(200);
    expect(list.body.data.runs[0]).toMatchObject({ _id: runId, status: 'done', stepCount: 2 });

    const one = await request(app).get(`/api/v1/agent/runs/${runId}`).set('Cookie', cookie).expect(200);
    expect(one.body.data.run.answer).toContain('SQL injection');
    expect(one.body.data.run.steps.map((s) => s.name)).toEqual(['get_repo_overview', 'read_file']);

    await request(app).delete(`/api/v1/agent/runs/${runId}`).set('Cookie', cookie).expect(200);
    await request(app).get(`/api/v1/agent/runs/${runId}`).set('Cookie', cookie).expect(404);
  });

  test('rejects empty and overlong tasks', async () => {
    const socket = open();
    const messages = await new Promise((resolve) => {
      const got = [];
      socket.on('connected_status', () => {
        socket.emit('agent_run', { task: '   ' });
        socket.emit('agent_run', { task: 'x'.repeat(1001) });
      });
      socket.on('agent_event', (e) => {
        got.push(e.message);
        if (got.length === 2) resolve(got);
      });
    });
    socket.close();
    expect(messages[0]).toMatch(/Describe what you want/);
    expect(messages[1]).toMatch(/under 1000 characters/);
  });

  test('lists the available tools', async () => {
    const res = await request(app).get('/api/v1/agent/tools').set('Cookie', cookie).expect(200);
    expect(res.body.data.tools.map((t) => t.name)).toEqual(AGENT_TOOLS.map((t) => t.function.name));
    await request(app).get('/api/v1/agent/tools').expect(401);
  });
});
