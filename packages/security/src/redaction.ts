/**
 * Output sanitisation helpers. Anything derived from project content or from a
 * third party passes through here before it is shown or logged.
 */

const SENSITIVE_KEY = /(pass(word)?|secret|token|api[-_]?key|authorization|private[-_]?key|credential|cookie|session)/i;

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth-limit]';
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => redactValue(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redactValue(val, depth + 1);
  }
  return out;
}

const ABSOLUTE_PATH = /(?:[A-Za-z]:\\[^\s"']+|\/(?:home|Users|root|var|tmp|opt)\/[^\s"']+)/g;

/** Strip absolute filesystem paths from text that leaves the machine. */
export function stripAbsolutePaths(text: string): string {
  return text.replace(ABSOLUTE_PATH, '[path]');
}

const TOKEN_LIKE = /\b(?:sk|pk|ghp|gho|xox[baprs])[-_][A-Za-z0-9_-]{10,}\b/g;

export function stripTokenLike(text: string): string {
  return text.replace(TOKEN_LIKE, '[redacted]');
}

export function sanitizeForClient(text: string): string {
  return stripTokenLike(stripAbsolutePaths(text));
}
