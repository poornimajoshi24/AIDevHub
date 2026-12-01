import { apiRequest } from './apiClient.js';

/** Returns { configured, model } for the server's AI provider. */
export async function getAIStatus() {
  try {
    const response = await apiRequest('/api/v1/health');
    return response.data?.ai || { configured: false, model: '' };
  } catch {
    return { configured: false, model: '' };
  }
}
