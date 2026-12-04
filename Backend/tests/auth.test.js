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

  test('rejects duplicate email', async () => {
    const res = await request(app).post('/api/v1/auth/register').send(testUser);
    expect(res.statusCode).toBe(409);
  });

  test('rejects a wrong password', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: testUser.email, password: 'wrong-password' });
    expect(res.statusCode).toBe(401);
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
    await new Promise((r) => setTimeout(r, 1100)); // new token gets a different iat
    await request(app).post('/api/v1/auth/refresh-token').set('Cookie', oldRefresh);
    const reuse = await request(app).post('/api/v1/auth/refresh-token').set('Cookie', oldRefresh);
    expect(reuse.statusCode).toBe(401);
  });
});
