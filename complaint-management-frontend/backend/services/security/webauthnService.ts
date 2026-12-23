import crypto from "crypto";
import type { IWebAuthnCredential } from "../../models";
import { AuthError, ValidationError } from "../../utils/errors";

const CHALLENGE_TTL_MS = 5 * 60_000;
const usedChallengeIds = new Map<string, number>();

function getWebAuthnSecret(): string {
  return (
    process.env.WEBAUTHN_CHALLENGE_SECRET ||
    process.env.JWT_SECRET ||
    "cms-webauthn-dev-secret-change-in-prod"
  );
}

export function getWebAuthnRpConfig() {
  const rpId = (process.env.WEBAUTHN_RP_ID || "localhost").trim();
  const rpName = (process.env.WEBAUTHN_RP_NAME || "Campus CMS Governance Platform").trim();
  const origin = (process.env.WEBAUTHN_ORIGIN || "http://localhost:5173").trim();
  return { rpId, rpName, origin };
}

function base64UrlEncode(buf: Buffer | string): string {
  const raw = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  return raw.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(str: string): Buffer {
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

function pruneUsedChallenges(): void {
  const now = Date.now();
  for (const [id, exp] of usedChallengeIds.entries()) {
    if (exp <= now) usedChallengeIds.delete(id);
  }
}

interface SignedChallengePayload {
  id: string;
  challenge: string;
  purpose: "register" | "login" | "2fa";
  userId?: string;
  email?: string;
  exp: number;
}

function signChallengePayload(payload: SignedChallengePayload): string {
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", getWebAuthnSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifyAndConsumeChallengeToken(
  token: string,
  expectedPurpose: SignedChallengePayload["purpose"]
): SignedChallengePayload {
  pruneUsedChallenges();
  const parts = String(token || "").split(".");
  if (parts.length !== 2) {
    throw new ValidationError("Invalid WebAuthn challenge token");
  }
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getWebAuthnSecret())
    .update(body)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new ValidationError("WebAuthn challenge signature mismatch");
  }

  let parsed: SignedChallengePayload;
  try {
    parsed = JSON.parse(base64UrlDecode(body).toString("utf8")) as SignedChallengePayload;
  } catch {
    throw new ValidationError("Malformed WebAuthn challenge payload");
  }

  if (parsed.exp <= Date.now()) {
    throw new ValidationError("WebAuthn challenge expired; please restart passkey ceremony");
  }
  if (parsed.purpose !== expectedPurpose) {
    throw new ValidationError("WebAuthn challenge purpose mismatch");
  }
  if (usedChallengeIds.has(parsed.id)) {
    throw new ValidationError("WebAuthn challenge already consumed (replay blocked)");
  }
  usedChallengeIds.set(parsed.id, parsed.exp);
  return parsed;
}

export function createRegistrationOptions(params: {
  userId: string;
  email: string;
  name: string;
  existingCredentialIds?: string[];
  authenticatorAttachment?: "platform" | "cross-platform";
}) {
  const rp = getWebAuthnRpConfig();
  const challenge = base64UrlEncode(crypto.randomBytes(32));
  const id = crypto.randomBytes(8).toString("hex");
  const challengeToken = signChallengePayload({
    id,
    challenge,
    purpose: "register",
    userId: params.userId,
    email: params.email,
    exp: Date.now() + CHALLENGE_TTL_MS,
  });

  return {
    challengeToken,
    publicKey: {
      challenge,
      rp: { id: rp.rpId, name: rp.rpName },
      user: {
        id: base64UrlEncode(params.userId),
        name: params.email,
        displayName: params.name,
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 }, // ES256 (P-256)
        { type: "public-key", alg: -257 }, // RS256
      ],
      timeout: 60_000,
      attestation: "none",
      authenticatorSelection: {
        ...(params.authenticatorAttachment
          ? { authenticatorAttachment: params.authenticatorAttachment }
          : {}),
        residentKey: "preferred",
        userVerification: "preferred",
      },
      excludeCredentials: (params.existingCredentialIds || []).map((credId) => ({
        type: "public-key",
        id: credId,
      })),
    },
  };
}

export function verifyRegistrationResponse(params: {
  challengeToken: string;
  userId: string;
  credentialId: string;
  publicKeyPem: string;
  algorithm?: "ES256" | "RS256";
  clientDataJSON: string;
  deviceName?: string;
  authenticatorType?: "platform" | "cross-platform";
  transports?: string[];
}): IWebAuthnCredential {
  const challengePayload = verifyAndConsumeChallengeToken(params.challengeToken, "register");
  if (challengePayload.userId && challengePayload.userId !== params.userId) {
    throw new AuthError("Challenge does not belong to the authenticated user");
  }

  let clientData: { type?: string; challenge?: string; origin?: string };
  try {
    const raw = params.clientDataJSON.trim().startsWith("{")
      ? params.clientDataJSON
      : base64UrlDecode(params.clientDataJSON).toString("utf8");
    clientData = JSON.parse(raw) as { type?: string; challenge?: string; origin?: string };
  } catch {
    throw new ValidationError("Invalid clientDataJSON in WebAuthn registration");
  }

  if (clientData.type !== "webauthn.create") {
    throw new ValidationError("Expected clientDataJSON type 'webauthn.create'");
  }
  if (clientData.challenge !== challengePayload.challenge) {
    throw new ValidationError("WebAuthn registration challenge mismatch");
  }

  // Validate SPKI public key parses cleanly in Node crypto
  try {
    crypto.createPublicKey(params.publicKeyPem);
  } catch {
    throw new ValidationError("Invalid PEM public key for passkey registration");
  }

  return {
    credentialId: params.credentialId.trim(),
    publicKeyPem: params.publicKeyPem.trim(),
    algorithm: params.algorithm || "ES256",
    counter: 0,
    deviceName: (params.deviceName || "Platform Passkey").trim(),
    authenticatorType: params.authenticatorType || "platform",
    transports: params.transports?.length ? params.transports : ["internal"],
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
}

export function createAuthenticationOptions(params: {
  purpose: "login" | "2fa";
  email?: string;
  userId?: string;
  allowCredentials?: Array<{ credentialId: string; transports?: string[] }>;
}) {
  const rp = getWebAuthnRpConfig();
  const challenge = base64UrlEncode(crypto.randomBytes(32));
  const id = crypto.randomBytes(8).toString("hex");
  const challengeToken = signChallengePayload({
    id,
    challenge,
    purpose: params.purpose,
    userId: params.userId,
    email: params.email,
    exp: Date.now() + CHALLENGE_TTL_MS,
  });

  return {
    challengeToken,
    publicKey: {
      challenge,
      rpId: rp.rpId,
      timeout: 60_000,
      userVerification: "preferred",
      allowCredentials: (params.allowCredentials || []).map((c) => ({
        type: "public-key",
        id: c.credentialId,
        transports: c.transports || ["internal", "usb", "nfc", "ble"],
      })),
    },
  };
}

export function verifyAuthenticationAssertion(params: {
  challengeToken: string;
  expectedPurpose: "login" | "2fa";
  credential: IWebAuthnCredential;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}): { newCounter: number } {
  const challengePayload = verifyAndConsumeChallengeToken(
    params.challengeToken,
    params.expectedPurpose
  );

  const clientDataBuf = params.clientDataJSON.trim().startsWith("{")
    ? Buffer.from(params.clientDataJSON, "utf8")
    : base64UrlDecode(params.clientDataJSON);

  let clientData: { type?: string; challenge?: string; origin?: string };
  try {
    clientData = JSON.parse(clientDataBuf.toString("utf8")) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
  } catch {
    throw new ValidationError("Malformed clientDataJSON in passkey assertion");
  }

  if (clientData.type !== "webauthn.get") {
    throw new ValidationError("Expected clientDataJSON type 'webauthn.get'");
  }
  if (clientData.challenge !== challengePayload.challenge) {
    throw new AuthError("Passkey assertion challenge mismatch");
  }

  const authDataBuf = base64UrlDecode(params.authenticatorData);
  if (authDataBuf.length < 37) {
    throw new ValidationError("WebAuthn authenticatorData must be at least 37 bytes");
  }

  // Verify RP ID hash (first 32 bytes)
  const rp = getWebAuthnRpConfig();
  const expectedRpHash = crypto.createHash("sha256").update(rp.rpId).digest();
  const providedRpHash = authDataBuf.subarray(0, 32);
  if (!crypto.timingSafeEqual(expectedRpHash, providedRpHash)) {
    throw new AuthError("WebAuthn RP ID hash mismatch");
  }

  // Verify User Present (UP) flag bit 0x01
  const flags = authDataBuf[32];
  if ((flags & 0x01) === 0) {
    throw new AuthError("WebAuthn User Present (UP) flag is not set");
  }

  // Extract 32-bit big-endian signCount (bytes 33..36) and check replay protection
  const signCount = authDataBuf.readUInt32BE(33);
  if (signCount > 0 && params.credential.counter > 0 && signCount <= params.credential.counter) {
    throw new AuthError("Passkey signCount did not advance — possible cloned authenticator");
  }

  // Verify signature over authenticatorData || SHA-256(clientDataJSON)
  const clientDataHash = crypto.createHash("sha256").update(clientDataBuf).digest();
  const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
  const signatureBuf = base64UrlDecode(params.signature);

  const keyObj = crypto.createPublicKey(params.credential.publicKeyPem);
  const ok = crypto.verify("sha256", signedPayload, keyObj, signatureBuf);
  if (!ok) {
    throw new AuthError("Invalid WebAuthn cryptographic assertion signature");
  }

  return { newCounter: Math.max(signCount, params.credential.counter + 1) };
}
