import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square, RotateCcw } from 'lucide-react';
import { openChatSocket } from '../services/chatSocket';
import { Markdown } from '../components/Markdown';
import { Alert, Button } from '../components/ui';

const STARTERS = [
  'Explain the difference between authentication and authorization with an example.',
  'How should I explain my biggest project in a 2-minute interview answer?',
  'Review this approach: storing JWTs in localStorage vs HttpOnly cookies.',
  'Which skill gaps from my latest resume review should I fix first?',
];

export default function Assistant() {
  const [messages, setMessages] = useState([]); // { role: 'user' | 'assistant', content }
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState('connecting'); // connecting | ready | offline
  const [error, setError] = useState('');
  const chat = useRef(null);
  const bottom = useRef(null);

  useEffect(() => {
    chat.current = openChatSocket({
      onReady: () => setStatus('ready'),
      onChunk: (chunk, isComplete) => {
        if (chunk) {
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last?.role === 'assistant' && last.streaming) next[next.length - 1] = { ...last, content: last.content + chunk };
            else next.push({ role: 'assistant', content: chunk, streaming: true });
            return next;
          });
        }
        if (isComplete) {
          setStreaming(false);
          setMessages((prev) => prev.map((m) => ({ ...m, streaming: false })));
        }
      },
      onError: (message) => {
        setError(message);
        setStreaming(false);
        setMessages((prev) => prev.map((m) => ({ ...m, streaming: false })));
      },
      onDisconnect: () => setStatus('offline'),
    });
    return () => chat.current?.close();
  }, []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const send = (text) => {
    const message = text.trim();
    if (!message || streaming || status !== 'ready') return;
    setError('');
    setMessages((prev) => [...prev, { role: 'user', content: message }]);
    setInput('');
    setStreaming(true);
    chat.current.send(message);
  };

  const reset = () => {
    chat.current.clear();
    setMessages([]);
    setError('');
  };

  return (
    <div className="flex min-h-[calc(100vh-8rem)] flex-col">
      <header className="mb-6 flex items-end justify-between gap-4 border-b border-line pb-6">
        <div>
          <h1 className="text-2xl font-semibold">Assistant</h1>
          <p className="mt-1 text-muted">Ask about code, system design or interviews. It can see your latest resume and repository results.</p>
        </div>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={reset} disabled={streaming}>
            <RotateCcw className="h-4 w-4" aria-hidden /> New chat
          </Button>
        )}
      </header>

      <div className="flex-1" aria-live="polite">
        {messages.length === 0 ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {STARTERS.map((s) => (
              <button
                key={s}
                onClick={() => send(s)}
                disabled={status !== 'ready'}
                className="rounded-md border border-line p-3 text-left text-sm text-muted hover:border-accent hover:text-ink disabled:opacity-60"
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {messages.map((m, i) =>
              m.role === 'user' ? (
                <div key={i} className="self-end max-w-[85%] whitespace-pre-wrap rounded-md bg-surface px-4 py-2.5 text-[0.95rem]">
                  {m.content}
                </div>
              ) : (
                <div key={i} className="max-w-prose">
                  <Markdown>{m.content}</Markdown>
                  {m.streaming && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-accent align-middle" aria-hidden />}
                </div>
              )
            )}
            {streaming && messages[messages.length - 1]?.role === 'user' && <p className="text-sm text-muted">Thinking</p>}
          </div>
        )}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-0 mt-6 bg-paper pb-2 pt-3">
        {error && (
          <div className="mb-3">
            <Alert>{error}</Alert>
          </div>
        )}
        {status === 'offline' && !error && (
          <div className="mb-3">
            <Alert tone="warn">Disconnected from the server. Refresh the page to reconnect.</Alert>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex items-end gap-2 rounded-md border border-line p-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20"
        >
          <label htmlFor="message" className="sr-only">
            Message
          </label>
          <textarea
            id="message"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={status === 'ready' ? 'Ask a question. Shift + Enter for a new line.' : 'Connecting'}
            className="max-h-48 min-h-[2.25rem] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm focus:outline-none"
            maxLength={4000}
          />
          {streaming ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => chat.current.stop()} aria-label="Stop answer">
              <Square className="h-3.5 w-3.5" aria-hidden /> Stop
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!input.trim() || status !== 'ready'} aria-label="Send">
              <ArrowUp className="h-4 w-4" aria-hidden />
            </Button>
          )}
        </form>
      </div>
    </div>
  );
}
