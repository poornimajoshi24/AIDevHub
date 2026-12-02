// Runs before every test file (see "jest.setupFiles" in package.json).
process.env.NODE_ENV = 'test';
process.env.ACCESS_TOKEN_SECRET = 'test-access-secret-that-is-at-least-32-characters-long';
process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret-that-is-at-least-32-characters-long';
process.env.LLM_API_KEY = 'test-llm-key';
process.env.LLM_BASE_URL = 'https://llm.test/v1';
process.env.LLM_MODEL = 'test-model';
process.env.GITHUB_API_BASE = 'https://gh.test';
process.env.REDIS_URI = 'redis://127.0.0.1:1'; // unreachable: the app falls back to in-memory cache
process.env.REDIS_PORT = '1';
