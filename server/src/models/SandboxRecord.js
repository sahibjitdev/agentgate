import mongoose from 'mongoose';
import { isPlainObject } from '../utils/object.js';

const { Schema } = mongoose;

const sandboxRecordSchema = new Schema(
  {
    recordKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 128,
      match: /^[A-Za-z0-9][A-Za-z0-9._:-]*$/,
    },
    collectionGroup: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
      match: /^[a-z][a-z0-9_-]*$/,
      index: true,
    },
    data: {
      type: Schema.Types.Mixed,
      required: true,
      validate: { validator: isPlainObject, message: 'data must be a plain object' },
    },
  },
  { timestamps: true, minimize: false },
);

export const SandboxRecord =
  mongoose.models.SandboxRecord ?? mongoose.model('SandboxRecord', sandboxRecordSchema);
