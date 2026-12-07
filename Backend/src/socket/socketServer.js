import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { User } from '../models/User.model.js';
import { Resume } from '../models/Resume.model.js';
import { GithubAudit } from '../models/GithubAudit.model.js';
import { streamChatCompletion, isLLMConfigured } from '../services/llm.js';
import { registerAgentHandlers } from './agentHandlers.js';

let io = null;

const MAX_HISTORY = 12; // messages kept per conversation (6 back-and-forths)
const MAX_MESSAGE_LENGTH = 4000;
const RATE_LIMIT = { windowMs: 60_000, max: 15 }; // messages per user per minute

const parseCookies = (cookieHeader) => {
  const cookies = {};
  if (!cookieHeader) return cookies;
  cookieHeader.split(';').forEach((cookie) => {
    const [key, ...rest] = cookie.split('=');
    cookies[key.trim()] = decodeURIComponent(rest.join('='));
  });
  return cookies;
};

/** Only logged-in users may connect: the chat uses a paid/limited AI API. */
const socketAuthMiddleware = async (socket, next) => {
  try {
    const cookies = parseCookies(socket.handshake.headers.cookie);
    const token = socket.handshake.auth?.token || cookies.accessToken;
    if (!token) return next(new Error('unauthorized'));

    const decoded = jwt.verify(token, config.jwt.accessSecret);
    const user = await User.findById(decoded?._id).select('_id name isVerified');
    if (!user) return next(new Error('unauthorized'));
    if (!user.isVerified) return next(new Error('unverified'));

    socket.user = user;
    return next();
  } catch {
    return next(new Error('unauthorized'));
  }
};

const SYSTEM_PROMPT = `You are the AIDevHub assistant: a helpful senior software engineer mentoring a student developer.
Answer programming, debugging, system design, resume and interview questions clearly and correctly.
Use Markdown: short paragraphs, bullet lists, and fenced code blocks with a language tag.
If you are unsure, say so instead of guessing. Keep answers focused; do not pad them.`;

/** A short summary of the user's own latest analyses, so the assistant can refer to them. */
async function userContext(userId) {
  const [resume, audit] = await Promise.all([
    Resume.findOne({ user: userId }).sort('-createdAt').select('targetRole overallScore skillGaps detectedSkills').lean(),
    GithubAudit.findOne({ user: userId }).sort('-createdAt').select('repoName qualityScore metrics').lean(),
  ]);
  const parts = [];
  if (resume) {
    parts.push(
      `Latest resume analysis: score ${resume.overallScore}/100 for "${resume.targetRole || 'software engineer'}". ` +
        `Skills: ${(resume.detectedSkills || []).slice(0, 15).join(', ')}. ` +
        `Gaps: ${(resume.skillGaps || []).map((g) => g.skill).join(', ')}.`
    );
  }
  if (audit) {
    parts.push(`Latest repo audit: ${audit.repoName}, quality ${audit.qualityScore}/100 (${Object.entries(audit.metrics || {}).map(([k, v]) => `${k} ${v}`).join(', ')}).`);
  }
  return parts.length ? `Context about this user (use only if relevant):\n${parts.join('\n')}` : '';
}

export const initSocketServer = (httpServer) => {
  io = new Server(httpServer, {
    cors: { origin: config.corsOrigin.split(',').map((o) => o.trim()), credentials: true },
  });

  io.use(socketAuthMiddleware);

  io.on('connection', (socket) => {
    const userId = socket.user._id.toString();
    socket.join(`user_${userId}`);

    const history = [];
    const sentAt = [];
    let busy = false;
    let abort = null;

    socket.emit('connected_status', { connected: true, aiConfigured: isLLMConfigured() });

    socket.on('send_chat_message', async (payload) => {
      const message = String(payload?.message || '').trim().slice(0, MAX_MESSAGE_LENGTH);
      if (!message) return;

      if (!isLLMConfigured()) {
        socket.emit('ai_error', { message: 'AI chat is not configured on the server (missing LLM_API_KEY).' });
        return;
      }
      if (busy) {
        socket.emit('ai_error', { message: 'Please wait for the current answer to finish.' });
        return;
      }
      const now = Date.now();
      while (sentAt.length && now - sentAt[0] > RATE_LIMIT.windowMs) sentAt.shift();
      if (sentAt.length >= RATE_LIMIT.max) {
        socket.emit('ai_error', { message: 'Too many messages. Wait a minute and try again.' });
        return;
      }
      sentAt.push(now);

      busy = true;
      abort = new AbortController();
      history.push({ role: 'user', content: message });

      try {
        const context = await userContext(socket.user._id);
        const messages = [
          { role: 'system', content: SYSTEM_PROMPT + (context ? `\n\n${context}` : '') },
          ...history.slice(-MAX_HISTORY),
        ];
        const reply = await streamChatCompletion({
          messages,
          signal: abort.signal,
          onToken: (chunk) => socket.emit('ai_stream_chunk', { chunk, isComplete: false }),
        });
        history.push({ role: 'assistant', content: reply });
        socket.emit('ai_stream_chunk', { chunk: '', isComplete: true });
      } catch (error) {
        history.pop(); // drop the unanswered question
        logger.warn(`AI chat error for user ${userId}: ${error.message}`);
        socket.emit('ai_error', { message: error.message || 'The AI request failed.' });
      } finally {
        busy = false;
        abort = null;
      }
    });

    socket.on('stop_generation', () => abort?.abort());

    socket.on('clear_chat', () => {
      history.length = 0;
    });

    socket.on('disconnect', () => abort?.abort());

    registerAgentHandlers(socket);
  });

  return io;
};

export const getIo = () => {
  if (!io) throw new Error('Socket.IO server has not been initialized.');
  return io;
};

/** Pushes a notification to every open tab of one user. */
export const sendLiveNotification = (userId, notification) => {
  if (io) {
    io.to(`user_${userId}`).emit('notification_event', { ...notification, receivedAt: new Date().toISOString() });
  }
};
