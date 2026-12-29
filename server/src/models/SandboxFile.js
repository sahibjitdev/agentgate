import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SANDBOX_ROOT = '/sandbox/';
export const MAX_SANDBOX_PATH_LENGTH = 512;
export const MAX_SANDBOX_FILE_BYTES = 1_000_000;
const SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Accepts only normalized POSIX paths under /sandbox/ with no empty, "." or ".." segments.
 * @param {unknown} path
 */
export function isSafeSandboxPath(path) {
  if (typeof path !== 'string' || path.length > MAX_SANDBOX_PATH_LENGTH) return false;
  if (!path.startsWith(SANDBOX_ROOT)) return false;
  const segments = path.slice(SANDBOX_ROOT.length).split('/');
  return segments.every(
    (segment) => segment !== '.' && segment !== '..' && SEGMENT_PATTERN.test(segment),
  );
}

const sandboxFileSchema = new Schema(
  {
    path: {
      type: String,
      required: true,
      unique: true,
      maxlength: MAX_SANDBOX_PATH_LENGTH,
      validate: { validator: isSafeSandboxPath, message: 'path must be a normalized path under /sandbox/' },
    },
    content: {
      type: String,
      default: '',
      validate: {
        validator: (value) => Buffer.byteLength(value, 'utf8') <= MAX_SANDBOX_FILE_BYTES,
        message: `content exceeds ${MAX_SANDBOX_FILE_BYTES} bytes`,
      },
    },
    sensitive: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const SandboxFile =
  mongoose.models.SandboxFile ?? mongoose.model('SandboxFile', sandboxFileSchema);
