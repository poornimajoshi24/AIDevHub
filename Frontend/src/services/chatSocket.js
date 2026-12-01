import { io } from 'socket.io-client';

/**
 * Opens an authenticated Socket.IO connection for the AI chat.
 * Auth uses the HttpOnly session cookie, so no token is handled in JavaScript.
 */
export function openChatSocket(handlers) {
  const socket = io(import.meta.env.VITE_API_BASE_URL || window.location.origin, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
  });

  socket.on('connected_status', (status) => handlers.onReady?.(status));
  socket.on('ai_stream_chunk', ({ chunk, isComplete }) => handlers.onChunk?.(chunk, isComplete));
  socket.on('ai_error', ({ message }) => handlers.onError?.(message));
  socket.on('connect_error', (err) =>
    handlers.onError?.(err.message === 'unauthorized' ? 'Your session expired. Log in again.' : 'Could not connect to the chat server.')
  );
  socket.on('disconnect', () => handlers.onDisconnect?.());

  return {
    send: (message) => socket.emit('send_chat_message', { message }),
    stop: () => socket.emit('stop_generation'),
    clear: () => socket.emit('clear_chat'),
    close: () => socket.close(),
  };
}
