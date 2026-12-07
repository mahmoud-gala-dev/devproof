const PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{10,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{10,}/gi,
  /\bkey=[A-Za-z0-9_-]{10,}/gi,
];

/** Nothing that looks like a credential leaves this layer, including error text. */
export function redactSecrets(text: string, extra: Array<string | null | undefined> = []): string {
  let output = text;
  for (const secret of extra) {
    if (secret && secret.length >= 6) output = output.split(secret).join('[redacted]');
  }
  for (const pattern of PATTERNS) output = output.replace(pattern, '[redacted]');
  return output;
}
