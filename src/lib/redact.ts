/**
 * Security rule: government ID numbers, insurance policy numbers, bank/card
 * account numbers, passwords and one-time codes never reach the database.
 *
 * This runs before anything is written. The database applies the same rules
 * again in a trigger (supabase/migrations/20261206000002_guardrails.sql), so
 * keep the two in sync.
 */

const CARD = /\b\d(?:[ -]?\d){14,18}\b/g;
const PAN_IN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const AADHAAR = /(?<!\+)\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const PASSWORD = /((?:password|passcode|pwd)\s*(?:is|:|=)\s*)\S{4,}/gi;
const LABELLED = new RegExp(
  "((?:password|passcode|pwd|pin|otp|one[- ]time (?:pass(?:word|code)|code)|verification code|security code|cvv|" +
    "policy\\s*(?:no\\.?|number|#)|account\\s*(?:no\\.?|number|#)|a/c\\s*(?:no\\.?)?|" +
    "passport\\s*(?:no\\.?|number|#)?|aadhaa?r\\s*(?:no\\.?|number|#)?|pan\\s*(?:no\\.?|number|#)?|" +
    "ssn|social security(?: number)?|licen[cs]e\\s*(?:no\\.?|number|#))" +
    "\\s*(?:is|:|#|-|=)?\\s*)(?=[A-Za-z/-]*\\d)[A-Za-z0-9/-]{4,}",
  "gi",
);

export function redactSensitive(input: string): string;
export function redactSensitive(input: string | null | undefined): string | null;
export function redactSensitive(input: string | null | undefined): string | null {
  if (input == null) return null;
  return input
    .replace(CARD, "[REDACTED-CARD]")
    .replace(PAN_IN, "[REDACTED-ID]")
    .replace(AADHAAR, "[REDACTED-ID]")
    .replace(SSN, "[REDACTED-ID]")
    .replace(PASSWORD, "$1[REDACTED]")
    .replace(LABELLED, "$1[REDACTED]");
}
