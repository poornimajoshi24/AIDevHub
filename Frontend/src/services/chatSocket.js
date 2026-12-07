import { io } from 'socket.io-client';
import { refreshSession } from './apiClient.js';

/**
 * Opens an authenticated Socket.IO connection.
 * Auth uses the HttpOnly session cookie, so no token is handled in JavaScript.
 */
function connect({ onReady, onError, onDisconnect }) {
  const socket = io(import.meta.env.VITE_API_BASE_URL || window.location.origin, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
  });

  socket.on('connected_status', (status) => onReady?.(status));
  let retriedAuth = false;
  socket.on('connect_error', async (err) => {
    if (err.message === 'unauthorized' && !retriedAuth) {
      retriedAuth = true; // the access token may just have expired: refresh it once and reconnect
      if (await refreshSession()) {
        socket.connect();
        return;
      }
    }
    onError?.(err.message === 'unauthorized' ? 'Your session expired. Log in again.' : 'Could not connect to the server.');
  });
  socket.on('connect', () => {
    retriedAuth = false;
  });
  socket.on('disconnect', () => onDisconnect?.());
  return socket;
}

/** The streaming AI chat. */
export function openChatSocket(handlers) {
  const socket = connect(handlers);
  socket.on('ai_stream_chunk', ({ chunk, isComplete }) => handlers.onChunk?.(chunk, isComplete));
  socket.on('ai_error', ({ message }) => handlers.onError?.(message));

  return {
    send: (message) => socket.emit('send_chat_message', { message }),
    stop: () => socket.emit('stop_generation'),
    clear: () => socket.emit('clear_chat'),
    close: () => socket.close(),
  };
}

/**
 * Agent mode. `onEvent` receives every step as it happens:
 * started | thinking | tool_call | tool_result | answer | finished | error
 */
export function openAgentSocket(handlers) {
  const socket = connect(handlers);
  socket.on('agent_event', (event) => handlers.onEvent?.(event));

  return {
    run: (task) => socket.emit('agent_run', { task }),
    stop: () => socket.emit('agent_stop'),
    close: () => socket.close(),
  };
}
