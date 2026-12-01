/**
 * Replaces global fetch with a router: register handlers per URL prefix.
 * Requests that match nothing fail loudly so tests never hit the network.
 */
export function installFetchMock() {
  const original = global.fetch;
  const routes = [];
  const calls = [];

  global.fetch = async (url, options = {}) => {
    const href = String(url);
    calls.push({ url: href, options });
    const route = routes.find((r) => (typeof r.match === 'string' ? href.startsWith(r.match) : r.match.test(href)));
    if (!route) throw new Error(`Unexpected fetch in test: ${href}`);
    return route.handler(href, options);
  };

  return {
    calls,
    on(match, handler) {
      routes.unshift({ match, handler });
    },
    reset() {
      routes.length = 0;
      calls.length = 0;
    },
    restore() {
      global.fetch = original;
    },
  };
}

export const jsonResponse = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export const textResponse = (body, status = 200) => new Response(body, { status });

/** A fake OpenAI-compatible completion that returns `content`. */
export const llmResponse = (content) =>
  jsonResponse({ choices: [{ message: { role: 'assistant', content: typeof content === 'string' ? content : JSON.stringify(content) } }] });
