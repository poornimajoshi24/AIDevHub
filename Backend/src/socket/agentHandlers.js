import { logger } from '../config/logger.js';
import { AgentRun } from '../models/AgentRun.model.js';
import { isLLMConfigured, llmInfo } from '../services/llm.js';
import { runAgent } from '../services/agent.js';

export const MAX_TASK_LENGTH = 1000;
export const AGENT_RUNS_PER_HOUR = 10;

// Runs per user in the last hour, shared by all of a user's open tabs (single server instance).
const recentRuns = new Map();

function underLimit(userId) {
  if (process.env.NODE_ENV === 'test' && !process.env.TEST_AI_LIMITS) return true;
  const now = Date.now();
  const times = (recentRuns.get(userId) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (times.length >= AGENT_RUNS_PER_HOUR) {
    recentRuns.set(userId, times);
    return false;
  }
  times.push(now);
  recentRuns.set(userId, times);
  return true;
}

export const resetAgentLimits = () => recentRuns.clear();

/**
 * Socket events for Agent mode.
 *   client → agent_run { task }         start a run
 *   client → agent_stop                  stop the current run
 *   server → agent_event { runId, type, ... }   started | thinking | tool_call | tool_result | answer | finished | error
 * `runner` is injectable for tests.
 */
export function registerAgentHandlers(socket, { runner = runAgent } = {}) {
  const userId = socket.user._id.toString();
  let abort = null;

  const emit = (runId, event) => socket.emit('agent_event', { runId, ...event });
  const fail = (message) => socket.emit('agent_event', { runId: null, type: 'error', message });

  socket.on('agent_run', async (payload) => {
    const task = String(payload?.task || '').trim();
    if (!task) return fail('Describe what you want the agent to do.');
    if (task.length > MAX_TASK_LENGTH) return fail(`Keep the task under ${MAX_TASK_LENGTH} characters.`);
    if (!isLLMConfigured()) return fail('The agent is not available: the server has no LLM_API_KEY.');
    if (abort) return fail('The agent is already working on a task. Stop it or wait for it to finish.');
    if (!underLimit(userId)) return fail(`You can start up to ${AGENT_RUNS_PER_HOUR} agent runs per hour. Please try again later.`);

    abort = new AbortController();
    const started = Date.now();
    const run = await AgentRun.create({ user: userId, task, model: llmInfo().model });
    const runId = run._id.toString();
    emit(runId, { type: 'started', task });

    try {
      const result = await runner({
        task,
        userId: socket.user._id,
        signal: abort.signal,
        onEvent: (event) => emit(runId, event),
      });
      Object.assign(run, { status: result.status, steps: result.steps, answer: result.answer });
    } catch (error) {
      const stopped = abort.signal.aborted;
      run.steps = error.steps || [];
      run.status = stopped ? 'stopped' : 'error';
      run.error = stopped ? '' : error.message || 'The agent failed.';
      if (!stopped) {
        logger.warn(`Agent run ${runId} failed: ${error.message}`);
        emit(runId, { type: 'error', message: run.error });
      }
    } finally {
      run.durationMs = Date.now() - started;
      await run.save().catch((e) => logger.error(`Could not save agent run: ${e.message}`));
      emit(runId, { type: 'finished', status: run.status, durationMs: run.durationMs });
      abort = null;
    }
  });

  socket.on('agent_stop', () => abort?.abort());
  socket.on('disconnect', () => abort?.abort());
}
