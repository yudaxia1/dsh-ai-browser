/** An actionable error returned by the browser workbench. */
export class WorkbenchError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'WorkbenchError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/** Reject malformed values before they reach storage or a browser process. */
export function requireText(value, name, maxLength = 4000, { optional = false } = {}) {
  if (optional && (value === undefined || value === null)) return '';
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.length > maxLength) {
    throw new WorkbenchError('INVALID_INPUT', `${name} must be ${optional ? 'a' : 'a nonempty'} string of at most ${maxLength} characters.`);
  }
  return value.trim();
}
