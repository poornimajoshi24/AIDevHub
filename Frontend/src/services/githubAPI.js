import { apiRequest } from './apiClient.js';

const withId = (doc) => (doc ? { ...doc, id: doc._id || doc.id } : null);

export const githubAPI = {
  audit: async (repoUrl) => {
    const response = await apiRequest('/api/v1/github/audit', { method: 'POST', body: { repoUrl: repoUrl.trim() } });
    return withId(response.data?.audit);
  },

  list: async ({ page = 1, limit = 10 } = {}) => {
    const response = await apiRequest(`/api/v1/github?page=${page}&limit=${limit}&sort=-createdAt`);
    return { items: (response.data?.audits || []).map(withId), pagination: response.data?.pagination };
  },

  get: async (id) => withId((await apiRequest(`/api/v1/github/${id}`)).data?.audit),

  remove: (id) => apiRequest(`/api/v1/github/${id}`, { method: 'DELETE' }),
};
