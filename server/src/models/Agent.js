import mongoose from 'mongoose';

const { Schema } = mongoose;

export const AGENT_STATUSES = Object.freeze(['active', 'quarantined']);

const agentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    apiKeyHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
      match: /^[a-f0-9]{64}$/,
    },
    apiKeyPrefix: { type: String, required: true, maxlength: 16 },
    role: { type: String, required: true, trim: true, maxlength: 50 },
    status: { type: String, enum: AGENT_STATUSES, default: 'active', index: true },
    maxCallsPerWindow: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isInteger, message: 'maxCallsPerWindow must be an integer' },
    },
    budgetLimitUsd: { type: Number, required: true, min: 0 },
    spentUsd: { type: Number, default: 0, min: 0 },
    quarantineReason: { type: String, default: null, maxlength: 500 },
    lastActiveAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.apiKeyHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

export const Agent = mongoose.models.Agent ?? mongoose.model('Agent', agentSchema);
