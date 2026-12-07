export type DeclarativeExtractorRule = {
  id: string;
  hostPatterns: string[];
  headers?: Record<string, string>;
  tokenRefreshUrl?: string;
  preferRange?: boolean;
};

export type SignedExtractorBundle = {
  version: number;
  issuedAt: string;
  publicKeyHex: string;
  signatureHex: string;
  rules: DeclarativeExtractorRule[];
};

const QUARANTINE_STRIKE_LIMIT = 3;
const QUARANTINE_DURATION_MS = 30 * 60 * 1000; // 30 minutes

type QuarantineRecord = {
  strikes: number;
  quarantinedUntil: number;
  lastErrorStatus?: number;
};

const activeRules = new Map<string, DeclarativeExtractorRule>();
const quarantineMap = new Map<string, QuarantineRecord>();

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Verifies an Ed25519-signed declarative extractor bundle (never eval'ing code)
 * and hot-reloads the in-memory rule registry atomically without dropping active streams.
 */
export async function verifyAndHotReloadExtractors(
  bundle: SignedExtractorBundle,
  trustedPublicKeysHex: readonly string[],
): Promise<{ reloaded: boolean; count: number; reason?: string }> {
  const normalizedKey = bundle.publicKeyHex.trim().toLowerCase();
  if (!trustedPublicKeysHex.some((k) => k.trim().toLowerCase() === normalizedKey)) {
    return { reloaded: false, count: 0, reason: "Untrusted Ed25519 signer public key" };
  }

  if (typeof crypto === "undefined" || !crypto.subtle) {
    return { reloaded: false, count: 0, reason: "WebCrypto Ed25519 unavailable" };
  }

  try {
    const payload = JSON.stringify({
      version: bundle.version,
      issuedAt: bundle.issuedAt,
      rules: bundle.rules,
    });
    const keyBytes = hexToBytes(normalizedKey);
    const sigBytes = hexToBytes(bundle.signatureHex);
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyBytes.buffer as ArrayBuffer,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "Ed25519" },
      cryptoKey,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(payload),
    );
    if (!valid) {
      return { reloaded: false, count: 0, reason: "Invalid Ed25519 signature" };
    }
  } catch (err) {
    return {
      reloaded: false,
      count: 0,
      reason: err instanceof Error ? err.message : "Signature verification failed",
    };
  }

  // Atomic in-memory swap without touching active stream sessions.
  const next = new Map<string, DeclarativeExtractorRule>();
  for (const rule of bundle.rules) {
    if (rule?.id && Array.isArray(rule.hostPatterns)) {
      next.set(rule.id, rule);
    }
  }
  activeRules.clear();
  for (const [id, rule] of next) {
    activeRules.set(id, rule);
  }
  return { reloaded: true, count: activeRules.size };
}

export function getActiveExtractorRules(): DeclarativeExtractorRule[] {
  return Array.from(activeRules.values());
}

/**
 * 3-strike 30-minute circuit-breaker quarantine for 403/502 or dead sources.
 */
export function recordSourceStrike(
  sourceKey: string,
  statusCode: number,
  now = Date.now(),
): { quarantined: boolean; strikes: number; quarantinedUntil: number } {
  if (statusCode !== 403 && statusCode !== 502 && statusCode !== 0 && statusCode < 500) {
    return { quarantined: false, strikes: 0, quarantinedUntil: 0 };
  }
  const existing = quarantineMap.get(sourceKey) ?? { strikes: 0, quarantinedUntil: 0 };
  if (existing.quarantinedUntil > now) {
    return {
      quarantined: true,
      strikes: existing.strikes,
      quarantinedUntil: existing.quarantinedUntil,
    };
  }
  const nextStrikes = existing.strikes + 1;
  const quarantinedUntil =
    nextStrikes >= QUARANTINE_STRIKE_LIMIT ? now + QUARANTINE_DURATION_MS : 0;
  quarantineMap.set(sourceKey, {
    strikes: nextStrikes,
    quarantinedUntil,
    lastErrorStatus: statusCode,
  });
  return {
    quarantined: quarantinedUntil > now,
    strikes: nextStrikes,
    quarantinedUntil,
  };
}

export function isSourceQuarantined(sourceKey: string, now = Date.now()): boolean {
  const rec = quarantineMap.get(sourceKey);
  if (!rec) return false;
  if (rec.quarantinedUntil > 0 && now >= rec.quarantinedUntil) {
    quarantineMap.delete(sourceKey);
    return false;
  }
  return rec.quarantinedUntil > now;
}

export function clearSourceQuarantine(sourceKey: string): void {
  quarantineMap.delete(sourceKey);
}
