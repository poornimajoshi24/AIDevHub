import request from 'supertest';
import { app } from '../src/app.js';
import { User } from '../src/models/User.model.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';

beforeAll(() => connectTestDb('auth'));
afterAll(() => disconnectTestDb());

describe('Auth API', () => {
  const testUser = { name: 'Test User', email: `auth.${Date.now()}@example.com`, password: 'CorrectHorse42' };
  let cookie;

  test('registers a user and sets HttpOnly cookies without returning tokens in the body', async () => {
    const res = await request(app).post('/api/v1/auth/register').send(testUser);
    expect(res.statusCode).toBe(201);
    expect(res.body.data.user.email).toBe(testUser.email);
    expect(res.body.data.accessToken).toBeUndefined();
    expect(res.body.data.user.password).toBeUndefined();
    expect(res.body.data.user.refreshToken).toBeUndefined();
    expect(res.headers['set-cookie'].join(';')).toMatch(/HttpOnly/i);
    cookie = res.headers['set-cookie'];
  });

  test('ignores a role sent by the client (no self-registration as admin)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Mallory', email: `mallory.${Date.now()}@example.com`, password: 'CorrectHorse42', role: 'admin' });
    expect(res.statusCode).toBe(201);
    const stored = await User.findOne({ email: res.body.data.user.email });
    expect(stored.role).toBe('developer');
  });

  test('rejects short passwords and invalid emails', async () => {
    const short = await request(app).post('/api/v1/auth/register').send({ name: 'A', email: 'a@b.co', password: '123' });
    expect(short.statusCode).toBe(400);
    const badEmail = await request(app).post('/api/v1/auth/register').send({ name: 'A', email: 'nope', password: 'CorrectHorse42' });
    expect(badEmail.statusCode).toBe(400);
  });

  test('rejects a duplicate email with a helpful message', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ ...testUser, email: testUser.email.toUpperCase() });
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toMatch(/already exists/);
  });

  test('rejects a wrong password and an unknown email with the same message', async () => {
    const wrong = await request(app).post('/api/v1/auth/login').send({ email: testUser.email, password: 'wrong-password1' });
    const unknown = await request(app).post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'wrong-password1' });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  test('accepts the email in any letter case', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: `  ${testUser.email.toUpperCase()} `, password: testUser.password });
    expect(res.statusCode).toBe(200);
  });

  test('requires a letter and a number in the password', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'A', email: `p${Date.now()}@ex.com`, password: 'onlyletters' });
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/letter and one number/);
  });

  test('without an email provider, accounts are verified automatically', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'Auto', email: `auto.${Date.now()}@example.com`, password: 'CorrectHorse42' });
    expect(res.body.data.verificationRequired).toBe(false);
    expect(res.body.data.user.isVerified).toBe(true);
  });

  test('logs in with the right password', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: testUser.email, password: testUser.password });
    expect(res.statusCode).toBe(200);
    expect(res.body.data.user.name).toBe(testUser.name);
  });

  test('returns and updates the current profile', async () => {
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.statusCode).toBe(200);
    expect(me.body.data.user.email).toBe(testUser.email);

    const updated = await request(app).patch('/api/v1/auth/me').set('Cookie', cookie).send({ name: 'Renamed', githubUsername: '@octocat' });
    expect(updated.statusCode).toBe(200);
    expect(updated.body.data.user).toMatchObject({ name: 'Renamed', githubUsername: 'octocat' });
  });

  test('protected routes need a valid session', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.statusCode).toBe(401);
  });

  test('logs out', async () => {
    const res = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(res.statusCode).toBe(200);
  });
});

describe('Session refresh', () => {
  test('a refresh-token cookie issues new cookies that work for /me', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Refresher', email: `refresh.${Date.now()}@example.com`, password: 'CorrectHorse42' });
    const refreshCookie = reg.headers['set-cookie'].find((c) => c.startsWith('refreshToken='));

    const res = await request(app).post('/api/v1/auth/refresh-token').set('Cookie', refreshCookie);
    expect(res.statusCode).toBe(200);
    const cookies = res.headers['set-cookie'];
    expect(cookies.some((c) => c.startsWith('accessToken='))).toBe(true);

    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookies);
    expect(me.statusCode).toBe(200);
  });

  test('an old refresh token cannot be reused after rotation', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Rotator', email: `rotate.${Date.now()}@example.com`, password: 'CorrectHorse42' });
    const oldRefresh = reg.headers['set-cookie'].find((c) => c.startsWith('refreshToken='));
    await request(app).post('/api/v1/auth/refresh-token').set('Cookie', oldRefresh);
    const reuse = await request(app).post('/api/v1/auth/refresh-token').set('Cookie', oldRefresh);
    expect(reuse.statusCode).toBe(401);
  });
});

test('two refresh tokens issued in the same second are different', async () => {
  const { User } = await import('../src/models/User.model.js');
  const user = new User({ name: 'X', email: 'x@example.com', password: 'CorrectHorse42' });
  expect(user.generateRefreshToken()).not.toBe(user.generateRefreshToken());
});
