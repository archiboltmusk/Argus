import { safeFetch } from "@/lib/safe-fetch";

const BIOMETRIC_CRED_KEY = "argus.biometric.credId.v1";

export async function isBiometricSupported(): Promise<boolean> {
  try {
    if (typeof window === "undefined" || !("PublicKeyCredential" in window)) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function isBiometricEnrolled(): boolean {
  try {
    return Boolean(localStorage.getItem(BIOMETRIC_CRED_KEY));
  } catch {
    return false;
  }
}

export async function enrollBiometric(userLabel = "Argus Profile"): Promise<boolean> {
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = crypto.getRandomValues(new Uint8Array(16));
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "Argus" },
        user: { id: userId, name: userLabel, displayName: userLabel },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
        },
        timeout: 30000,
      },
    })) as PublicKeyCredential | null;
    if (!cred) return false;
    const rawId = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
    localStorage.setItem(BIOMETRIC_CRED_KEY, rawId);
    return true;
  } catch {
    return false;
  }
}

export async function verifyBiometric(): Promise<boolean> {
  try {
    const rawB64 = localStorage.getItem(BIOMETRIC_CRED_KEY);
    if (!rawB64) return await enrollBiometric();
    const rawBytes = Uint8Array.from(atob(rawB64), (c) => c.charCodeAt(0));
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ type: "public-key", id: rawBytes }],
        userVerification: "required",
        timeout: 30000,
      },
    });
    return Boolean(assertion);
  } catch {
    return false;
  }
}

export async function probeLanEndpoint(url: string): Promise<boolean> {
  try {
    const res = await safeFetch(url, { method: "GET" });
    return res.ok;
  } catch {
    return false;
  }
}
