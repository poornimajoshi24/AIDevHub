import jwt from 'jsonwebtoken';
import { AsyncHandler } from '../utils/AsyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { User, CODE_RESEND_COOLDOWN_MS } from '../models/User.model.js';
import { Resume } from '../models/Resume.model.js';
import { GithubAudit } from '../models/GithubAudit.model.js';
import { clearUserCache } from '../middlewares/cache.middleware.js';
import { config } from '../config/env.js';
import { isEmailConfigured, sendCodeEmail } from '../services/email.js';

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'Lax',
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const normalizeEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

/** Returns an error message, or '' if the password is acceptable. */
export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters long.';
  if (password.length > 128) return 'Password must be at most 128 characters long.';
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) return 'Password must contain at least one letter and one number.';
  return '';
}

const generateAccessAndRefreshTokens = async (userId) => {
  const user = await User.findById(userId);
  const accessToken = user.generateAccessToken();
  const refreshToken = user.generateRefreshToken();
  user.refreshToken = refreshToken;
  await user.save({ validateBeforeSave: false });
  return { accessToken, refreshToken };
};

const sendSession = async (res, status, userId, message, extra = {}) => {
  const { accessToken, refreshToken } = await generateAccessAndRefreshTokens(userId);
  const user = await User.findById(userId);
  return res
    .status(status)
    .cookie('accessToken', accessToken, cookieOptions)
    .cookie('refreshToken', refreshToken, cookieOptions)
    .json(new ApiResponse(status, { user, ...extra }, message));
};

const CODE_ERRORS = {
  invalid: 'That code is not correct. Check the email and try again.',
  expired: 'That code has expired. Request a new one.',
  locked: 'Too many wrong attempts. Request a new code.',
};

/**
 * POST /api/v1/auth/register  { name, email, password }
 * When email is configured the account starts unverified and a 6-digit code is emailed.
 */
export const registerUser = AsyncHandler(async (req, res) => {
  // The role is never taken from the request body; otherwise anyone could register as admin.
  const { name, password } = req.body;
  const email = normalizeEmail(req.body.email);

  if (typeof name !== 'string' || !name.trim() || !email || !password) {
    throw new ApiError(400, 'Name, email and password are required.');
  }
  if (name.trim().length > 80) throw new ApiError(400, 'Name must be at most 80 characters.');
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'Please enter a valid email address.');
  const problem = passwordProblem(password);
  if (problem) throw new ApiError(400, problem);

  if (await User.exists({ email })) {
    throw new ApiError(409, 'An account with this email already exists. Log in instead, or reset your password if you forgot it.');
  }

  const verificationRequired = isEmailConfigured();
  const user = await User.create({ name: name.trim(), email, password, isVerified: !verificationRequired });

  if (verificationRequired) {
    const code = user.createEmailCode('verify');
    await user.save({ validateBeforeSave: false });
    try {
      await sendCodeEmail({ to: email, name: user.name, code, purpose: 'verify' });
    } catch {
      // The account exists; the user can press "Resend code" on the next screen.
    }
  }

  return sendSession(res, 201, user._id, verificationRequired ? 'Account created. Check your email for a code.' : 'Account created.', {
    verificationRequired,
  });
});

/**
 * POST /api/v1/auth/login  { email, password }
 * One message for unknown email and wrong password, so the form cannot be used to find accounts.
 */
export const loginUser = AsyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const { password } = req.body;
  if (!email || !password) throw new ApiError(400, 'Email and password are required.');

  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.isPasswordCorrect(password))) {
    throw new ApiError(401, 'Email or password is incorrect.');
  }

  return sendSession(res, 200, user._id, 'Logged in.');
});

/**
 * POST /api/v1/auth/verify-email  { code }   (logged in)
 */
export const verifyEmail = AsyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+emailCode.hash +emailCode.purpose +emailCode.expiresAt +emailCode.attempts');
  if (user.isVerified) return res.status(200).json(new ApiResponse(200, { user }, 'Email already verified.'));

  const result = user.checkEmailCode('verify', req.body?.code);
  if (result === 'ok') user.isVerified = true;
  await user.save({ validateBeforeSave: false });
  if (result !== 'ok') throw new ApiError(400, CODE_ERRORS[result]);

  return res.status(200).json(new ApiResponse(200, { user }, 'Email verified.'));
});

/**
 * POST /api/v1/auth/resend-verification   (logged in)
 */
export const resendVerification = AsyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+emailCode.sentAt');
  if (user.isVerified) return res.status(200).json(new ApiResponse(200, {}, 'Email already verified.'));

  const wait = user.emailCode?.sentAt ? CODE_RESEND_COOLDOWN_MS - (Date.now() - user.emailCode.sentAt.getTime()) : 0;
  if (wait > 0) throw new ApiError(429, `Please wait ${Math.ceil(wait / 1000)} seconds before requesting another code.`);

  const code = user.createEmailCode('verify');
  await user.save({ validateBeforeSave: false });
  await sendCodeEmail({ to: user.email, name: user.name, code, purpose: 'verify' });
  return res.status(200).json(new ApiResponse(200, {}, `We sent a new code to ${user.email}.`));
});

/**
 * POST /api/v1/auth/forgot-password  { email }
 * Always answers the same way, whether or not the account exists.
 */
export const forgotPassword = AsyncHandler(async (req, res) => {
  if (!isEmailConfigured()) {
    throw new ApiError(503, 'Password reset by email is not set up on this server yet.');
  }
  const email = normalizeEmail(req.body.email);
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'Please enter a valid email address.');

  const user = await User.findOne({ email }).select('+emailCode.sentAt +emailCode.purpose');
  const recentlySent =
    user?.emailCode?.purpose === 'reset' && user.emailCode.sentAt && Date.now() - user.emailCode.sentAt.getTime() < CODE_RESEND_COOLDOWN_MS;

  if (user && !recentlySent) {
    const code = user.createEmailCode('reset');
    await user.save({ validateBeforeSave: false });
    await sendCodeEmail({ to: email, name: user.name, code, purpose: 'reset' });
  }

  return res.status(200).json(new ApiResponse(200, {}, 'If an account exists for this email, we sent a 6-digit code to it.'));
});

/**
 * POST /api/v1/auth/reset-password  { email, code, password }
 * Signs out every other session and logs this one in.
 */
export const resetPassword = AsyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const { code, password } = req.body;
  const problem = passwordProblem(password);
  if (problem) throw new ApiError(400, problem);

  const user = await User.findOne({ email }).select('+password +emailCode.hash +emailCode.purpose +emailCode.expiresAt +emailCode.attempts');
  if (!user) throw new ApiError(400, CODE_ERRORS.invalid);

  const result = user.checkEmailCode('reset', code);
  if (result !== 'ok') {
    await user.save({ validateBeforeSave: false });
    throw new ApiError(400, CODE_ERRORS[result]);
  }

  user.password = password;
  user.isVerified = true; // they just proved they can read this inbox
  user.refreshToken = undefined;
  await user.save();

  return sendSession(res, 200, user._id, 'Password changed. You are logged in.');
});

/**
 * POST /api/v1/auth/logout
 */
export const logoutUser = AsyncHandler(async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $unset: { refreshToken: 1 } });
  return res
    .status(200)
    .clearCookie('accessToken', cookieOptions)
    .clearCookie('refreshToken', cookieOptions)
    .json(new ApiResponse(200, {}, 'Logged out.'));
});

/**
 * POST /api/v1/auth/refresh-token
 * Rotates the refresh token: each one can be used once.
 */
export const refreshAccessToken = AsyncHandler(async (req, res) => {
  const incomingRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
  if (!incomingRefreshToken) throw new ApiError(401, 'Unauthorized request: Missing refresh token.');

  let decodedToken;
  try {
    decodedToken = jwt.verify(incomingRefreshToken, config.jwt.refreshSecret);
  } catch {
    throw new ApiError(401, 'Refresh token is expired or invalid.');
  }

  const user = await User.findById(decodedToken?._id);
  if (!user || user.refreshToken !== incomingRefreshToken) {
    throw new ApiError(401, 'Refresh token is expired or invalid.');
  }

  const { accessToken, refreshToken } = await generateAccessAndRefreshTokens(user._id);
  return res
    .status(200)
    .cookie('accessToken', accessToken, cookieOptions)
    .cookie('refreshToken', refreshToken, cookieOptions)
    .json(new ApiResponse(200, {}, 'Access token refreshed.'));
});

/**
 * GET /api/v1/auth/me
 */
export const getCurrentUser = AsyncHandler(async (req, res) => {
  return res.status(200).json(new ApiResponse(200, { user: req.user, emailEnabled: isEmailConfigured() }, 'Current user.'));
});

/**
 * PATCH /api/v1/auth/me  { name?, githubUsername? }
 */
export const updateProfile = AsyncHandler(async (req, res) => {
  const updates = {};
  if (typeof req.body?.name === 'string') {
    const name = req.body.name.trim();
    if (!name || name.length > 80) throw new ApiError(400, 'Name must be 1-80 characters.');
    updates.name = name;
  }
  if (typeof req.body?.githubUsername === 'string') {
    const username = req.body.githubUsername.trim().replace(/^@/, '');
    if (username && !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/.test(username)) {
      throw new ApiError(400, 'That is not a valid GitHub username.');
    }
    updates.githubUsername = username;
  }

  await User.updateOne({ _id: req.user._id }, { $set: updates });
  const user = await User.findById(req.user._id);
  return res.status(200).json(new ApiResponse(200, { user }, 'Profile updated.'));
});

/**
 * POST /api/v1/auth/change-password  { currentPassword, newPassword }   (logged in)
 * Signs out other sessions and issues a fresh one for this device.
 */
export const changePassword = AsyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const user = await User.findById(req.user._id).select('+password');
  if (!currentPassword || !(await user.isPasswordCorrect(currentPassword))) {
    throw new ApiError(400, 'Your current password is not correct.');
  }
  const problem = passwordProblem(newPassword);
  if (problem) throw new ApiError(400, problem);
  if (currentPassword === newPassword) throw new ApiError(400, 'The new password must be different from the current one.');

  user.password = newPassword;
  user.refreshToken = undefined;
  await user.save();
  return sendSession(res, 200, user._id, 'Password changed.');
});

/**
 * DELETE /api/v1/auth/me  { password }   (logged in)
 * Permanently deletes the account and every analysis that belongs to it.
 */
export const deleteAccount = AsyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+password');
  if (!req.body?.password || !(await user.isPasswordCorrect(req.body.password))) {
    throw new ApiError(400, 'Enter your password to confirm.');
  }
  await Promise.all([Resume.deleteMany({ user: user._id }), GithubAudit.deleteMany({ user: user._id })]);
  await User.deleteOne({ _id: user._id });
  await clearUserCache(user._id);

  return res
    .status(200)
    .clearCookie('accessToken', cookieOptions)
    .clearCookie('refreshToken', cookieOptions)
    .json(new ApiResponse(200, {}, 'Your account and all its data were deleted.'));
});
