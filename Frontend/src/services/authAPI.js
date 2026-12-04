import { apiRequest } from './apiClient.js';

/** Maps the backend User document into the shape the UI uses. */
export const formatUser = (user) => {
  if (!user) return null;
  return {
    id: user._id || user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    githubUsername: user.githubUsername || '',
    isVerified: user.isVerified !== false,
    joinedDate: user.createdAt
      ? new Date(user.createdAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
      : '',
  };
};

export const authAPI = {
  login: async (email, password) => {
    if (!email || !password) {
      throw new Error('Please enter both email and password.');
    }

    const response = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    });

    return formatUser(response.data?.user);
  },

  signup: async (name, email, password) => {
    if (!name || !email || !password) {
      throw new Error('Name, email, and password are required.');
    }

    const response = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: { name, email, password },
    });

    return formatUser(response.data?.user);
  },

  logout: async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session even if the cookie was already expired
    }
  },

  /**
   * Restores session from HttpOnly cookies via GET /me.
   * Returns null when unauthenticated.
   */
  getCurrentUser: async () => {
    try {
      const response = await apiRequest('/api/v1/auth/me');
      return formatUser(response.data?.user);
    } catch {
      return null;
    }
  },

  updateProfile: async (updates) => {
    const response = await apiRequest('/api/v1/auth/me', { method: 'PATCH', body: updates });
    return formatUser(response.data?.user);
  },

  changePassword: async (currentPassword, newPassword) =>
    (await apiRequest('/api/v1/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } })).message,

  deleteAccount: async (password) => apiRequest('/api/v1/auth/me', { method: 'DELETE', body: { password } }),

  verifyEmail: async (code) => {
    const response = await apiRequest('/api/v1/auth/verify-email', { method: 'POST', body: { code: code.trim() } });
    return formatUser(response.data?.user);
  },

  resendVerification: async () => (await apiRequest('/api/v1/auth/resend-verification', { method: 'POST' })).message,

  forgotPassword: async (email) => (await apiRequest('/api/v1/auth/forgot-password', { method: 'POST', body: { email } })).message,

  resetPassword: async ({ email, code, password }) => {
    const response = await apiRequest('/api/v1/auth/reset-password', { method: 'POST', body: { email, code: code.trim(), password } });
    return formatUser(response.data?.user);
  },

  refreshToken: async () => {
    const response = await apiRequest('/api/v1/auth/refresh-token', {
      method: 'POST',
    });
    return response.data;
  },
};
