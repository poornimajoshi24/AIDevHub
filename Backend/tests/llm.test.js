import { parseJsonResponse, streamChatCompletion, chatCompletionJSON } from '../src/services/llm.js';
import { installFetchMock, llmResponse, textResponse } from './helpers/fetchMock.js';

const mock = installFetchMock();
afterEach(() => mock.reset());
afterAll(() => mock.restore());

test('parseJsonResponse tolerates code fences and extra text', () => {
  expect(parseJsonResponse('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  expect(parseJsonResponse('Here you go: {"a":2} hope it helps')).toEqual({ a: 2 });
  expect(() => parseJsonResponse('no json')).toThrow(/malformed JSON/);
});

test('chatCompletionJSON sends the model, key and JSON mode', async () => {
  mock.on('https://llm.test/v1/chat/completions', () => llmResponse({ ok: true }));
  const out = await chatCompletionJSON({ messages: [{ role: 'user', content: 'hi' }] });
  expect(out).toEqual({ ok: true });
  const body = JSON.parse(mock.calls[0].options.body);
  expect(body.model).toBe('test-model');
  expect(body.response_format).toEqual({ type: 'json_object' });
  expect(mock.calls[0].options.headers.Authorization).toBe('Bearer test-llm-key');
});

test('provider errors become readable API errors', async () => {
  mock.on('https://llm.test/', () => textResponse('rate limited', 429));
  await expect(chatCompletionJSON({ messages: [] })).rejects.toMatchObject({ statusCode: 429 });
});

test('streamChatCompletion parses server-sent events', async () => {
  const sse = [
    'data: {"choices":[{"delta":{"content":"Hel"}}]}',
    'data: {"choices":[{"delta":{"content":"lo"}}]}',
    'data: [DONE]',
    '',
  ].join('\n');
  mock.on('https://llm.test/', () => textResponse(sse));
  const tokens = [];
  const full = await streamChatCompletion({ messages: [], onToken: (t) => tokens.push(t) });
  expect(tokens).toEqual(['Hel', 'lo']);
  expect(full).toBe('Hello');
});

test('a missing model gets a clear message that names LLM_MODEL', async () => {
  mock.on('https://llm.test/', () =>
    textResponse('{"error":{"message":"The model `x` does not exist or you do not have access to it.","code":"model_not_found"}}', 404)
  );
  await expect(chatCompletionJSON({ messages: [] })).rejects.toThrow(/LLM_MODEL/);
});

test('retries without JSON mode when the provider rejects its own JSON', async () => {
  let calls = 0;
  mock.on('https://llm.test/', (u, options) => {
    calls += 1;
    const body = JSON.parse(options.body);
    if (body.response_format) {
      return textResponse('{"error":{"message":"Failed to generate JSON.","code":"json_validate_failed"}}', 400);
    }
    return llmResponse('Here is the review:\n{"summary":"ok"}');
  });
  await expect(chatCompletionJSON({ messages: [] })).resolves.toEqual({ summary: 'ok' });
  expect(calls).toBe(2);
});
