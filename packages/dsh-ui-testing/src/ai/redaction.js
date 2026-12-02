// Free text is not a safe place for credentials. Drop whole credential-bearing
// fields (rather than guessing where a header, quoted value, or cookie ends).
const SECRET_FIELD = /(?:\b(?:authorization|cookies?|pass(?:word|wd|phrase)|pwd|(?:x[-_ ])?api[-_ ]?key|(?:access|refresh|auth|session|csrf)[-_ ]?token|session[-_ ]?id|(?:client|api)[-_ ]?secret|secret|token)["']?\s*[:=]|(?:密码|令牌|密钥|口令)\s*[:：=]|\b(?:bearer|basic)\s+[\w+/.=-]{8,}|-----\s*(?:BEGIN|END)\b|<[!?\p{L}/][^>]*>|\b(?:data|javascript):)/iu;

const LOCATOR = /\b(?:[a-z][a-z\d+.-]*:\/\/|www\.)[^\s<>"'`]+|(?<![\p{L}\p{N}])(?:\/[^\s<>"'`/][^\s<>"'`]*|[a-z]:\\[^\s<>"'`]+)|\b[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}\b|(?<!\d)(?:\+?\d[ .()-]*){9,}\d(?!\d)|\b(?:[A-Za-z\d+_\/-]{32,}={0,2}|(?:sk|gh[pousr])[-_][\w-]{12,})\b/giu;

/** Minimize obvious sensitive locators and credential patterns before truncation. */
export function redactDesignText(value) {
  if (SECRET_FIELD.test(value)) return '[redacted]';
  return value.replace(LOCATOR, '[redacted]');
}
