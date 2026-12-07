import mongoose, { Schema } from 'mongoose';

// One agent run: the task, every tool step the agent took, and its final answer.
const agentRunSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    task: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: ['running', 'done', 'limit', 'stopped', 'error'], default: 'running' },
    model: { type: String, default: '' },
    steps: [
      {
        _id: false,
        round: Number,
        name: String,
        args: { type: Schema.Types.Mixed, default: {} },
        ok: Boolean,
        summary: String,
      },
    ],
    answer: { type: String, default: '' },
    error: { type: String, default: '' },
    durationMs: { type: Number, default: 0 },
  },
  { timestamps: true }
);

agentRunSchema.index({ user: 1, createdAt: -1 });

export const AgentRun = mongoose.model('AgentRun', agentRunSchema);
