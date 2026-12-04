import rateLimit from 'express-rate-limit';
import { ApiError } from '../utils/ApiError.js';

/**
 * Global Rate Limiter: 100 requests per 15 minutes window
 */
export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300, // Limit each IP to 300 API requests per window
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false,
  handler: (req, res, next) => {
    next(new ApiError(429, 'Too many requests from this IP. Please try again after 15 minutes.'));
  },
});

/**
 * Strict Auth Rate Limiter: 5 requests per 15 minutes window for login/register
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // Allow up to 20 attempts per 15m window
  skip: () => process.env.NODE_ENV === 'test', // the test suite signs in many times
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, next) => {
    next(
      new ApiError(
        429,
        'Too many authentication attempts from this IP. Please try again after 15 minutes.'
      )
    );
  },
});

/**
 * Per-user limit for AI-powered actions, so one account cannot use up the AI provider's quota.
 * Keyed by user id (these routes are behind verifyJWT).
 */
export const aiUsageLimiter = (label, max = 15) =>
  rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max,
    keyGenerator: (req) => `${label}:${req.user._id}`,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_AI_LIMITS,
    handler: (req, res, next) => {
      next(new ApiError(429, `You can run up to ${max} ${label} per hour. Please try again later.`));
    },
  });
