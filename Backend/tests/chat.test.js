import http from 'http';
import request from 'supertest';
import { io as connect } from 'socket.io-client';
import { app } from '../src/app.js';
import { initSocketServer } from '../src/socket/socketServer.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';
import { installFetchMock, textResponse } from './helpers/fetchMock.js';

const mock = installFetchMock();
let server;
let url;
let cookie;

beforeAll(async () => {
  await connectTestDb('chat');
  server = http.createServer(app);
  initSocketServer(server);
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${server.address().port}`;
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Chat Tester', email: `chat.${Date.now()}@example.com`, password: 'CorrectHorse42' });
  cookie = res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
});
afterAll(async () => {
  mock.restore();
  await new Promise((resolve) => server.close(resolve));
  await disconnectTestDb();
});

const open = (headers = {}) => connect(url, { transports: ['websocket'], extraHeaders: headers, reconnection: false });

test('rejects connections without a session', (done) => {
  const socket = open();
  socket.on('connect_error', (err) => {
    expect(err.message).toBe('unauthorized');
    socket.close();
    done();
  });
});

test('streams a real model reply to a logged-in user', (done) => {
  mock.on('https://llm.test/', (u, options) => {
    const body = JSON.parse(options.body);
    expect(body.stream).toBe(true);
    expect(body.messages.at(-1)).toEqual({ role: 'user', content: 'What is a closure?' });
    return textResponse(
      ['data: {"choices":[{"delta":{"content":"A closure is "}}]}', 'data: {"choices":[{"delta":{"content":"a function..."}}]}', 'data: [DONE]', ''].join('\n')
    );
  });

  const socket = open({ Cookie: cookie });
  let text = '';
  socket.on('connected_status', (status) => {
    expect(status.aiConfigured).toBe(true);
    socket.emit('send_chat_message', { message: 'What is a closure?' });
  });
  socket.on('ai_stream_chunk', ({ chunk, isComplete }) => {
    text += chunk;
    if (isComplete) {
      expect(text).toBe('A closure is a function...');
      socket.close();
      done();
    }
  });
  socket.on('ai_error', (e) => done(new Error(e.message)));
});
