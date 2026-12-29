import mongoose from 'mongoose';
import { POLICY_VERDICTS } from './PolicyRule.js';

const { Schema } = mongoose;

export const PROTOCOLS = Object.freeze(['rest', 'mcp']);
export const APPROVAL_STATUSES = Object.freeze(['none', 'pending', 'approved', 'denied']);

/** The only fields that may change after an ActionLog is inserted (HITL decision + execution outcome). */
export const ACTION_LOG_MUTABLE_FIELDS = Object.freeze([
  'approvalStatus',
  'reviewedAt',
  'reviewedBy',
  'reviewNote',
  'executionResult',
  'snapshotId',
]);

const MUTABLE_FIELD_SET = new Set(ACTION_LOG_MUTABLE_FIELDS);

export class ImmutableActionLogError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ImmutableActionLogError';
    this.code = 'ACTION_LOG_IMMUTABLE';
  }
}

function assertOnlyMutableRoots(paths) {
  const violations = [...new Set(paths.map((path) => path.split('.')[0]))].filter(
    (root) => !MUTABLE_FIELD_SET.has(root),
  );
  if (violations.length > 0) {
    throw new ImmutableActionLogError(`ActionLog fields are immutable: ${violations.join(', ')}`);
  }
}

function updatedPaths(update) {
  if (Array.isArray(update)) {
    throw new ImmutableActionLogError('Aggregation pipeline updates are not permitted on ActionLog');
  }
  const paths = [];
  for (const [key, value] of Object.entries(update ?? {})) {
    if (!key.startsWith('$')) {
      paths.push(key);
      continue;
    }
    // $setOnInsert is a no-op because upserts are rejected; Mongoose adds it for timestamps.
    if (key === '$setOnInsert') continue;
    if (value !== null && typeof value === 'object') paths.push(...Object.keys(value));
  }
  return paths;
}

const actionLogSchema = new Schema(
  {
    traceId: { type: String, required: true, maxlength: 64, index: true },
    agentId: { type: Schema.Types.ObjectId, ref: 'Agent', default: null },
    agentKeyPrefix: { type: String, default: null, maxlength: 16 },
    protocol: { type: String, enum: PROTOCOLS, required: true },
    tool: { type: String, required: true, trim: true, maxlength: 100 },
    action: { type: String, required: true, trim: true, maxlength: 50 },
    target: { type: String, default: '', maxlength: 1024 },
    params: { type: Schema.Types.Mixed, default: () => ({}) },
    paramsHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    estimatedCostUsd: { type: Number, default: 0, min: 0 },
    latencyMs: { type: Number, default: 0, min: 0 },
    decision: { type: String, enum: POLICY_VERDICTS, required: true },
    matchedRuleIds: { type: [String], default: [] },
    reason: { type: String, default: '', maxlength: 1000 },
    approvalStatus: { type: String, enum: APPROVAL_STATUSES, default: 'none' },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: String, default: null, maxlength: 100 },
    reviewNote: { type: String, default: null, maxlength: 1000 },
    executionResult: { type: Schema.Types.Mixed, default: null },
    snapshotId: { type: Schema.Types.ObjectId, ref: 'StateSnapshot', default: null },
    redactedOutput: { type: Boolean, default: false },
    statusCode: { type: Number, required: true, min: 100, max: 599 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    minimize: false,
  },
);

actionLogSchema.index({ createdAt: -1 });
actionLogSchema.index({ agentId: 1, createdAt: -1 });
actionLogSchema.index({ agentId: 1, paramsHash: 1, createdAt: -1 });
actionLogSchema.index({ decision: 1, createdAt: -1 });
actionLogSchema.index({ approvalStatus: 1, createdAt: -1 });
actionLogSchema.index({ tool: 1, createdAt: -1 });

actionLogSchema.pre('save', async function guardDocumentSave() {
  if (this.isNew) return;
  assertOnlyMutableRoots(this.modifiedPaths());
});

actionLogSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], async function guardQueryUpdate() {
  if (this.getOptions().upsert) {
    throw new ImmutableActionLogError('Upserts are not permitted on ActionLog');
  }
  assertOnlyMutableRoots(updatedPaths(this.getUpdate()));
});

actionLogSchema.pre(
  ['replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'],
  async function rejectDestructiveQuery() {
    throw new ImmutableActionLogError('ActionLog entries are append-only');
  },
);

actionLogSchema.pre('deleteOne', { document: true, query: false }, async function rejectDocumentDelete() {
  throw new ImmutableActionLogError('ActionLog entries are append-only');
});

export const ActionLog = mongoose.models.ActionLog ?? mongoose.model('ActionLog', actionLogSchema);
