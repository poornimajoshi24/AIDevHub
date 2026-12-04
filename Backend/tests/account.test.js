import request from 'supertest';
import { app } from '../src/app.js';
import { Resume } from '../src/models/Resume.model.js';
import { User } from '../src/models/User.model.js';
import { swaggerSpec } from '../src/docs/swagger.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';

beforeAll(() => connectTestDb('account'));
afterAll(() => disconnectTestDb());

const signup = async (password = 'CorrectHorse42') => {
  const email = `acct.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@example.com`;
  const res = await request(app).post('/api/v1/auth/register').send({ name: 'Account Tester', email, password });
  return { email, cookie: res.headers['set-cookie'], id: res.body.data.user._id };
};

describe('Change password', () => {
  test('needs the right current password and a strong new one', async () => {
    const { cookie } = await signup();
    const wrong = await request(app).post('/api/v1/auth/change-password').set('Cookie', cookie).send({ currentPassword: 'nope', newPassword: 'NewPassword99' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.body.message).toMatch(/current password is not correct/);

    const weak = await request(app).post('/api/v1/auth/change-password').set('Cookie', cookie).send({ currentPassword: 'CorrectHorse42', newPassword: 'short' });
    expect(weak.statusCode).toBe(400);
  });

  test('changes the password and signs out old sessions', async () => {
    const { email, cookie } = await signup();
    const res = await request(app).post('/api/v1/auth/change-password').set('Cookie', cookie).send({ currentPassword: 'CorrectHorse42', newPassword: 'NewPassword99' });
    expect(res.statusCode).toBe(200);

    const oldRefresh = cookie.find((c) => c.startsWith('refreshToken='));
    const reuse = await request(app).post('/api/v1/auth/refresh-token').set('Cookie', oldRefresh);
    expect(reuse.statusCode).toBe(401);

    const login = await request(app).post('/api/v1/auth/login').send({ email, password: 'NewPassword99' });
    expect(login.statusCode).toBe(200);
  });
});

describe('Delete account', () => {
  test('requires the password, then removes the user and their analyses', async () => {
    const { cookie, id } = await signup();
    await Resume.create({ user: id, fileName: 'cv.pdf' });

    const wrong = await request(app).delete('/api/v1/auth/me').set('Cookie', cookie).send({ password: 'wrong' });
    expect(wrong.statusCode).toBe(400);
    expect(await User.exists({ _id: id })).toBeTruthy();

    const res = await request(app).delete('/api/v1/auth/me').set('Cookie', cookie).send({ password: 'CorrectHorse42' });
    expect(res.statusCode).toBe(200);
    expect(await User.exists({ _id: id })).toBeFalsy();
    expect(await Resume.countDocuments({ user: id })).toBe(0);

    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.statusCode).toBe(401);
  });
});

test('API docs list every route the app serves', () => {
  const paths = Object.keys(swaggerSpec.paths);
  for (const p of ['/api/v1/auth/register', '/api/v1/auth/change-password', '/api/v1/resumes/upload', '/api/v1/github/audit', '/api/v1/health']) {
    expect(paths).toContain(p);
  }
});
