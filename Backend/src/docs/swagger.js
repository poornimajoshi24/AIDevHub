/**
 * OpenAPI 3 description of the API, served at /api-docs.
 * Written as a plain object (no JSDoc scanning) so the docs live in one place.
 */

const json = (schema) => ({ 'application/json': { schema } });
const ok = (description, schema = { $ref: '#/components/schemas/Envelope' }) => ({ description, content: json(schema) });
const err = (description) => ({ description, content: json({ $ref: '#/components/schemas/Error' }) });
const body = (properties, required = Object.keys(properties)) => ({
  required: true,
  content: json({ type: 'object', required, properties }),
});
const str = (example) => ({ type: 'string', example });
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string' } };
const pageParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
  { name: 'limit', in: 'query', schema: { type: 'integer', default: 10 } },
];
const PUBLIC = { security: [] };

export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'AIDevHub API',
    version: '2.0.0',
    description:
      'Resume review, GitHub repository audits and an AI assistant for student developers. ' +
      'Authentication uses HttpOnly cookies set by /auth/login and /auth/register. ' +
      'The assistant runs over Socket.IO (event `send_chat_message`, replies as `ai_stream_chunk`). ' +
      'Agent runs also start over Socket.IO (event `agent_run { task }`, live steps as `agent_event`, stop with `agent_stop`); saved runs are listed below.',
  },
  servers: [{ url: '/', description: 'This server' }],
  tags: [
    { name: 'Auth', description: 'Accounts, sessions, email verification and passwords' },
    { name: 'Resumes', description: 'Resume review (requires a verified email)' },
    { name: 'GitHub', description: 'Repository audits (requires a verified email)' },
    { name: 'Agent', description: 'Agent mode: saved runs and available tools (requires a verified email)' },
    { name: 'System', description: 'Health and admin' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'accessToken', description: 'HttpOnly JWT cookie (15 min, refreshed automatically)' },
    },
    schemas: {
      Envelope: {
        type: 'object',
        properties: { statusCode: { type: 'integer' }, success: { type: 'boolean' }, message: { type: 'string' }, data: { type: 'object' } },
      },
      Error: {
        type: 'object',
        properties: { statusCode: { type: 'integer', example: 400 }, success: { type: 'boolean', example: false }, message: str('Explanation of what went wrong') },
      },
      User: {
        type: 'object',
        properties: {
          _id: str('6b1187579aca7c4b6a5fa9cf'),
          name: str('Poornima Joshi'),
          email: str('poornima@example.com'),
          role: { type: 'string', enum: ['developer', 'admin'] },
          githubUsername: str('poornimajoshi24'),
          isVerified: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ResumeAnalysis: {
        type: 'object',
        properties: {
          fileName: str('resume.pdf'),
          targetRole: str('Backend Intern'),
          overallScore: { type: 'integer', example: 82 },
          atsScore: {
            type: 'object',
            properties: {
              score: { type: 'integer' },
              grade: str('A'),
              keywordsFound: { type: 'array', items: { type: 'string' } },
              keywordsMissing: { type: 'array', items: { type: 'string' } },
            },
          },
          breakdown: {
            type: 'object',
            properties: { impact: { type: 'integer' }, formatting: { type: 'integer' }, relevance: { type: 'integer' }, brevity: { type: 'integer' } },
          },
          detectedSkills: { type: 'array', items: { type: 'string' } },
          skillGaps: { type: 'array', items: { type: 'object', properties: { skill: { type: 'string' }, priority: { type: 'string', enum: ['High', 'Medium', 'Low'] }, demand: { type: 'string' } } } },
          tips: { type: 'array', items: { type: 'object', properties: { category: { type: 'string' }, type: { type: 'string', enum: ['critical', 'warning', 'suggestion'] }, text: { type: 'string' } } } },
          signals: { type: 'object', description: 'Deterministic checks: contact info, sections, word count, bullets' },
        },
      },
      RepoAudit: {
        type: 'object',
        properties: {
          repoName: str('poornimajoshi24/AIDevHub'),
          qualityScore: { type: 'integer', example: 88 },
          metrics: {
            type: 'object',
            properties: { documentation: { type: 'integer' }, testing: { type: 'integer' }, activity: { type: 'integer' }, structure: { type: 'integer' }, security: { type: 'integer' } },
          },
          checks: { type: 'array', items: { type: 'object', properties: { category: { type: 'string' }, label: { type: 'string' }, passed: { type: 'boolean' }, detail: { type: 'string' } } } },
          languages: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, percent: { type: 'number' } } } },
          aiReviewed: { type: 'boolean' },
          aiError: { type: 'string' },
          summary: { type: 'string' },
          aiSuggestions: {
            type: 'array',
            items: { type: 'object', properties: { title: { type: 'string' }, severity: { type: 'string', enum: ['High', 'Medium', 'Low'] }, file: { type: 'string' }, description: { type: 'string' }, codeSnippet: { type: 'string' } } },
          },
          contributions: { type: 'array', items: { type: 'object', properties: { day: { type: 'string' }, count: { type: 'integer' } } } },
        },
      },
    },
  },
  security: [{ cookieAuth: [] }],
  paths: {
    '/api/v1/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Create an account and log in',
        description: 'If email is configured, the account starts unverified and a 6-digit code is emailed.',
        ...PUBLIC,
        requestBody: body({ name: str('Poornima Joshi'), email: str('poornima@example.com'), password: str('CorrectHorse42') }),
        responses: { 201: ok('Created; session cookies set. data: { user, verificationRequired }'), 400: err('Invalid input'), 409: err('Email already registered'), 429: err('Too many attempts') },
      },
    },
    '/api/v1/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Log in',
        ...PUBLIC,
        requestBody: body({ email: str('poornima@example.com'), password: str('CorrectHorse42') }),
        responses: { 200: ok('Session cookies set. data: { user }'), 401: err('Email or password is incorrect'), 429: err('Too many attempts') },
      },
    },
    '/api/v1/auth/logout': { post: { tags: ['Auth'], summary: 'Log out', responses: { 200: ok('Cookies cleared') } } },
    '/api/v1/auth/refresh-token': {
      post: { tags: ['Auth'], summary: 'Get a new access token (uses the refresh-token cookie; each one works once)', ...PUBLIC, responses: { 200: ok('New cookies set'), 401: err('Refresh token invalid or reused') } },
    },
    '/api/v1/auth/me': {
      get: { tags: ['Auth'], summary: 'Current user', responses: { 200: ok('data: { user, emailEnabled }'), 401: err('Not logged in') } },
      patch: {
        tags: ['Auth'],
        summary: 'Update name or GitHub username',
        requestBody: body({ name: str('Poornima Joshi'), githubUsername: str('poornimajoshi24') }, []),
        responses: { 200: ok('data: { user }'), 400: err('Invalid value') },
      },
      delete: {
        tags: ['Auth'],
        summary: 'Delete the account and all its analyses',
        requestBody: body({ password: str('CorrectHorse42') }),
        responses: { 200: ok('Deleted; cookies cleared'), 400: err('Wrong password') },
      },
    },
    '/api/v1/auth/change-password': {
      post: {
        tags: ['Auth'],
        summary: 'Change password (signs out other sessions)',
        requestBody: body({ currentPassword: str('CorrectHorse42'), newPassword: str('NewPassword99') }),
        responses: { 200: ok('Password changed; new cookies set'), 400: err('Wrong current password or weak new password') },
      },
    },
    '/api/v1/auth/verify-email': {
      post: { tags: ['Auth'], summary: 'Verify email with the 6-digit code', requestBody: body({ code: str('123456') }), responses: { 200: ok('data: { user }'), 400: err('Wrong, expired or locked code') } },
    },
    '/api/v1/auth/resend-verification': {
      post: { tags: ['Auth'], summary: 'Email a new verification code (once a minute)', responses: { 200: ok('Sent'), 429: err('Wait before resending'), 503: err('Email could not be sent') } },
    },
    '/api/v1/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Email a password reset code',
        description: 'Answers the same way whether or not the account exists.',
        ...PUBLIC,
        requestBody: body({ email: str('poornima@example.com') }),
        responses: { 200: ok('Sent if the account exists'), 503: err('Email is not set up on this server') },
      },
    },
    '/api/v1/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Set a new password with the emailed code',
        ...PUBLIC,
        requestBody: body({ email: str('poornima@example.com'), code: str('123456'), password: str('NewPassword99') }),
        responses: { 200: ok('Password changed; logged in'), 400: err('Wrong or expired code, or weak password') },
      },
    },

    '/api/v1/resumes/upload': {
      post: {
        tags: ['Resumes'],
        summary: 'Upload and review a resume (PDF, DOCX or TXT, max 5 MB)',
        description: 'The file is read in memory and not stored. Limited to 15 reviews per user per hour.',
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['resume'],
                properties: {
                  resume: { type: 'string', format: 'binary' },
                  targetRole: str('Backend Intern'),
                  jobDescription: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          201: ok('data: { resume }', { type: 'object', properties: { data: { type: 'object', properties: { resume: { $ref: '#/components/schemas/ResumeAnalysis' } } } } }),
          400: err('Missing, unsupported or unreadable file'),
          403: err('Email not verified'),
          429: err('Hourly limit reached'),
          502: err('AI provider error'),
        },
      },
    },
    '/api/v1/resumes': { get: { tags: ['Resumes'], summary: 'List your reviews', parameters: pageParams, responses: { 200: ok('data: { resumes, pagination }') } } },
    '/api/v1/resumes/{id}': {
      get: { tags: ['Resumes'], summary: 'Get one review', parameters: [idParam], responses: { 200: ok('data: { resume }'), 404: err('Not found') } },
      delete: { tags: ['Resumes'], summary: 'Delete one review', parameters: [idParam], responses: { 200: ok('Deleted'), 404: err('Not found') } },
    },

    '/api/v1/github/audit': {
      post: {
        tags: ['GitHub'],
        summary: 'Audit a public GitHub repository',
        description: '21 rule-based checks plus an AI review of up to six source files. Limited to 15 audits per user per hour.',
        requestBody: body({ repoUrl: str('https://github.com/poornimajoshi24/AIDevHub') }),
        responses: {
          201: ok('data: { audit }', { type: 'object', properties: { data: { type: 'object', properties: { audit: { $ref: '#/components/schemas/RepoAudit' } } } } }),
          400: err('Not a GitHub repository URL'),
          404: err('Repository not found or private'),
          429: err('GitHub or hourly limit reached'),
        },
      },
    },
    '/api/v1/github': { get: { tags: ['GitHub'], summary: 'List your audits', parameters: pageParams, responses: { 200: ok('data: { audits, pagination }') } } },
    '/api/v1/github/{id}': {
      get: { tags: ['GitHub'], summary: 'Get one audit', parameters: [idParam], responses: { 200: ok('data: { audit }'), 404: err('Not found') } },
      delete: { tags: ['GitHub'], summary: 'Delete one audit', parameters: [idParam], responses: { 200: ok('Deleted'), 404: err('Not found') } },
    },

    '/api/v1/agent/tools': { get: { tags: ['Agent'], summary: 'Tools the agent can call', responses: { 200: ok('data: { tools, maxSteps, configured }') } } },
    '/api/v1/agent/runs': { get: { tags: ['Agent'], summary: 'Your 20 most recent agent runs', responses: { 200: ok('data: { runs }') } } },
    '/api/v1/agent/runs/{id}': {
      get: { tags: ['Agent'], summary: 'One run with every step and the answer', parameters: [idParam], responses: { 200: ok('data: { run }'), 404: err('Not found') } },
      delete: { tags: ['Agent'], summary: 'Delete one run', parameters: [idParam], responses: { 200: ok('Deleted'), 404: err('Not found') } },
    },

    '/api/v1/health': { get: { tags: ['System'], summary: 'Health check and AI status', ...PUBLIC, responses: { 200: ok('data: { status, uptime, ai: { configured, model } }') } } },
    '/api/v1/admin/stats': { get: { tags: ['System'], summary: 'Totals (admin only)', responses: { 200: ok('data: { metrics }'), 403: err('Not an admin') } } },
  },
};
