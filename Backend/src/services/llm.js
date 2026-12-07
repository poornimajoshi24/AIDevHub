import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Minimal client for any OpenAI-compatible Chat Completions API
 * (Groq, OpenAI, OpenRouter, a local Ollama server, ...).
 * Uses Node's built-in fetch, so there is no SDK dependency.
 */

export const isLLMConfigured = () => Boolean(config.llm.apiKey);

export const llmInfo = () => ({ configured: isLLMConfigured(), model: config.llm.model });

/**
 * gpt-oss models "think" before answering, and those reasoning tokens count towards max_tokens.
 * Low effort keeps answers fast and leaves room for the actual reply.
 */
function reasoningOptions() {
  return /gpt-oss/i.test(config.llm.model) ? { reasoning_effort: 'low' } : {};
}

function assertConfigured() {
  if (!isLLMConfigured()) {
    throw new ApiError(503, 'AI features are not configured. Set LLM_API_KEY in Backend/.env (see README).');
  }
}

async function post(body, signal) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.llm.timeoutMs);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

  let response;
  try {
    response = await fetch(`${config.llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.llm.apiKey}`,
      },
      body: JSON.stringify({ model: config.llm.model, ...reasoningOptions(), ...body }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    const reason = error.name === 'AbortError' ? 'timed out' : error.message;
    throw new ApiError(502, `AI provider request failed: ${reason}`);
  }

  if (!response.ok) {
    clearTimeout(timeout);
    const text = await response.text().catch(() => '');
    if (/model_not_found|does not exist or you do not have access/i.test(text)) {
      throw new ApiError(
        502,
        `The AI model "${config.llm.model}" is not available for this API key. Set LLM_MODEL to a model listed by your provider (see README).`
      );
    }
    if (response.status === 429) {
      // Groq says "Please try again in 16.6s"; other providers send a Retry-After header.
      const hinted = Number(text.match(/try again in ([\d.]+)\s*s/i)?.[1] || response.headers.get('retry-after'));
      const seconds = Number.isFinite(hinted) && hinted > 0 ? Math.ceil(hinted) : 20;
      const perMinute = /tokens per minute|TPM/i.test(text);
      const error = new ApiError(
        429,
        perMinute
          ? `The AI provider's per-minute token limit was reached (free plans allow only a few requests a minute). Try again in about ${seconds} seconds.`
          : `The AI provider's rate limit was reached. Try again in about ${seconds} seconds.`
      );
      error.retryAfterMs = seconds * 1000;
      throw error;
    }
    throw new ApiError(502, `AI provider returned ${response.status}: ${text.slice(0, 300)}`);
  }
  return { response, done: () => clearTimeout(timeout) };
}

/** Returns the assistant's reply as a string. */
export async function chatCompletion({ messages, temperature = 0.2, json = false, maxTokens = 4000 }) {
  assertConfigured();
  const { response, done } = await post({
    messages,
    temperature,
    max_tokens: maxTokens,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  });
  try {
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new ApiError(502, 'AI provider returned an empty response.');
    return content;
  } finally {
    done();
  }
}

/**
 * Asks for JSON and parses it. Some models occasionally fail the provider's strict JSON mode
 * (Groq answers 400 json_validate_failed), so we retry once without it; every prompt already
 * asks for JSON only, and parseJsonResponse tolerates text around the object.
 */
export async function chatCompletionJSON(options) {
  try {
    return parseJsonResponse(await chatCompletion({ ...options, json: true }));
  } catch (error) {
    const retryable = /json_validate_failed|malformed JSON/i.test(error.message);
    if (!retryable) throw error;
    return parseJsonResponse(await chatCompletion({ ...options, json: false }));
  }
}

/**
 * Streams the reply, calling onToken(text) for each chunk. Resolves with the full text.
 */
export async function streamChatCompletion({ messages, onToken, temperature = 0.4, maxTokens = 3000, signal }) {
  assertConfigured();
  const { response, done } = await post({ messages, temperature, max_tokens: maxTokens, stream: true }, signal);

  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  try {
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') return full;
        try {
          const token = JSON.parse(payload)?.choices?.[0]?.delta?.content;
          if (token) {
            full += token;
            onToken(token);
          }
        } catch {
          // Ignore keep-alive or partial lines.
        }
      }
    }
    return full;
  } finally {
    done();
  }
}

/**
 * One step of tool calling (OpenAI "tools" format, supported by Groq).
 * Returns the assistant message: { role, content, tool_calls? }. Send that message back in
 * `messages`, followed by one { role: 'tool', tool_call_id, content } per call.
 */
const MAX_RATE_LIMIT_WAIT_MS = 30_000;

/** Waits `ms`, but stops early (with an error) if the run is stopped. */
const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiError(499, 'Stopped.'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new ApiError(499, 'Stopped.'));
    }, { once: true });
  });

/**
 * Retries the two errors a tool-calling loop hits in practice:
 * - Groq's 400 "tool_use_failed" when the model writes a malformed tool call (retried once);
 * - 429 per-minute limits on free plans: waits the time the provider asks for (up to 30 s) and retries twice.
 * `onWait(seconds)` is called before each wait so the UI can say why it paused.
 */
export async function chatWithTools(options, attempt = 1) {
  try {
    return await requestWithTools(options);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (attempt < 2 && /tool_use_failed/.test(error.message)) return chatWithTools(options, attempt + 1);
    if (attempt <= 2 && error.statusCode === 429 && error.retryAfterMs && error.retryAfterMs <= MAX_RATE_LIMIT_WAIT_MS) {
      options.onWait?.(Math.ceil(error.retryAfterMs / 1000));
      await sleep(error.retryAfterMs + 500, options.signal);
      return chatWithTools(options, attempt + 1);
    }
    throw error;
  }
}

async function requestWithTools({ messages, tools, temperature = 0.2, maxTokens = 1500, signal }) {
  assertConfigured();
  const { response, done } = await post(
    { messages, ...(tools?.length ? { tools, tool_choice: 'auto' } : {}), temperature, max_tokens: maxTokens },
    signal
  );
  try {
    const data = await response.json();
    const message = data?.choices?.[0]?.message;
    if (!message) throw new ApiError(502, 'AI provider returned an empty response.');
    return {
      role: 'assistant',
      content: message.content || '',
      ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}),
    };
  } finally {
    done();
  }
}

/** Parses JSON from a model reply, tolerating ```json fences or extra text around it. */
export function parseJsonResponse(text) {
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new ApiError(502, 'AI provider returned malformed JSON. Please try again.');
  }
}
