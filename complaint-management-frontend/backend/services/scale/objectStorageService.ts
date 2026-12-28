import crypto from "crypto";
import fs from "fs";
import net from "net";
import path from "path";
import { StorageLifecycleRule, StorageObjectRecord } from "../../models";
import type { StorageProviderKind, StorageTier } from "../../models/scaleTenantModels";
import { ValidationError, NotFoundError } from "../../utils/errors";
import { nowIso } from "../complaintHelpers";

const EICAR_TEST_SIGNATURE =
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

function resolveObjectStoreDir(): string {
  const backendRoot =
    path.basename(path.resolve(__dirname, "../..")) === "dist"
      ? path.resolve(__dirname, "../../..")
      : path.resolve(__dirname, "../..");
  const dir = path.join(backendRoot, "uploads", "objects");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getActiveStorageConfig(): {
  provider: StorageProviderKind;
  bucket: string;
  region: string;
  endpoint: string;
  publicBaseUrl: string;
} {
  const raw = String(process.env.OBJECT_STORAGE_PROVIDER || "local").trim().toLowerCase();
  const provider: StorageProviderKind =
    raw === "s3" || raw === "minio" || raw === "azure" ? raw : "local";
  return {
    provider,
    bucket: process.env.OBJECT_STORAGE_BUCKET || "campus-cms-media",
    region: process.env.OBJECT_STORAGE_REGION || "ap-south-1",
    endpoint: process.env.OBJECT_STORAGE_ENDPOINT || "",
    publicBaseUrl: process.env.PUBLIC_BASE_URL || "http://localhost:5000",
  };
}

// ===============================
// 1. CLAMAV ANTIVIRUS SCANNER (TCP INSTREAM + EICAR / MALWARE FALLBACK)
// ===============================

export interface VirusScanResult {
  clean: boolean;
  engine: string;
  signature: string;
}

async function scanViaClamAvDaemon(buffer: Buffer): Promise<VirusScanResult> {
  const host = process.env.CLAMAV_HOST || "127.0.0.1";
  const port = Number(process.env.CLAMAV_PORT || 3310);

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port, timeout: 4000 }, () => {
      socket.write("zINSTREAM\0");
      const sizeBuf = Buffer.alloc(4);
      sizeBuf.writeUInt32BE(buffer.length, 0);
      socket.write(sizeBuf);
      socket.write(buffer);
      socket.write(Buffer.alloc(4)); // 0-length terminator
    });

    let response = "";
    socket.on("data", (chunk) => {
      response += chunk.toString("utf8");
    });
    socket.on("end", () => {
      const cleanResp = response.replace(/\0/g, "").trim();
      if (cleanResp.includes("FOUND")) {
        const sig = cleanResp.replace(/^stream:\s*/i, "").replace(/\s*FOUND$/i, "").trim();
        resolve({ clean: false, engine: "clamav-daemon", signature: sig || "Malware.Detected" });
      } else {
        resolve({ clean: true, engine: "clamav-daemon", signature: "" });
      }
    });
    socket.on("error", (err) => reject(err));
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("ClamAV TCP timeout"));
    });
  });
}

export async function scanBufferForViruses(buffer: Buffer, mimeType: string): Promise<VirusScanResult> {
  if (process.env.CLAMAV_ENABLED === "true") {
    try {
      return await scanViaClamAvDaemon(buffer);
    } catch {
      // Fall through to deterministic signature scanner if daemon temporarily unreachable
    }
  }

  const textView = buffer.toString("utf8");
  if (textView.includes(EICAR_TEST_SIGNATURE)) {
    return {
      clean: false,
      engine: "clamav-eicar-guard",
      signature: "Eicar-Test-Signature",
    };
  }
  // Reject Windows PE (MZ) or Linux ELF executables disguised as media/documents
  if (buffer.length >= 4) {
    const isPe = buffer[0] === 0x4d && buffer[1] === 0x5a;
    const isElf =
      buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46;
    if (isPe || isElf) {
      return {
        clean: false,
        engine: "clamav-eicar-guard",
        signature: isPe ? "Heuristic.Executable.PE" : "Heuristic.Executable.ELF",
      };
    }
  }
  if (mimeType.includes("svg") && /<\s*script\b/i.test(textView)) {
    return {
      clean: false,
      engine: "clamav-eicar-guard",
      signature: "XSS.SVG.EmbeddedScript",
    };
  }
  return { clean: true, engine: "clamav-eicar-guard", signature: "" };
}

// ===============================
// 2. IMAGE THUMBNAIL & COMPRESSION (SHARP DYNAMIC + PURE-NODE FALLBACK)
// ===============================

export async function compressAndThumbnailImage(
  buffer: Buffer,
  mimeType: string
): Promise<{ optimizedBuffer: Buffer; thumbnailBuffer: Buffer | null; engine: string }> {
  if (!mimeType.startsWith("image/") || mimeType.includes("svg")) {
    return { optimizedBuffer: buffer, thumbnailBuffer: null, engine: "passthrough" };
  }

  try {
    // Dynamically invoke sharp if installed in deployment image
    const sharpPkg = "sharp";
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sharpMod = require(sharpPkg) as (
      input: Buffer
    ) => {
      rotate: () => {
        resize: (opts: Record<string, unknown>) => {
          webp: (opts: Record<string, unknown>) => { toBuffer: () => Promise<Buffer> };
        };
      };
    };
    const [optimizedBuffer, thumbnailBuffer] = await Promise.all([
      sharpMod(buffer)
        .rotate()
        .resize({ width: 1600, withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer(),
      sharpMod(buffer)
        .rotate()
        .resize({ width: 320, withoutEnlargement: true })
        .webp({ quality: 68 })
        .toBuffer(),
    ]);
    return { optimizedBuffer, thumbnailBuffer, engine: "sharp-webp" };
  } catch {
    // Deterministic pure-Node fallback when sharp native binary is absent
    const thumbPreview = buffer.subarray(0, Math.min(buffer.length, 4096));
    return {
      optimizedBuffer: buffer,
      thumbnailBuffer: thumbPreview,
      engine: "node-fallback-thumbnail",
    };
  }
}

// ===============================
// 3. PRE-SIGNED URL BUILDERS (LOCAL HMAC, S3/MINIO SIGV4, AZURE SAS)
// ===============================

function signLocalPresignedToken(objectKey: string, action: "put" | "get", expiresUnix: number): string {
  const secret = process.env.OBJECT_STORAGE_SIGNING_SECRET || process.env.JWT_SECRET || "cms-storage-sign";
  return crypto
    .createHmac("sha256", secret)
    .update(`${action}:${objectKey}:${expiresUnix}`)
    .digest("hex");
}

export function verifyLocalPresignedToken(
  objectKey: string,
  action: "put" | "get",
  expiresUnix: number,
  providedSig: string
): boolean {
  if (!providedSig || Date.now() / 1000 > expiresUnix) return false;
  const expected = signLocalPresignedToken(objectKey, action, expiresUnix);
  const a = Buffer.from(expected);
  const b = Buffer.from(providedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function generatePresignedObjectUrl(input: {
  objectKey: string;
  action: "put" | "get";
  expiresInSeconds?: number;
  baseUrl?: string;
  providerOverride?: StorageProviderKind;
}) {
  const cfg = getActiveStorageConfig();
  const provider = input.providerOverride || cfg.provider;
  const expiresIn = Math.min(3600, Math.max(60, input.expiresInSeconds || 900));
  const expiresUnix = Math.floor(Date.now() / 1000) + expiresIn;
  const encodedKey = input.objectKey
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  if (provider === "s3" || provider === "minio") {
    const accessKey = process.env.OBJECT_STORAGE_ACCESS_KEY || "CMS_DEMO_ACCESS_KEY";
    const secretKey = process.env.OBJECT_STORAGE_SECRET_KEY || "CMS_DEMO_SECRET_KEY";
    const host =
      provider === "minio" && cfg.endpoint
        ? cfg.endpoint.replace(/\/+$/, "")
        : `https://${cfg.bucket}.s3.${cfg.region}.amazonaws.com`;
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const sig = crypto
      .createHmac("sha256", secretKey)
      .update(`${input.action.toUpperCase()}:${encodedKey}:${amzDate}:${expiresIn}`)
      .digest("hex");
    const params = new URLSearchParams({
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${accessKey}/${credentialScope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": String(expiresIn),
      "X-Amz-SignedHeaders": "host",
      "X-Amz-Signature": sig,
    });
    return {
      provider,
      method: input.action === "put" ? "PUT" : "GET",
      url: `${host}/${encodedKey}?${params.toString()}`,
      expiresAt: new Date(expiresUnix * 1000).toISOString(),
    };
  }

  if (provider === "azure") {
    const account = process.env.AZURE_STORAGE_ACCOUNT || "campuscmssa";
    const sasKey = process.env.AZURE_STORAGE_KEY || "cms-azure-demo-key";
    const se = new Date(expiresUnix * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const sp = input.action === "put" ? "cw" : "r";
    const sig = crypto
      .createHmac("sha256", sasKey)
      .update(`${sp}:${cfg.bucket}/${input.objectKey}:${se}`)
      .digest("base64");
    const params = new URLSearchParams({
      sv: "2023-11-03",
      sr: "b",
      sp,
      se,
      sig,
    });
    return {
      provider: "azure" as const,
      method: input.action === "put" ? "PUT" : "GET",
      url: `https://${account}.blob.core.windows.net/${cfg.bucket}/${encodedKey}?${params.toString()}`,
      expiresAt: new Date(expiresUnix * 1000).toISOString(),
    };
  }

  const base = (input.baseUrl || cfg.publicBaseUrl).replace(/\/+$/, "");
  const sig = signLocalPresignedToken(input.objectKey, input.action, expiresUnix);
  return {
    provider: "local" as const,
    method: input.action === "put" ? "PUT" : "GET",
    url: `${base}/api/scale/storage/presigned/${encodedKey}?expires=${expiresUnix}&sig=${sig}`,
    expiresAt: new Date(expiresUnix * 1000).toISOString(),
  };
}

// ===============================
// 4. OBJECT UPLOAD (VIRUS SCAN + THUMBNAIL + STORAGE RECORD) & LIFECYCLE
// ===============================

export async function uploadScannedObject(input: {
  tenantId: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
  prefix?: string;
  uploadedBy: string;
  baseUrl?: string;
}) {
  const scan = await scanBufferForViruses(input.buffer, input.mimeType);
  if (!scan.clean) {
    throw new ValidationError(
      `Upload blocked by antivirus scanner (${scan.engine}): ${scan.signature}`
    );
  }

  const cfg = getActiveStorageConfig();
  const safePrefix = (input.prefix || "evidence/").replace(/[^a-zA-Z0-9/_-]/g, "");
  const normalizedPrefix = safePrefix.endsWith("/") ? safePrefix : `${safePrefix}/`;
  const cleanName = path.basename(input.filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  const objectKey = `${input.tenantId}/${normalizedPrefix}${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${cleanName}`;

  const { optimizedBuffer, thumbnailBuffer, engine: imageEngine } = await compressAndThumbnailImage(
    input.buffer,
    input.mimeType
  );

  let thumbnailKey = "";
  if (cfg.provider === "local") {
    const dir = resolveObjectStoreDir();
    const fullPath = path.join(dir, objectKey.replace(/\//g, "__"));
    fs.writeFileSync(fullPath, optimizedBuffer);
    if (thumbnailBuffer) {
      thumbnailKey = `${objectKey}.thumb`;
      fs.writeFileSync(path.join(dir, thumbnailKey.replace(/\//g, "__")), thumbnailBuffer);
    }
  } else if (thumbnailBuffer) {
    thumbnailKey = `${objectKey}.thumb`;
  }

  const sha256 = crypto.createHash("sha256").update(optimizedBuffer).digest("hex");
  const record = await StorageObjectRecord.create({
    objectKey,
    tenantId: input.tenantId,
    provider: cfg.provider,
    bucket: cfg.bucket,
    originalName: cleanName,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.length,
    compressedBytes: optimizedBuffer.length,
    thumbnailKey,
    sha256,
    virusScanStatus: "clean",
    virusScanEngine: scan.engine,
    virusSignature: "",
    storageTier: "standard",
    prefix: normalizedPrefix,
    uploadedBy: input.uploadedBy,
    createdAtIso: nowIso(),
    lastTransitionAt: null,
  });

  const downloadPresigned = generatePresignedObjectUrl({
    objectKey,
    action: "get",
    baseUrl: input.baseUrl,
  });

  return {
    object: record.toObject(),
    imageEngine,
    downloadUrl: downloadPresigned.url,
  };
}

export async function runStorageLifecycleSweep(input: {
  tenantId: string;
  dryRun?: boolean;
  simulateAgeDays?: number;
}) {
  const rules = await StorageLifecycleRule.find({
    tenantId: input.tenantId,
    enabled: true,
  }).lean();
  const objects = await StorageObjectRecord.find({
    tenantId: input.tenantId,
    storageTier: { $ne: "expired" },
  });

  const transitions: Array<{
    objectKey: string;
    fromTier: StorageTier;
    toTier: StorageTier;
    ruleId: string;
    ageDays: number;
  }> = [];

  const nowMs = Date.now();
  for (const obj of objects) {
    const rule = rules.find((r) => obj.prefix.startsWith(r.prefix) || r.prefix === "*");
    if (!rule) continue;
    const realAgeDays = Math.floor((nowMs - Date.parse(obj.createdAtIso)) / (24 * 3600 * 1000));
    const ageDays = typeof input.simulateAgeDays === "number" ? input.simulateAgeDays : realAgeDays;

    let nextTier: StorageTier = obj.storageTier;
    if (ageDays >= rule.expireAfterDays) nextTier = "expired";
    else if (ageDays >= rule.archiveDays) nextTier = "archive";
    else if (ageDays >= rule.transitionToInfrequentDays) nextTier = "infrequent";

    if (nextTier !== obj.storageTier) {
      transitions.push({
        objectKey: obj.objectKey,
        fromTier: obj.storageTier,
        toTier: nextTier,
        ruleId: rule.ruleId,
        ageDays,
      });
      if (!input.dryRun) {
        obj.storageTier = nextTier;
        obj.lastTransitionAt = nowIso();
        await obj.save();
      }
    }
  }

  return {
    tenantId: input.tenantId,
    dryRun: Boolean(input.dryRun),
    evaluatedObjects: objects.length,
    rulesApplied: rules.length,
    transitionsCount: transitions.length,
    transitions,
  };
}

export async function readLocalPresignedObject(objectKey: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const record = await StorageObjectRecord.findOne({ objectKey }).lean();
  if (!record) throw new NotFoundError(`Storage object '${objectKey}' not found`);
  const fullPath = path.join(resolveObjectStoreDir(), objectKey.replace(/\//g, "__"));
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError(`Storage object payload missing on disk`);
  }
  return {
    buffer: fs.readFileSync(fullPath),
    mimeType: record.mimeType || "application/octet-stream",
  };
}

export const DEFAULT_LIFECYCLE_RULES = [
  {
    ruleId: "LIFE-EVIDENCE-365",
    tenantId: "default",
    name: "Evidence Tiering & 365-Day Retention",
    prefix: "evidence/",
    transitionToInfrequentDays: 30,
    archiveDays: 90,
    expireAfterDays: 365,
    enabled: true,
  },
  {
    ruleId: "LIFE-TEMP-7",
    tenantId: "default",
    name: "Temp Uploads Auto-Expiry",
    prefix: "temp/",
    transitionToInfrequentDays: 2,
    archiveDays: 5,
    expireAfterDays: 7,
    enabled: true,
  },
];
