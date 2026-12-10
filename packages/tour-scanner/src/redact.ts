const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const HEX = /\b[0-9a-f]{32,}\b/gi;
const BASE64 = /\b[A-Za-z0-9+/]{40,}={0,2}\b/g;

/** Field names that must never be read, whatever their value. */
const SECRET_FIELD = /pass(word)?|token|secret|api[-_]?key|otp|cvv|cvc|ssn|iban|card[-_]?number/i;

export const REDACTED = '[redacted]';

export function isSecretField(name: string | null, type: string | null): boolean {
  if (type === 'password') return true;
  if (!name) return false;
  return SECRET_FIELD.test(name);
}

/**
 * Redaction happens before anything is stored. An email, a phone number or a
 * long token in visible text is evidence about the user's customers, not about
 * the tour.
 */
export function redactText(value: string): string {
  return value
    .replace(EMAIL, REDACTED)
    .replace(HEX, REDACTED)
    .replace(BASE64, REDACTED)
    .replace(PHONE, REDACTED);
}
