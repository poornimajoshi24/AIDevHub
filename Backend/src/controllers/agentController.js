import { AsyncHandler } from '../utils/AsyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { AgentRun } from '../models/AgentRun.model.js';
import { AGENT_TOOLS, MAX_STEPS } from '../services/agent.js';
import { isLLMConfigured } from '../services/llm.js';

/** GET /api/v1/agent/tools — what the agent can do (shown in the UI). */
export const getAgentTools = AsyncHandler(async (req, res) => {
  const tools = AGENT_TOOLS.map(({ function: f }) => ({ name: f.name, description: f.description }));
  return res.status(200).json(new ApiResponse(200, { tools, maxSteps: MAX_STEPS, configured: isLLMConfigured() }, 'Agent tools.'));
});

/** GET /api/v1/agent/runs — the user's 20 most recent runs, without full answers. */
export const listAgentRuns = AsyncHandler(async (req, res) => {
  const runs = await AgentRun.find({ user: req.user._id })
    .sort('-createdAt')
    .limit(20)
    .select('task status steps.name createdAt durationMs')
    .lean();
  const items = runs.map(({ steps, ...r }) => ({ ...r, stepCount: steps?.length || 0 }));
  return res.status(200).json(new ApiResponse(200, { runs: items }, 'Agent runs retrieved.'));
});

/** GET /api/v1/agent/runs/:id */
export const getAgentRun = AsyncHandler(async (req, res) => {
  const run = await AgentRun.findOne({ _id: req.params.id, user: req.user._id }).lean();
  if (!run) throw new ApiError(404, 'Agent run not found.');
  return res.status(200).json(new ApiResponse(200, { run }, 'Agent run retrieved.'));
});

/** DELETE /api/v1/agent/runs/:id */
export const deleteAgentRun = AsyncHandler(async (req, res) => {
  const run = await AgentRun.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!run) throw new ApiError(404, 'Agent run not found.');
  return res.status(200).json(new ApiResponse(200, {}, 'Agent run deleted.'));
});
