import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SNAPSHOT_RESOURCE_TYPES = Object.freeze(['record', 'file']);
export const SNAPSHOT_OPERATIONS = Object.freeze(['create', 'update', 'delete', 'bulk_update']);

const stateSnapshotSchema = new Schema(
  {
    logId: { type: Schema.Types.ObjectId, ref: 'ActionLog', required: true, index: true },
    agentId: { type: Schema.Types.ObjectId, ref: 'Agent', default: null },
    resourceType: { type: String, enum: SNAPSHOT_RESOURCE_TYPES, required: true },
    resourceKey: { type: String, required: true, maxlength: 1024, index: true },
    operation: { type: String, enum: SNAPSHOT_OPERATIONS, required: true },
    /** `null` means the resource did not exist before the operation. */
    beforeState: { type: Schema.Types.Mixed, default: null },
    /** `null` means the resource no longer exists after the operation. */
    afterState: { type: Schema.Types.Mixed, default: null },
    diff: { type: [Schema.Types.Mixed], default: [] },
    rolledBack: { type: Boolean, default: false },
    rolledBackAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false },
);

stateSnapshotSchema.index({ rolledBack: 1, createdAt: -1 });

export const StateSnapshot =
  mongoose.models.StateSnapshot ?? mongoose.model('StateSnapshot', stateSnapshotSchema);
