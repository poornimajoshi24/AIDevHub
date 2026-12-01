import fs from 'fs';
import request from 'supertest';
import { app } from '../src/app.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';
import { installFetchMock, llmResponse } from './helpers/fetchMock.js';

const resumeText = fs.readFileSync(new URL('./fixtures/resume.txt', import.meta.url));
const mock = installFetchMock();
let cookie;

beforeAll(async () => {
  await connectTestDb('resumes');
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Resume Tester', email: `resume.${Date.now()}@example.com`, password: 'CorrectHorse42' });
  cookie = res.headers['set-cookie'];
});
afterEach(() => mock.reset());
afterAll(async () => {
  mock.restore();
  await disconnectTestDb();
});

describe('Resumes API', () => {
  test('starts empty', async () => {
    const res = await request(app).get('/api/v1/resumes').set('Cookie', cookie);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.pagination.total).toBe(0);
  });

  test('analyzes an uploaded resume with the LLM and stores the result', async () => {
    mock.on('https://llm.test/', (url, options) => {
      const prompt = JSON.parse(options.body).messages[1].content;
      expect(prompt).toContain('Target role: Backend Intern');
      expect(prompt).toContain('Reduced API response time by 35%');
      return llmResponse({
        summary: 'Solid early-career resume.',
        detectedSkills: ['React', 'Node.js', 'Redis'],
        keywordsFound: ['Node.js', 'Express', 'MongoDB', 'REST API'],
        keywordsMissing: ['SQL'],
        impactScore: 82,
        relevanceScore: 78,
        skillGaps: [{ skill: 'SQL', priority: 'High', reason: 'Most backend roles use relational databases.' }],
        tips: [{ category: 'Impact', type: 'suggestion', text: 'Mention how many users the Expense Splitter has.' }],
      });
    });

    const res = await request(app)
      .post('/api/v1/resumes/upload')
      .set('Cookie', cookie)
      .field('targetRole', 'Backend Intern')
      .attach('resume', resumeText, { filename: 'riya.txt', contentType: 'text/plain' });

    expect(res.statusCode).toBe(201);
    const r = res.body.data.resume;
    expect(r.detectedSkills).toEqual(['React', 'Node.js', 'Redis']);
    expect(r.breakdown.impact).toBe(82);
    expect(r.atsScore.keywordsMissing).toEqual(['SQL']);
    expect(r.signals.sections.experience).toBe(true);
    expect(r.overallScore).toBeGreaterThan(50);
    expect(r.model).toBe('test-model');
  });

  test('lists the stored analysis', async () => {
    const res = await request(app).get('/api/v1/resumes').set('Cookie', cookie);
    expect(res.body.data.resumes).toHaveLength(1);
  });

  test('rejects uploads without a file or with an unsupported type', async () => {
    const none = await request(app).post('/api/v1/resumes/upload').set('Cookie', cookie);
    expect(none.statusCode).toBe(400);

    const image = await request(app)
      .post('/api/v1/resumes/upload')
      .set('Cookie', cookie)
      .attach('resume', Buffer.from('fake'), { filename: 'cv.png', contentType: 'image/png' });
    expect(image.statusCode).toBe(400);
  });

  test('passes AI provider failures through as a clear error', async () => {
    mock.on('https://llm.test/', () => new Response('overloaded', { status: 503 }));
    const res = await request(app)
      .post('/api/v1/resumes/upload')
      .set('Cookie', cookie)
      .attach('resume', resumeText, { filename: 'riya.txt', contentType: 'text/plain' });
    expect(res.statusCode).toBe(502);
    expect(res.body.message).toMatch(/AI provider returned 503/);
  });

  test('requires login', async () => {
    const res = await request(app).get('/api/v1/resumes');
    expect(res.statusCode).toBe(401);
  });
});
