import mongoose, { Schema } from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { config } from '../config/env.js';

const userSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      index: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      select: false,
    },
    avatar: {
      type: String,
      default: '',
    },
    role: {
      type: String,
      enum: ['developer', 'admin'],
      default: 'developer',
    },
    githubUsername: {
      type: String,
      default: '',
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    // One active 6-digit code at a time, for email verification or password reset (stored hashed).
    emailCode: {
      hash: { type: String, select: false },
      purpose: { type: String, enum: ['verify', 'reset'], select: false },
      expiresAt: { type: Date, select: false },
      attempts: { type: Number, default: 0, select: false },
      sentAt: { type: Date, select: false },
    },
    refreshToken: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

/**
 * Pre-save Mongoose Hook: Hashes password with bcryptjs before persisting
 */
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

/**
 * Custom Instance Method: Verifies candidate password against stored bcryptjs hash
 */
userSchema.methods.isPasswordCorrect = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

/**
 * Custom Instance Method: Generates short-lived Access Token JWT (15 minutes)
 */
userSchema.methods.generateAccessToken = function () {
  return jwt.sign(
    {
      _id: this._id,
      email: this.email,
      name: this.name,
      role: this.role,
    },
    config.jwt.accessSecret,
    {
      expiresIn: config.jwt.accessExpiry,
      jwtid: crypto.randomUUID(), // unique even when issued in the same second
    }
  );
};

/**
 * Custom Instance Method: Generates long-lived Refresh Token JWT (7 days)
 */
userSchema.methods.generateRefreshToken = function () {
  return jwt.sign(
    {
      _id: this._id,
    },
    config.jwt.refreshSecret,
    {
      expiresIn: config.jwt.refreshExpiry,
      // A random id makes every refresh token unique. Without it, two tokens issued in the same
      // second were identical, so an old token still matched after rotation or a password change.
      jwtid: crypto.randomUUID(),
    }
  );
};

/**
 * Custom Instance Method: Generates SHA256 hashed temporary reset token
 */
const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');
export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_RESEND_COOLDOWN_MS = 60 * 1000;

/** Creates a new 6-digit code, replacing any previous one. Caller must save the user. */
userSchema.methods.createEmailCode = function (purpose) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  this.emailCode = { hash: hashCode(code), purpose, expiresAt: new Date(Date.now() + CODE_TTL_MS), attempts: 0, sentAt: new Date() };
  return code;
};

/** Returns 'ok', 'invalid', 'expired' or 'locked'. Counts failed attempts. Caller must save the user. */
userSchema.methods.checkEmailCode = function (purpose, code) {
  const c = this.emailCode || {};
  if (!c.hash || c.purpose !== purpose || !c.expiresAt || c.expiresAt.getTime() < Date.now()) return 'expired';
  if ((c.attempts || 0) >= CODE_MAX_ATTEMPTS) return 'locked';
  const given = Buffer.from(hashCode(String(code || '').trim()));
  const expected = Buffer.from(c.hash);
  if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) {
    this.emailCode = undefined;
    return 'ok';
  }
  this.emailCode.attempts = (c.attempts || 0) + 1;
  return 'invalid';
};

// Never send secrets to the client, even by accident.
userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.refreshToken;
    delete ret.emailCode;
    delete ret.__v;
    return ret;
  },
});

export const User = mongoose.model('User', userSchema);
