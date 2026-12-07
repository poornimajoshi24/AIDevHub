import { apiRequest } from './apiClient.js';

export const agentAPI = {
  tools: async () => (await apiRequest('/api/v1/agent/tools')).data,
  runs: async () => (await apiRequest('/api/v1/agent/runs')).data?.runs || [],
  get: async (id) => (await apiRequest(`/api/v1/agent/runs/${id}`)).data?.run,
  remove: (id) => apiRequest(`/api/v1/agent/runs/${id}`, { method: 'DELETE' }),
};
