import { AUDIT_GENESIS_HASH, AuditLog, computeAuditEntryHash } from "../../models";

export interface AuditChainIssue {
  seq: number;
  auditId: string;
  reason: string;
  expectedHash?: string;
  actualHash?: string;
}

export interface AuditChainVerificationResult {
  valid: boolean;
  checkedCount: number;
  genesisHash: string;
  latestHash: string;
  verifiedAt: string;
  issues: AuditChainIssue[];
}

export async function verifyAuditLogIntegrity(): Promise<AuditChainVerificationResult> {
  const logs = await AuditLog.find({}).sort({ seq: 1, createdAt: 1, _id: 1 }).lean();
  const issues: AuditChainIssue[] = [];
  let expectedPrevHash = AUDIT_GENESIS_HASH;
  let lastValidHash = AUDIT_GENESIS_HASH;

  for (let idx = 0; idx < logs.length; idx += 1) {
    const entry = logs[idx];
    const expectedSeq = idx + 1;
    const seq = typeof entry.seq === "number" ? entry.seq : expectedSeq;
    const prevHash = entry.prevHash || "";
    const storedHash = entry.entryHash || "";
    const auditId = String(entry._id);

    if (typeof entry.seq !== "number" || !storedHash) {
      issues.push({
        seq,
        auditId,
        reason: "Missing hash-chain metadata (legacy unchained entry — run backfill migration)",
      });
      continue;
    }

    if (seq !== expectedSeq) {
      issues.push({
        seq,
        auditId,
        reason: `Sequence gap or reordering detected (expected seq ${expectedSeq}, found ${seq})`,
      });
    }

    if (prevHash !== expectedPrevHash) {
      issues.push({
        seq,
        auditId,
        reason: "Previous-hash link broken (prior entry modified or deleted)",
        expectedHash: expectedPrevHash,
        actualHash: prevHash,
      });
    }

    const recomputed = computeAuditEntryHash({
      seq,
      prevHash,
      actorId: entry.actorId || "anonymous",
      actorEmail: entry.actorEmail || "",
      actorRole: entry.actorRole || "Guest",
      action: entry.action,
      targetType: entry.targetType || "System",
      targetId: entry.targetId || "",
      details: entry.details || "",
      ip: entry.ip || "",
    });

    if (recomputed !== storedHash) {
      issues.push({
        seq,
        auditId,
        reason: "Payload hash mismatch — audit record was tampered with after creation",
        expectedHash: recomputed,
        actualHash: storedHash,
      });
    }

    expectedPrevHash = storedHash;
    lastValidHash = storedHash;
  }

  return {
    valid: issues.length === 0,
    checkedCount: logs.length,
    genesisHash: AUDIT_GENESIS_HASH,
    latestHash: lastValidHash,
    verifiedAt: new Date().toISOString(),
    issues,
  };
}

export async function backfillAuditLogChain(): Promise<{
  migratedCount: number;
  latestHash: string;
}> {
  const logs = await AuditLog.find({}).sort({ createdAt: 1, _id: 1 });
  let prevHash = AUDIT_GENESIS_HASH;
  let seq = 0;

  for (const doc of logs) {
    seq += 1;
    const entryHash = computeAuditEntryHash({
      seq,
      prevHash,
      actorId: doc.actorId || "anonymous",
      actorEmail: doc.actorEmail || "",
      actorRole: doc.actorRole || "Guest",
      action: doc.action,
      targetType: doc.targetType || "System",
      targetId: doc.targetId || "",
      details: doc.details || "",
      ip: doc.ip || "",
    });
    await AuditLog.updateOne(
      { _id: doc._id },
      { $set: { seq, prevHash, entryHash } }
    );
    prevHash = entryHash;
  }

  return { migratedCount: seq, latestHash: prevHash };
}
