// Email verification and password reset, with email delivery switched on (Brevo API mocked).
import request from 'supertest';
import { installFetchMock, jsonResponse } from './helpers/fetchMock.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';

process.env.BREVO_API_KEY = 'test-brevo-key';
process.env.EMAIL_FROM = 'noreply@example.com';

const mock = installFetchMock();
let app;
let User;
const inbox = []; // { to, subject, code }

const lastCodeFor = (email) => [...inbox].reverse().find((m) => m.to === email)?.code;

beforeAll(async () => {
  ({ app } = await import('../src/app.js'));
  ({ User } = await import('../src/models/User.model.js'));
  await connectTestDb('email');
});
beforeEach(() => {
  mock.reset();
  mock.on('https://api.brevo.com/', (url, options) => {
    const body = JSON.parse(options.body);
    expect(options.headers['api-key']).toBe('test-brevo-key');
    inbox.push({ to: body.to[0].email, subject: body.subject, code: body.textContent.match(/\b(\d{6})\b/)[1] });
    return jsonResponse({ messageId: 'x' }, 201);
  });
});
afterAll(async () => {
  mock.restore();
  await disconnectTestDb();
});

const register = async (email) => {
  const res = await request(app).post('/api/v1/auth/register').send({ name: 'Mail Tester', email, password: 'CorrectHorse42' });
  return { res, cookie: res.headers['set-cookie'] };
};

describe('Email verification', () => {
  const email = `verify.${Date.now()}@example.com`;
  let cookie;

  test('sign-up emails a 6-digit code and starts unverified', async () => {
    const out = await register(email);
    cookie = out.cookie;
    expect(out.res.statusCode).toBe(201);
    expect(out.res.body.data.verificationRequired).toBe(true);
    expect(out.res.body.data.user.isVerified).toBe(false);
    expect(lastCodeFor(email)).toMatch(/^\d{6}$/);
  });

  test('features are blocked until the email is verified', async () => {
    const res = await request(app).get('/api/v1/resumes').set('Cookie', cookie);
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/Verify your email/);
  });

  test('a wrong code is rejected, the right one verifies', async () => {
    const wrong = await request(app).post('/api/v1/auth/verify-email').set('Cookie', cookie).send({ code: '000000' === lastCodeFor(email) ? '111111' : '000000' });
    expect(wrong.statusCode).toBe(400);

    const ok = await request(app).post('/api/v1/auth/verify-email').set('Cookie', cookie).send({ code: lastCodeFor(email) });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.data.user.isVerified).toBe(true);

    const res = await request(app).get('/api/v1/resumes').set('Cookie', cookie);
    expect(res.statusCode).toBe(200);
  });

  test('resending is limited to once a minute', async () => {
    const other = await register(`resend.${Date.now()}@example.com`);
    const res = await request(app).post('/api/v1/auth/resend-verification').set('Cookie', other.cookie);
    expect(res.statusCode).toBe(429);
    expect(res.body.message).toMatch(/wait \d+ seconds/);
  });

  test('the code locks after 5 wrong attempts', async () => {
    const e = `lock.${Date.now()}@example.com`;
    const { cookie: c } = await register(e);
    const good = lastCodeFor(e);
    const bad = good === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i += 1) await request(app).post('/api/v1/auth/verify-email').set('Cookie', c).send({ code: bad });
    const res = await request(app).post('/api/v1/auth/verify-email').set('Cookie', c).send({ code: good });
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/Too many wrong attempts/);
  });

  test('codes are stored hashed, never in plain text', async () => {
    const user = await User.findOne({ email }).select('+emailCode.hash');
    const fresh = await User.findOne({ email: { $regex: /^lock\./ } }).select('+emailCode.hash');
    expect(user.emailCode?.hash).toBeUndefined(); // cleared after use
    expect(fresh.emailCode.hash).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('Password reset', () => {
  const email = `reset.${Date.now()}@example.com`;

  beforeAll(async () => {
    await register(email);
  });

  test('answers the same for unknown emails and sends nothing', async () => {
    const before = inbox.length;
    const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'nobody-here@example.com' });
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toMatch(/If an account exists/);
    expect(inbox.length).toBe(before);
  });

  test('resets the password with the emailed code and logs in', async () => {
    const sent = await request(app).post('/api/v1/auth/forgot-password').send({ email: email.toUpperCase() });
    expect(sent.statusCode).toBe(200);
    const code = lastCodeFor(email);

    const wrong = await request(app).post('/api/v1/auth/reset-password').send({ email, code: code === '999999' ? '888888' : '999999', password: 'NewPassword99' });
    expect(wrong.statusCode).toBe(400);

    const ok = await request(app).post('/api/v1/auth/reset-password').send({ email, code, password: 'NewPassword99' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.data.user.isVerified).toBe(true);
    expect(ok.headers['set-cookie'].some((c) => c.startsWith('accessToken='))).toBe(true);

    const oldLogin = await request(app).post('/api/v1/auth/login').send({ email, password: 'CorrectHorse42' });
    const newLogin = await request(app).post('/api/v1/auth/login').send({ email, password: 'NewPassword99' });
    expect(oldLogin.statusCode).toBe(401);
    expect(newLogin.statusCode).toBe(200);
  });

  test('a used code cannot be used again', async () => {
    const res = await request(app).post('/api/v1/auth/reset-password').send({ email, code: lastCodeFor(email), password: 'Another123' });
    expect(res.statusCode).toBe(400);
  });

  test('reports email delivery failures clearly', async () => {
    mock.reset();
    mock.on('https://api.brevo.com/', () => jsonResponse({ message: 'down' }, 500));
    const e = `fail.${Date.now()}@example.com`;
    const { cookie } = await register(e); // sign-up still succeeds
    await User.updateOne({ email: e }, { $set: { 'emailCode.sentAt': new Date(0) } });
    const res = await request(app).post('/api/v1/auth/resend-verification').set('Cookie', cookie);
    expect(res.statusCode).toBe(503);
    expect(res.body.message).toMatch(/could not send the email/);
  });
});
