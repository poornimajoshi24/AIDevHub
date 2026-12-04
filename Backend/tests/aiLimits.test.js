import request from 'supertest';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';

process.env.TEST_AI_LIMITS = '1'; // turn the per-user AI limit on for this file
let app;

beforeAll(async () => {
  ({ app } = await import('../src/app.js'));
  await connectTestDb('limits');
});
afterAll(() => disconnectTestDb());

test('each user gets at most 15 repository audits per hour', async () => {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Limit Tester', email: `limit.${Date.now()}@example.com`, password: 'CorrectHorse42' });
  const cookie = res.headers['set-cookie'];

  // Invalid URLs fail fast (400) but still count towards the limit.
  for (let i = 0; i < 15; i += 1) {
    const r = await request(app).post('/api/v1/github/audit').set('Cookie', cookie).send({ repoUrl: 'not a url' });
    expect(r.statusCode).toBe(400);
  }
  const blocked = await request(app).post('/api/v1/github/audit').set('Cookie', cookie).send({ repoUrl: 'not a url' });
  expect(blocked.statusCode).toBe(429);
  expect(blocked.body.message).toMatch(/up to 15 repository audits per hour/);
});
