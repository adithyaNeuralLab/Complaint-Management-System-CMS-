import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePwaHubView } from "../../src/components/MobilePwaHubView.jsx";
import { createTranslator } from "../../src/i18n/translations.js";
import {
  addOfflineDraftDb,
  cacheComplaintsOffline,
  computeBackoffDelayMs,
  enqueueOfflineMutation,
  getCachedComplaintsOffline,
  listSyncConflictsDb,
  resetMemoryOfflineStore,
  resolveSyncConflictDb,
  syncOfflineQueueWithBackoff,
} from "../../src/services/offlineDb.js";
import {
  compressImageOnDevice,
  createShakeDetector,
  parseFacilityQrPayload,
  parseIncomingDeepLink,
  secureStoreGet,
  secureStoreRemove,
  secureStoreSet,
} from "../../src/services/nativeBridge.js";

describe("MobilePwaHubView, Dexie Offline Sync & Native Bridge (v4.14.0)", () => {
  beforeEach(() => {
    resetMemoryOfflineStore();
  });

  it("renders all 6 Mobile & PWA tabs and exercises Push, Biometrics, Geofence/QR, Dexie Conflict Merge, Deep Links & Live SOS", async () => {
    const onToast = vi.fn();
    const onOpenTicket = vi.fn();
    const onOpenSos = vi.fn();
    const onPrefillComplaint = vi.fn();

    render(
      <MobilePwaHubView
        currentUser={{ name: "Adithya M", email: "admin@campus.edu", role: "Administrator" }}
        accessToken=""
        demoMode={true}
        onOpenTicket={onOpenTicket}
        onOpenSos={onOpenSos}
        onPrefillComplaint={onPrefillComplaint}
        onToast={onToast}
        t={createTranslator("en")}
      />
    );

    // 1. Push & Topics tab
    expect(screen.getByTestId("offline-sync-indicator")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Register Device & Topics/i }));
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/Registered ANDROID push token/i));

    // 2. Biometrics & Auto-Lock tab
    fireEvent.click(screen.getByRole("tab", { name: /Biometrics & Auto-Lock/i }));
    fireEvent.click(screen.getByRole("button", { name: /Test Auto-Lock Now/i }));
    expect(screen.getByRole("alertdialog", { name: /Auto-lock screen/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Unlock with Biometrics/i }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    // 3. Camera, GPS & QR tab
    fireEvent.click(screen.getByRole("tab", { name: /Camera, GPS & QR/i }));
    fireEvent.click(screen.getByRole("button", { name: /Validate Campus Geofence/i }));
    expect(screen.getByTestId("geofence-result")).toHaveTextContent("Inside Campus");
    fireEvent.click(screen.getByRole("button", { name: /Decode Facility QR/i }));
    fireEvent.click(screen.getByRole("button", { name: /Report at Hostel Block B Room 204/i }));
    expect(onPrefillComplaint).toHaveBeenCalled();

    // 4. Offline Sync (Dexie) tab + Manual Merge Conflict UI
    fireEvent.click(screen.getByRole("tab", { name: /Offline Sync \(Dexie\)/i }));
    fireEvent.click(screen.getByRole("button", { name: /Simulate Merge Conflict/i }));
    await waitFor(() => {
      expect(screen.getByText(/Ticket C001/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Apply Manual Merge/i }));
    await waitFor(() => {
      expect(screen.getByText(/No unresolved offline sync conflicts/i)).toBeInTheDocument();
    });

    // 5. Deep Links & Shortcuts tab
    fireEvent.click(screen.getByRole("tab", { name: /Deep Links & Shortcuts/i }));
    fireEvent.click(screen.getByRole("button", { name: /Open Deep Link/i }));
    expect(onOpenTicket).toHaveBeenCalledWith("C001");

    // 6. SOS, Shake & Live GPS tab (requires explicit consent)
    fireEvent.click(screen.getByRole("tab", { name: /SOS, Shake & Live GPS/i }));
    fireEvent.click(screen.getByRole("button", { name: /One-Tap SOS \+ Share Live GPS/i }));
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/explicit consent/i), "error");

    fireEvent.click(screen.getByRole("checkbox", { name: /Explicit Consent/i }));
    fireEvent.click(screen.getByRole("button", { name: /One-Tap SOS \+ Share Live GPS/i }));
    expect(screen.getByTestId("active-sos-session")).toHaveTextContent("SOSLOC-DEMO1");
    fireEvent.click(screen.getByRole("button", { name: /Stop Sharing Live Location/i }));
    expect(screen.queryByTestId("active-sos-session")).not.toBeInTheDocument();
  });

  it("handles Dexie offline backoff retries, last-write-wins, manual-merge conflicts, shake detection & deep link parsing", async () => {
    expect(computeBackoffDelayMs(1, 1000)).toBe(1000);
    expect(computeBackoffDelayMs(3, 1000)).toBe(4000);

    await cacheComplaintsOffline([{ complaint_id: "C001", status: "Pending" }]);
    const cached = await getCachedComplaintsOffline();
    expect(cached).toHaveLength(1);

    await addOfflineDraftDb({ description: "Offline network outage" });
    const failedSync = await syncOfflineQueueWithBackoff({
      baseBackoffMs: 1000,
      nowMs: 10_000,
      submitDraftFn: async () => {
        throw new Error("Offline");
      },
      applyMutationFn: async () => ({}),
    });
    expect(failedSync.retriedLater).toBe(1);

    const okSync = await syncOfflineQueueWithBackoff({
      baseBackoffMs: 1000,
      nowMs: 20_000,
      submitDraftFn: async () => ({ ok: true }),
      applyMutationFn: async () => ({ ok: true }),
    });
    expect(okSync.syncedDrafts).toBe(1);

    // Manual-merge conflict detection & resolution
    await enqueueOfflineMutation({
      complaintId: "C002",
      baseVersion: 1,
      changes: { priority: "High" },
    });
    const conflictRun = await syncOfflineQueueWithBackoff({
      conflictStrategy: "manual-merge",
      submitDraftFn: async () => ({}),
      applyMutationFn: async () => {
        const err = new Error("Version conflict");
        err.status = 409;
        err.serverState = { version: 2, priority: "Medium" };
        throw err;
      },
    });
    expect(conflictRun.conflictsDetected).toBe(1);
    const conflicts = await listSyncConflictsDb();
    expect(conflicts).toHaveLength(1);
    const applyMerged = vi.fn();
    await resolveSyncConflictDb(
      conflicts[0].conflictId,
      { strategy: "manual_merge", mergedFields: { priority: "High" } },
      applyMerged
    );
    expect(applyMerged).toHaveBeenCalledWith(
      "C002",
      expect.objectContaining({ priority: "High", expected_version: 2 })
    );

    // Last-write-wins auto resolution
    await enqueueOfflineMutation({
      complaintId: "C003",
      baseVersion: 1,
      changes: { status: "In Progress" },
    });
    let calls = 0;
    const lwwRun = await syncOfflineQueueWithBackoff({
      conflictStrategy: "last-write-wins",
      submitDraftFn: async () => ({}),
      applyMutationFn: async () => {
        calls += 1;
        if (calls === 1) {
          const err = new Error("Conflict");
          err.status = 409;
          err.serverState = { version: 4 };
          throw err;
        }
        return { ok: true };
      },
    });
    expect(lwwRun.autoResolvedLww).toBe(1);

    // Native bridge helpers: deep links, QR, secure store, image compression & shake detector
    expect(parseIncomingDeepLink("campus-cms://ticket/C009")).toEqual({
      type: "open_ticket",
      ticketId: "C009",
    });
    expect(parseIncomingDeepLink("https://cms.campus.edu/?action=share&title=Leak&text=BlockB")).toEqual({
      type: "share_target",
      description: "Leak — BlockB",
    });
    expect(parseFacilityQrPayload("location=Lab2&category=Classroom&zone=Academic")).toMatchObject({
      location: "Lab2",
      category: "Classroom",
    });

    await secureStoreSet("jwt_demo", { token: "abc" });
    expect(await secureStoreGet("jwt_demo")).toEqual({ token: "abc" });
    await secureStoreRemove("jwt_demo");
    expect(await secureStoreGet("jwt_demo")).toBeNull();

    const compressed = await compressImageOnDevice({ name: "photo.png", size: 10000, type: "image/png" });
    expect(compressed.savingsPercent).toBeGreaterThan(0);

    const onShake = vi.fn();
    const detector = createShakeDetector(onShake, { thresholdG: 2.0, requiredShakes: 3, cooldownMs: 5000 });
    detector.handleMotion({ accelerationIncludingGravity: { x: 25, y: 0, z: 0 } });
    detector.handleMotion({ accelerationIncludingGravity: { x: 0, y: 26, z: 0 } });
    detector.handleMotion({ accelerationIncludingGravity: { x: 0, y: 0, z: 27 } });
    expect(onShake).toHaveBeenCalledTimes(1);
  });
});
