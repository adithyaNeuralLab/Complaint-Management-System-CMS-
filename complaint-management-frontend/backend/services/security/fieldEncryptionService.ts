import crypto from "crypto";
import { Complaint, User } from "../../models";
import { ValidationError } from "../../utils/errors";

const ENVELOPE_PREFIX = "enc:v1:";

const runtimeKeys = new Map<string, Buffer>();
let runtimeActiveKeyId: string | null = null;

function deriveKey32(material: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(material.trim())) {
    return Buffer.from(material.trim(), "hex");
  }
  return crypto.createHash("sha256").update(material).digest();
}

function loadEnvKeyring(): Map<string, Buffer> {
  const ring = new Map<string, Buffer>();
  const rawList = (process.env.FIELD_ENCRYPTION_KEYS || "").trim();
  if (rawList) {
    for (const pair of rawList.split(",")) {
      const idx = pair.indexOf(":");
      if (idx <= 0) continue;
      const keyId = pair.slice(0, idx).trim();
      const secret = pair.slice(idx + 1).trim();
      if (keyId && secret) {
        ring.set(keyId, deriveKey32(secret));
      }
    }
  }

  if (ring.size === 0) {
    const fallbackSecret =
      process.env.FIELD_ENCRYPTION_KEY ||
      process.env.JWT_SECRET ||
      "cms-field-encryption-default-k1";
    ring.set("k1", deriveKey32(fallbackSecret));
  }

  for (const [k, v] of runtimeKeys.entries()) {
    ring.set(k, v);
  }
  return ring;
}

export function getActiveEncryptionKeyId(): string {
  const ring = loadEnvKeyring();
  if (runtimeActiveKeyId && ring.has(runtimeActiveKeyId)) {
    return runtimeActiveKeyId;
  }
  const envActive = (process.env.FIELD_ENCRYPTION_ACTIVE_KEY_ID || "").trim();
  if (envActive && ring.has(envActive)) {
    return envActive;
  }
  return Array.from(ring.keys())[0];
}

export function listEncryptionKeyMetadata(): {
  activeKeyId: string;
  keyIds: string[];
} {
  const ring = loadEnvKeyring();
  return {
    activeKeyId: getActiveEncryptionKeyId(),
    keyIds: Array.from(ring.keys()),
  };
}

export function registerRotationKey(keyId: string, rawKeyHexOrPassphrase?: string): string {
  const cleanId = keyId.trim();
  if (!/^[a-zA-Z0-9_-]{2,32}$/.test(cleanId)) {
    throw new ValidationError("Key ID must be 2–32 alphanumeric/dash/underscore characters");
  }
  const keyBuf = rawKeyHexOrPassphrase
    ? deriveKey32(rawKeyHexOrPassphrase)
    : crypto.randomBytes(32);
  runtimeKeys.set(cleanId, keyBuf);
  runtimeActiveKeyId = cleanId;
  return cleanId;
}

export function resetRuntimeEncryptionKeys(): void {
  runtimeKeys.clear();
  runtimeActiveKeyId = null;
}

export function isEncryptedField(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(ENVELOPE_PREFIX);
}

export function getEncryptedFieldKeyId(value: string): string | null {
  if (!isEncryptedField(value)) return null;
  const parts = value.slice(ENVELOPE_PREFIX.length).split(":");
  return parts.length === 4 ? parts[0] : null;
}

export function encryptField(plaintext: string, explicitKeyId?: string): string {
  const raw = String(plaintext ?? "");
  if (!raw) return "";
  if (isEncryptedField(raw)) {
    const currentKeyId = getEncryptedFieldKeyId(raw);
    const targetKeyId = explicitKeyId || getActiveEncryptionKeyId();
    if (currentKeyId === targetKeyId) return raw;
    return encryptField(decryptField(raw), targetKeyId);
  }

  const ring = loadEnvKeyring();
  const keyId = explicitKeyId || getActiveEncryptionKeyId();
  const keyBuf = ring.get(keyId);
  if (!keyBuf) {
    throw new ValidationError(`Encryption key '${keyId}' is not configured in keyring`);
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(raw, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENVELOPE_PREFIX}${keyId}:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptField(ciphertext: string): string {
  const raw = String(ciphertext ?? "");
  if (!raw || !isEncryptedField(raw)) return raw;

  const parts = raw.slice(ENVELOPE_PREFIX.length).split(":");
  if (parts.length !== 4) {
    throw new ValidationError("Malformed encrypted field envelope");
  }
  const [keyId, ivB64, tagB64, dataB64] = parts;
  const ring = loadEnvKeyring();
  const keyBuf = ring.get(keyId);
  if (!keyBuf) {
    throw new ValidationError(`Decryption key '${keyId}' not found in keyring`);
  }

  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuf, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export const SENSITIVE_COMPLAINT_FIELDS = [
  "description",
  "student_phone",
  "student_email",
] as const;

export function encryptSensitiveComplaintData<
  T extends {
    is_confidential?: boolean;
    description?: string;
    student_phone?: string;
    student_email?: string;
    encrypted_fields?: string[];
    encryption_key_id?: string;
  },
>(doc: T, keyId?: string): T {
  const activeId = keyId || getActiveEncryptionKeyId();
  const encryptedFields: string[] = [];

  if (doc.is_confidential) {
    if (doc.description) {
      doc.description = encryptField(doc.description, activeId);
      encryptedFields.push("description");
    }
    if (doc.student_phone) {
      doc.student_phone = encryptField(doc.student_phone, activeId);
      encryptedFields.push("student_phone");
    }
    if (doc.student_email) {
      doc.student_email = encryptField(doc.student_email, activeId);
      encryptedFields.push("student_email");
    }
    doc.encrypted_fields = encryptedFields;
    doc.encryption_key_id = activeId;
  }
  return doc;
}

export function decryptSensitiveComplaintData<
  T extends {
    description?: string;
    student_phone?: string;
    student_email?: string;
  },
>(doc: T): T {
  if (!doc) return doc;
  const copy = { ...doc };
  if (copy.description && isEncryptedField(copy.description)) {
    copy.description = decryptField(copy.description);
  }
  if (copy.student_phone && isEncryptedField(copy.student_phone)) {
    copy.student_phone = decryptField(copy.student_phone);
  }
  if (copy.student_email && isEncryptedField(copy.student_email)) {
    copy.student_email = decryptField(copy.student_email);
  }
  return copy;
}

export interface KeyRotationSummary {
  previousKeyId: string;
  activeKeyId: string;
  rotatedComplaints: number;
  rotatedUsers: number;
  rotatedAt: string;
}

export async function rotateEncryptedRecords(params: {
  newKeyId: string;
  newKeyMaterial?: string;
}): Promise<KeyRotationSummary> {
  const previousKeyId = getActiveEncryptionKeyId();
  const activeKeyId = registerRotationKey(params.newKeyId, params.newKeyMaterial);

  let rotatedComplaints = 0;
  const complaints = await Complaint.find({
    $or: [
      { is_confidential: true },
      { encrypted_fields: { $exists: true, $ne: [] } },
      { description: /^enc:v1:/ },
      { student_phone: /^enc:v1:/ },
    ],
  });

  for (const c of complaints) {
    let changed = false;
    const fields = new Set<string>(c.encrypted_fields || []);

    for (const f of SENSITIVE_COMPLAINT_FIELDS) {
      const val = c[f];
      if (!val) continue;
      if (isEncryptedField(val) || c.is_confidential) {
        const plain = decryptField(val);
        c[f] = encryptField(plain, activeKeyId);
        fields.add(f);
        changed = true;
      }
    }

    if (changed) {
      c.encrypted_fields = Array.from(fields);
      c.encryption_key_id = activeKeyId;
      await c.save();
      rotatedComplaints += 1;
    }
  }

  let rotatedUsers = 0;
  const users = await User.find({
    $or: [{ phone: /^enc:v1:/ }, { whatsapp: /^enc:v1:/ }],
  });
  for (const u of users) {
    let changed = false;
    if (u.phone && isEncryptedField(u.phone)) {
      u.phone = encryptField(decryptField(u.phone), activeKeyId);
      changed = true;
    }
    if (u.whatsapp && isEncryptedField(u.whatsapp)) {
      u.whatsapp = encryptField(decryptField(u.whatsapp), activeKeyId);
      changed = true;
    }
    if (changed) {
      await u.save();
      rotatedUsers += 1;
    }
  }

  return {
    previousKeyId,
    activeKeyId,
    rotatedComplaints,
    rotatedUsers,
    rotatedAt: new Date().toISOString(),
  };
}
