import { apiRequest } from './apiClient.js';

const withId = (doc) => (doc ? { ...doc, id: doc._id || doc.id } : null);

export const resumeAPI = {
  /** Uploads a resume and returns the stored analysis. */
  analyze: async (file, { targetRole = '', jobDescription = '' } = {}) => {
    const formData = new FormData();
    formData.append('resume', file);
    formData.append('targetRole', targetRole);
    formData.append('jobDescription', jobDescription);
    const response = await apiRequest('/api/v1/resumes/upload', { method: 'POST', body: formData });
    return withId(response.data?.resume);
  },

  list: async ({ page = 1, limit = 10 } = {}) => {
    const response = await apiRequest(`/api/v1/resumes?page=${page}&limit=${limit}&sort=-createdAt`);
    return { items: (response.data?.resumes || []).map(withId), pagination: response.data?.pagination };
  },

  get: async (id) => withId((await apiRequest(`/api/v1/resumes/${id}`)).data?.resume),

  remove: (id) => apiRequest(`/api/v1/resumes/${id}`, { method: 'DELETE' }),
};
