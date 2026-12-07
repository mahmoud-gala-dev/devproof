import { createHash } from 'node:crypto';

/**
 * The identity of a narration script. Whitespace is normalised first, so a stray
 * newline does not invalidate paid audio, while any real word change does.
 */
export function narrationScriptHash(text: string): string {
  const normalised = text.replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(normalised, 'utf8').digest('hex');
}

/** True when the stored audio was generated from a different script. */
export function isNarrationStale(script: string, storedHash: string | null): boolean {
  if (!storedHash) return true;
  return narrationScriptHash(script) !== storedHash;
}
