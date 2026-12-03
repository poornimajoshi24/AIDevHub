import 'dotenv/config';
import crypto from 'crypto';

/**
 * Central place for configuration read from environment variables.
 * Import this module before anything that reads process.env.
 */

const isProduction = process.env.NODE_ENV === 'production';

function secret(name) {
  const value = process.env[name];
  if (value && value.length >= 32) return value;
  if (isProduction) {
    throw new Error(`${name} must be set to a random string of at least 32 characters in production.`);
  }
  // Development only: a random secret per process. Sessions reset on restart, which is fine locally.
  const generated = crypto.randomBytes(48).toString('hex');
  process.env[name] = generated;
  // eslint-disable-next-line no-console
  console.warn(`[config] ${name} not set (or too short); using a random development secret.`);
  return generated;
}

export const config = {
  isProduction,
  port: Number(process.env.PORT) || 5001,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/aidevhub',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  jwt: {
    accessSecret: secret('ACCESS_TOKEN_SECRET'),
    refreshSecret: secret('REFRESH_TOKEN_SECRET'),
    accessExpiry: process.env.ACCESS_TOKEN_EXPIRY || '15m',
    refreshExpiry: process.env.REFRESH_TOKEN_EXPIRY || '7d',
  },

  // Any OpenAI-compatible chat completions API. Defaults to Groq (free tier available).
  llm: {
    apiKey: process.env.LLM_API_KEY || '',
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
    // openai/gpt-oss-120b is available on Groq's free developer plan (llama-3.3-70b-versatile no longer is).
    model: process.env.LLM_MODEL || 'openai/gpt-oss-120b',
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 60000,
  },

  github: {
    // Optional. Without a token GitHub allows 60 API requests per hour per IP.
    token: process.env.GITHUB_TOKEN || '',
    apiBase: (process.env.GITHUB_API_BASE || 'https://api.github.com').replace(/\/$/, ''),
  },
};
