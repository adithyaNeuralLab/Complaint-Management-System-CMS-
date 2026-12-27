import Dexie from "dexie";

const HAS_IDB = typeof indexedDB !== "undefined";

let dexieInstance = null;
function getDexieDb() {
  if (!HAS_IDB) return null;
  if (!dexieInstance) {
    const db = new Dexie("CampusCmsOfflineDB");
    db.version(1).stores({
      drafts: "++id, draftId, savedAt, status, nextRetryAt",
      cachedComplaints: "complaint_id, status, updatedAt",
      pendingMutations: "++id, mutationId, complaintId, status, attempts, nextRetryAt",
      conflicts: "++id, conflictId, complaintId, resolved, createdAt",
      secureMeta: "key",
    });
    dexieInstance = db;
  }
  return dexieInstance;
}

// Deterministic in-memory fallback used when IndexedDB is unavailable (e.g. headless jsdom tests)
const memoryStore = {
  drafts: [],
  cachedComplaints: new Map(),
  pendingMutations: [],
  conflicts: [],
  secureMeta: new Map(),
};

let seq = 0;

export function resetMemoryOfflineStore() {
  memoryStore.drafts = [];
  memoryStore.cachedComplaints.clear();
  memoryStore.pendingMutations = [];
  memoryStore.conflicts = [];
  memoryStore.secureMeta.clear();
}

export function computeBackoffDelayMs(attempts, baseMs = 1000, maxMs = 60_000) {
  const safeAttempts = Math.max(1, Number(attempts) || 1);
  return Math.min(maxMs, baseMs * 2 ** (safeAttempts - 1));
}

export async function registerBackgroundSyncTag(tag = "cms-offline-sync") {
  try {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && "sync" in reg && typeof reg.sync.register === "function") {
        await reg.sync.register(tag);
        return true;
      }
    }
  } catch {
    // Background Sync API not supported in this browser; online event fallback handles sync
  }
  return false;
}

export async function listOfflineDraftsDb() {
  const db = getDexieDb();
  if (db) {
    return db.drafts.orderBy("savedAt").toArray();
  }
  return [...memoryStore.drafts];
}

export async function addOfflineDraftDb(payload) {
  const record = {
    draftId: `IDB-DRAFT-${Date.now()}-${++seq}`,
    savedAt: new Date().toISOString(),
    status: "pending",
    attempts: 0,
    nextRetryAt: 0,
    lastError: "",
    payload,
  };
  const db = getDexieDb();
  if (db) {
    await db.drafts.add(record);
  } else {
    memoryStore.drafts.push(record);
  }
  await registerBackgroundSyncTag();
  return record;
}

export async function removeOfflineDraftDb(draftId) {
  const db = getDexieDb();
  if (db) {
    await db.drafts.where("draftId").equals(draftId).delete();
  } else {
    memoryStore.drafts = memoryStore.drafts.filter((d) => d.draftId !== draftId);
  }
}

export async function cacheComplaintsOffline(complaints = []) {
  const now = new Date().toISOString();
  const db = getDexieDb();
  const records = complaints.map((c) => ({
    ...c,
    updatedAt: c.updatedAt || now,
  }));
  if (db) {
    await db.cachedComplaints.bulkPut(records);
  } else {
    for (const r of records) {
      if (r.complaint_id) memoryStore.cachedComplaints.set(r.complaint_id, r);
    }
  }
  return records.length;
}

export async function getCachedComplaintsOffline() {
  const db = getDexieDb();
  if (db) {
    return db.cachedComplaints.toArray();
  }
  return Array.from(memoryStore.cachedComplaints.values());
}

export async function enqueueOfflineMutation({
  complaintId,
  operation = "update",
  baseVersion = 1,
  changes = {},
}) {
  const record = {
    mutationId: `MUT-${Date.now()}-${++seq}`,
    complaintId,
    operation,
    baseVersion,
    changes,
    status: "pending",
    attempts: 0,
    nextRetryAt: 0,
    lastError: "",
    createdAt: new Date().toISOString(),
  };
  const db = getDexieDb();
  if (db) {
    await db.pendingMutations.add(record);
  } else {
    memoryStore.pendingMutations.push(record);
  }
  await registerBackgroundSyncTag();
  return record;
}

export async function listPendingMutationsDb() {
  const db = getDexieDb();
  if (db) {
    return db.pendingMutations.toArray();
  }
  return [...memoryStore.pendingMutations];
}

export async function listSyncConflictsDb() {
  const db = getDexieDb();
  if (db) {
    return db.conflicts.filter((c) => !c.resolved).toArray();
  }
  return memoryStore.conflicts.filter((c) => !c.resolved);
}

export async function recordSyncConflict({
  mutationId,
  complaintId,
  localChanges,
  serverState,
}) {
  const conflict = {
    conflictId: `CNF-SYNC-${Date.now()}-${++seq}`,
    mutationId,
    complaintId,
    localChanges,
    serverState,
    resolved: false,
    resolution: "pending",
    createdAt: new Date().toISOString(),
  };
  const db = getDexieDb();
  if (db) {
    await db.conflicts.add(conflict);
  } else {
    memoryStore.conflicts.push(conflict);
  }
  return conflict;
}

export async function resolveSyncConflictDb(conflictId, resolution, applyFn) {
  const db = getDexieDb();
  const conflict = db
    ? await db.conflicts.where("conflictId").equals(conflictId).first()
    : memoryStore.conflicts.find((c) => c.conflictId === conflictId);
  if (!conflict) return null;

  let mergedPayload = conflict.serverState;
  if (resolution.strategy === "keep_local") {
    mergedPayload = {
      ...conflict.serverState,
      ...conflict.localChanges,
      expected_version: conflict.serverState?.version,
    };
  } else if (resolution.strategy === "manual_merge") {
    mergedPayload = {
      ...conflict.serverState,
      ...resolution.mergedFields,
      expected_version: conflict.serverState?.version,
    };
  }

  if (resolution.strategy !== "keep_server" && typeof applyFn === "function") {
    await applyFn(conflict.complaintId, mergedPayload);
  }

  if (db) {
    await db.conflicts
      .where("conflictId")
      .equals(conflictId)
      .modify({ resolved: true, resolution: resolution.strategy });
    await db.pendingMutations.where("mutationId").equals(conflict.mutationId).delete();
  } else {
    conflict.resolved = true;
    conflict.resolution = resolution.strategy;
    memoryStore.pendingMutations = memoryStore.pendingMutations.filter(
      (m) => m.mutationId !== conflict.mutationId
    );
  }
  return { ...conflict, resolved: true, resolution: resolution.strategy, mergedPayload };
}

/**
 * Processes offline drafts & pending mutations with exponential backoff retry
 * and configurable conflict resolution ('last-write-wins' | 'manual-merge').
 */
export async function syncOfflineQueueWithBackoff({
  submitDraftFn,
  applyMutationFn,
  conflictStrategy = "manual-merge",
  baseBackoffMs = 1000,
  nowMs = Date.now(),
}) {
  const summary = {
    syncedDrafts: 0,
    syncedMutations: 0,
    retriedLater: 0,
    conflictsDetected: 0,
    autoResolvedLww: 0,
    errors: [],
  };

  const db = getDexieDb();
  const drafts = await listOfflineDraftsDb();

  for (const draft of drafts) {
    if (draft.nextRetryAt && draft.nextRetryAt > nowMs) {
      summary.retriedLater += 1;
      continue;
    }
    try {
      await submitDraftFn(draft.payload);
      await removeOfflineDraftDb(draft.draftId);
      summary.syncedDrafts += 1;
    } catch (err) {
      const nextAttempts = (draft.attempts || 0) + 1;
      const delay = computeBackoffDelayMs(nextAttempts, baseBackoffMs);
      const patch = {
        status: "retry_scheduled",
        attempts: nextAttempts,
        nextRetryAt: nowMs + delay,
        lastError: err?.message || "Offline sync error",
      };
      if (db) {
        await db.drafts.where("draftId").equals(draft.draftId).modify(patch);
      } else {
        Object.assign(draft, patch);
      }
      summary.retriedLater += 1;
      summary.errors.push(patch.lastError);
    }
  }

  const mutations = await listPendingMutationsDb();
  for (const mut of mutations) {
    if (mut.status === "conflict") continue;
    if (mut.nextRetryAt && mut.nextRetryAt > nowMs) {
      summary.retriedLater += 1;
      continue;
    }
    try {
      await applyMutationFn(mut.complaintId, {
        ...mut.changes,
        expected_version: mut.baseVersion,
      });
      if (db) {
        await db.pendingMutations.where("mutationId").equals(mut.mutationId).delete();
      } else {
        memoryStore.pendingMutations = memoryStore.pendingMutations.filter(
          (m) => m.mutationId !== mut.mutationId
        );
      }
      summary.syncedMutations += 1;
    } catch (err) {
      const isConflict = err?.status === 409 || err?.code === "CONFLICT";
      if (isConflict) {
        const serverState = err?.details?.serverState || err?.serverState || {};
        if (conflictStrategy === "last-write-wins") {
          await applyMutationFn(mut.complaintId, {
            ...mut.changes,
            expected_version: serverState.version,
          });
          if (db) {
            await db.pendingMutations.where("mutationId").equals(mut.mutationId).delete();
          } else {
            memoryStore.pendingMutations = memoryStore.pendingMutations.filter(
              (m) => m.mutationId !== mut.mutationId
            );
          }
          summary.syncedMutations += 1;
          summary.autoResolvedLww += 1;
        } else {
          await recordSyncConflict({
            mutationId: mut.mutationId,
            complaintId: mut.complaintId,
            localChanges: mut.changes,
            serverState,
          });
          if (db) {
            await db.pendingMutations
              .where("mutationId")
              .equals(mut.mutationId)
              .modify({ status: "conflict" });
          } else {
            mut.status = "conflict";
          }
          summary.conflictsDetected += 1;
        }
      } else {
        const nextAttempts = (mut.attempts || 0) + 1;
        const delay = computeBackoffDelayMs(nextAttempts, baseBackoffMs);
        const patch = {
          status: "retry_scheduled",
          attempts: nextAttempts,
          nextRetryAt: nowMs + delay,
          lastError: err?.message || "Mutation sync error",
        };
        if (db) {
          await db.pendingMutations.where("mutationId").equals(mut.mutationId).modify(patch);
        } else {
          Object.assign(mut, patch);
        }
        summary.retriedLater += 1;
        summary.errors.push(patch.lastError);
      }
    }
  }

  return summary;
}

export async function getOfflineSyncStatus() {
  const [drafts, mutations, conflicts] = await Promise.all([
    listOfflineDraftsDb(),
    listPendingMutationsDb(),
    listSyncConflictsDb(),
  ]);
  const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
  return {
    engine: HAS_IDB ? "IndexedDB (Dexie)" : "Memory Fallback",
    online,
    pendingDrafts: drafts.length,
    pendingMutations: mutations.filter((m) => m.status !== "conflict").length,
    unresolvedConflicts: conflicts.length,
    state: !online
      ? "offline"
      : conflicts.length > 0
      ? "conflicts"
      : drafts.length + mutations.length > 0
      ? "pending_sync"
      : "synced",
  };
}
