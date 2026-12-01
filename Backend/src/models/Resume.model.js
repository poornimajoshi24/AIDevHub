import mongoose, { Schema } from 'mongoose';

// Only the analysis is stored; the uploaded file itself is never saved.
const resumeSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    fileName: { type: String, required: true, trim: true },
    targetRole: { type: String, default: '', trim: true },
    usedJobDescription: { type: Boolean, default: false },
    model: { type: String, default: '' },
    summary: { type: String, default: '' },
    overallScore: { type: Number, default: 0, min: 0, max: 100 },
    atsScore: {
      score: { type: Number, default: 0 },
      grade: { type: String, default: 'F' },
      status: { type: String, default: '' },
      keywordsFound: [{ type: String }],
      keywordsMissing: [{ type: String }],
    },
    breakdown: {
      impact: { type: Number, default: 0 },
      formatting: { type: Number, default: 0 },
      relevance: { type: Number, default: 0 },
      brevity: { type: Number, default: 0 },
    },
    detectedSkills: [{ type: String }],
    skillGaps: [
      {
        skill: { type: String },
        priority: { type: String, enum: ['High', 'Medium', 'Low'], default: 'Medium' },
        demand: { type: String },
      },
    ],
    tips: [
      {
        category: { type: String },
        type: { type: String, enum: ['critical', 'warning', 'suggestion'], default: 'suggestion' },
        text: { type: String },
      },
    ],
    signals: {
      wordCount: Number,
      hasEmail: Boolean,
      hasPhone: Boolean,
      hasLinkedIn: Boolean,
      hasGithub: Boolean,
      sections: {
        experience: Boolean,
        education: Boolean,
        projects: Boolean,
        skills: Boolean,
      },
      bulletCount: Number,
      quantifiedBullets: Number,
      actionVerbBullets: Number,
    },
  },
  { timestamps: true }
);

resumeSchema.index({ user: 1, createdAt: -1 });

export const Resume = mongoose.model('Resume', resumeSchema);
