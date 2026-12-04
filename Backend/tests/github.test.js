import request from 'supertest';
import { app } from '../src/app.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';
import { installFetchMock, jsonResponse, textResponse, llmResponse } from './helpers/fetchMock.js';

const mock = installFetchMock();
let cookie;

const appSource = `import express from 'express';
const app = express();
app.get('/users', async (req, res) => {
  const users = await db.query('SELECT * FROM users WHERE name = ' + req.query.name);
  res.json(users);
});
export default app;
`.repeat(3);

function mockGitHub() {
  const repo = 'https://gh.test/repos/octo/demo';
  mock.on(`${repo}/languages`, () => jsonResponse({ JavaScript: 9000, CSS: 1000 }));
  mock.on(`${repo}/git/trees/`, () =>
    jsonResponse({
      truncated: false,
      tree: [
        { path: 'README.md', type: 'blob', size: 400 },
        { path: 'package.json', type: 'blob', size: 300 },
        { path: 'src', type: 'tree' },
        { path: 'src/server.js', type: 'blob', size: appSource.length },
        { path: '.env', type: 'blob', size: 40 },
      ],
    })
  );
  mock.on(`${repo}/commits`, () =>
    jsonResponse([
      { commit: { message: 'update', author: { date: '2026-11-30T09:00:00Z' } }, author: { login: 'octo' } },
      { commit: { message: 'Add users endpoint', author: { date: '2026-11-29T09:00:00Z' } }, author: { login: 'octo' } },
    ])
  );
  mock.on(`${repo}/readme`, () => textResponse('# Demo\nA tiny API.'));
  mock.on(`${repo}/contents/package.json`, () => textResponse(JSON.stringify({ scripts: { start: 'node src/server.js' } })));
  mock.on(`${repo}/contents/src/server.js`, () => textResponse(appSource));
  mock.on(/^https:\/\/gh\.test\/repos\/octo\/demo$/, () =>
    jsonResponse({
      full_name: 'octo/demo',
      html_url: 'https://github.com/octo/demo',
      description: 'Demo API',
      default_branch: 'main',
      stargazers_count: 3,
      forks_count: 1,
      open_issues_count: 0,
      language: 'JavaScript',
      license: null,
      pushed_at: new Date().toISOString(),
      archived: false,
    })
  );
}

beforeAll(async () => {
  await connectTestDb('github');
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Audit Tester', email: `audit.${Date.now()}@example.com`, password: 'CorrectHorse42' });
  cookie = res.headers['set-cookie'];
});
afterEach(() => mock.reset());
afterAll(async () => {
  mock.restore();
  await disconnectTestDb();
});

describe('GitHub audit API', () => {
  test('audits a repository with real checks and an AI review of its source', async () => {
    mockGitHub();
    mock.on('https://llm.test/', (url, options) => {
      const prompt = JSON.parse(options.body).messages[1].content;
      expect(prompt).toContain('--- src/server.js ---');
      expect(prompt).toContain('No .env files committed');
      return llmResponse({
        summary: 'A small Express API.',
        strengths: ['Simple structure'],
        suggestions: [
          { title: 'SQL injection in /users', severity: 'High', file: 'src/server.js', description: 'User input is concatenated into SQL.', codeSnippet: "db.query('SELECT * FROM users WHERE name = ?', [name])" },
        ],
        fileNotes: { 'src/server.js': 'Route handler with an injection risk' },
      });
    });

    const res = await request(app).post('/api/v1/github/audit').set('Cookie', cookie).send({ repoUrl: 'https://github.com/octo/demo' });
    expect(res.statusCode).toBe(201);
    const a = res.body.data.audit;
    expect(a.repoName).toBe('octo/demo');
    expect(a.languages[0]).toEqual(expect.objectContaining({ name: 'JavaScript', percent: 90 }));
    expect(a.checks.find((c) => c.label === 'No .env files committed').passed).toBe(false);
    expect(a.metrics.testing).toBe(0);
    expect(a.aiReviewed).toBe(true);
    expect(a.aiSuggestions[0]).toMatchObject({ severity: 'High', file: 'src/server.js' });
    expect(a.fileTree[0]).toMatchObject({ name: 'src/server.js', note: 'Route handler with an injection risk' });
    expect(a.contributions.find((d) => d.day === 'Mon').count).toBe(1);
  });

  test('still saves the checks when the AI review fails', async () => {
    mockGitHub();
    mock.on('https://llm.test/', () => new Response('upstream down', { status: 500 }));
    const res = await request(app).post('/api/v1/github/audit').set('Cookie', cookie).send({ repoUrl: 'octo/demo' });
    expect(res.statusCode).toBe(201);
    expect(res.body.data.audit.aiReviewed).toBe(false);
    expect(res.body.data.audit.aiError).toMatch(/AI provider returned 500/);
    expect(res.body.data.audit.checks.length).toBeGreaterThan(15);
  });

  test('returns 404 for repositories that do not exist', async () => {
    mock.on('https://gh.test/', () => jsonResponse({ message: 'Not Found' }, 404));
    const res = await request(app).post('/api/v1/github/audit').set('Cookie', cookie).send({ repoUrl: 'octo/missing' });
    expect(res.statusCode).toBe(404);
  });

  test('explains GitHub rate limits', async () => {
    mock.on('https://gh.test/', () => jsonResponse({ message: 'rate limit' }, 403, { 'x-ratelimit-remaining': '0' }));
    const res = await request(app).post('/api/v1/github/audit').set('Cookie', cookie).send({ repoUrl: 'octo/demo' });
    expect(res.statusCode).toBe(429);
    expect(res.body.message).toMatch(/GITHUB_TOKEN/);
  });

  test('validates the URL', async () => {
    const res = await request(app).post('/api/v1/github/audit').set('Cookie', cookie).send({ repoUrl: 'not a repo url' });
    expect(res.statusCode).toBe(400);
  });
});
