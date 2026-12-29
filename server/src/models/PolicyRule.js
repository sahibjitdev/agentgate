import mongoose from 'mongoose';

const { Schema } = mongoose;

export const POLICY_VERDICTS = Object.freeze(['ALLOW', 'FLAG', 'BLOCK']);
export const POLICY_SEVERITIES = Object.freeze(['low', 'medium', 'high', 'critical']);
export const POLICY_MATCH_FIELDS = Object.freeze(['params', 'target', 'any']);
export const MAX_POLICY_PATTERN_LENGTH = 512;

/**
 * @param {unknown} pattern
 * @returns {boolean} true when empty/absent or a compilable regex source
 */
export function isCompilablePattern(pattern) {
  if (pattern === null || pattern === undefined || pattern === '') return true;
  if (typeof pattern !== 'string' || pattern.length > MAX_POLICY_PATTERN_LENGTH) return false;
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

const policyRuleSchema = new Schema(
  {
    ruleId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^[a-z0-9][a-z0-9._-]{1,63}$/,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    enabled: { type: Boolean, default: true },
    priority: {
      type: Number,
      required: true,
      min: 0,
      max: 1_000_000,
      validate: { validator: Number.isInteger, message: 'priority must be an integer' },
    },
    /** Empty array matches every tool. */
    targetTools: { type: [{ type: String, trim: true, maxlength: 100 }], default: [] },
    /** Empty array matches every action. */
    targetActions: { type: [{ type: String, trim: true, maxlength: 50 }], default: [] },
    pattern: {
      type: String,
      default: null,
      maxlength: MAX_POLICY_PATTERN_LENGTH,
      validate: { validator: isCompilablePattern, message: 'pattern is not a valid regular expression' },
    },
    matchField: { type: String, enum: POLICY_MATCH_FIELDS, default: 'any' },
    verdict: { type: String, enum: POLICY_VERDICTS, required: true },
    severity: { type: String, enum: POLICY_SEVERITIES, required: true },
    description: { type: String, default: '', maxlength: 1000 },
  },
  { timestamps: true },
);

policyRuleSchema.index({ enabled: 1, priority: 1 });

export const PolicyRule =
  mongoose.models.PolicyRule ?? mongoose.model('PolicyRule', policyRuleSchema);
