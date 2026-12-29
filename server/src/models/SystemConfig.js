import mongoose from 'mongoose';

const { Schema } = mongoose;

export const GLOBAL_CONFIG_KEY = 'global';

const systemConfigSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, enum: [GLOBAL_CONFIG_KEY] },
    killSwitchActive: { type: Boolean, default: false },
    reason: { type: String, default: null, maxlength: 500 },
  },
  { timestamps: true },
);

export const SystemConfig =
  mongoose.models.SystemConfig ?? mongoose.model('SystemConfig', systemConfigSchema);
