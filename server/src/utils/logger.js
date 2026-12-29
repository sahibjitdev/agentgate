const LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40 });

function threshold() {
  return process.env.NODE_ENV === 'test' ? LEVELS.error : LEVELS.info;
}

function serializeError(err) {
  if (!(err instanceof Error)) return { value: String(err) };
  const serialized = { name: err.name, message: err.message };
  if (err.code !== undefined) serialized.code = err.code;
  if (process.env.NODE_ENV !== 'production') serialized.stack = err.stack;
  return serialized;
}

function write(level, message, context) {
  if (LEVELS[level] < threshold()) return;
  const entry = { ts: new Date().toISOString(), level, msg: message };
  if (context) {
    for (const [key, value] of Object.entries(context)) {
      entry[key] = key === 'err' ? serializeError(value) : value;
    }
  }
  const line = JSON.stringify(entry);
  if (LEVELS[level] >= LEVELS.warn) console.error(line);
  else console.log(line);
}

export const logger = Object.freeze({
  debug: (message, context) => write('debug', message, context),
  info: (message, context) => write('info', message, context),
  warn: (message, context) => write('warn', message, context),
  error: (message, context) => write('error', message, context),
});
