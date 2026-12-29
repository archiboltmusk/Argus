const SENSITIVE_KEY_RE =
  /(token|key|secret|password|passphrase|auth|credential|cookie|bearer|pin|webhook|discordurl|telegramurl|email|chatid|accountid)/i;

const PRIVATE_URL_KEY_RE = /(webdavurl|remotestreamserverurl|communitysyncurl|e2esyncendpoint)/i;

/** Scrub tokens, API keys, URL credentials, emails, and private IPv4 addresses from free text. */
export function redactSensitiveText(input: string): string {
  if (!input) return input;
  return input
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]")
    .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, "$1[REDACTED]:[REDACTED]@")
    .replace(
      /([?&](?:api_?key|key|token|access_?token|auth|secret|password|pass|sig|signature)=)[^&\s"'`)]+/gi,
      "$1[REDACTED]",
    )
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
    .replace(
      /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?::\d{1,5})?\b/g,
      "[REDACTED_LAN_IP]",
    );
}

/** Return a copy of a settings object with sensitive keys, PINs, tokens, and custom code stripped. */
export function stripSensitiveSettingsKeys<T extends Record<string, unknown>>(
  settings: T,
  opts?: { stripCustomCode?: boolean },
): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (SENSITIVE_KEY_RE.test(key) || PRIVATE_URL_KEY_RE.test(key)) continue;
    if (
      opts?.stripCustomCode &&
      (key === "customCss" || key === "customJs" || key === "customHtml")
    ) {
      continue;
    }
    out[key] = value;
  }
  return out as Partial<T>;
}

export function redactSecrets(data: unknown): unknown {
  if (typeof data === "string") return redactSensitiveText(data);
  if (typeof data !== "object" || data === null) return data;
  if (Array.isArray(data)) return data.map(redactSecrets);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if ((SENSITIVE_KEY_RE.test(key) || PRIVATE_URL_KEY_RE.test(key)) && typeof value === "string") {
      out[key] = value.length > 0 ? "[REDACTED]" : "";
    } else if (typeof value === "object" && value !== null) {
      out[key] = redactSecrets(value);
    } else if (typeof value === "string") {
      out[key] = redactSensitiveText(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function exportRedactedDiagnostics(settings?: unknown): string {
  const sanitized = redactSecrets(settings ?? {});
  return JSON.stringify(sanitized, null, 2);
}
