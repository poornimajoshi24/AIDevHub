import mongoose, { Schema } from 'mongoose';

const githubAuditSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    repoName: { type: String, required: true, trim: true, index: true }, // owner/repo
    repoUrl: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    defaultBranch: { type: String, default: 'main' },
    stars: { type: Number, default: 0 },
    forks: { type: Number, default: 0 },
    openIssues: { type: Number, default: 0 },
    language: { type: String, default: '' },
    languages: [{ name: String, percent: Number }],
    license: { type: String, default: '' },
    lastPushedAt: { type: Date },
    fileCount: { type: Number, default: 0 },
    treeTruncated: { type: Boolean, default: false },
    stats: {
      codeFiles: Number,
      testFiles: Number,
      contributors: Number,
      commitsSampled: Number,
    },

    // Rule-based scores (0-100), computed from the checks below.
    qualityScore: { type: Number, default: 0, min: 0, max: 100 },
    metrics: {
      documentation: Number,
      testing: Number,
      activity: Number,
      structure: Number,
      security: Number,
    },
    checks: [
      {
        category: String,
        label: String,
        passed: Boolean,
        detail: String,
      },
    ],

    // AI review (empty when no LLM is configured).
    aiReviewed: { type: Boolean, default: false },
    aiError: { type: String, default: '' },
    model: { type: String, default: '' },
    summary: { type: String, default: '' },
    strengths: [{ type: String }],
    fileTree: [
      {
        name: { type: String, required: true },
        lines: { type: Number, default: 0 },
        note: { type: String, default: '' },
      },
    ],
    aiSuggestions: [
      {
        title: { type: String, required: true },
        severity: { type: String, enum: ['High', 'Medium', 'Low'], default: 'Medium' },
        file: { type: String },
        description: { type: String },
        codeSnippet: { type: String },
      },
    ],
    contributions: [{ day: String, count: { type: Number, default: 0 } }],
  },
  { timestamps: true }
);

githubAuditSchema.index({ user: 1, createdAt: -1 });

export const GithubAudit = mongoose.model('GithubAudit', githubAuditSchema);
