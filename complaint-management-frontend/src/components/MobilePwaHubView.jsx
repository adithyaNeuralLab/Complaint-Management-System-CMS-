import { useCallback, useEffect, useState } from "react";
import { mobileApi } from "../services/apiClient.js";
import {
  addOfflineDraftDb,
  getOfflineSyncStatus,
  listOfflineDraftsDb,
  listSyncConflictsDb,
  recordSyncConflict,
  resolveSyncConflictDb,
  syncOfflineQueueWithBackoff,
} from "../services/offlineDb.js";
import {
  checkBiometricAvailability,
  compressImageOnDevice,
  createShakeDetector,
  getNativePlatform,
  parseFacilityQrPayload,
  parseIncomingDeepLink,
  secureStoreSet,
  verifyBiometricPrompt,
} from "../services/nativeBridge.js";

const DEMO_DEVICES = [
  {
    tokenId: "DEV-DEMO-AND",
    platform: "android",
    provider: "fcm",
    pushToken: "fcm_android_demo_token_2026_campus_cms",
    deviceModel: "Pixel 9 (Capacitor Android)",
    topics: ["all-campus", "emergency-sos", "dept:hostel-residential"],
    biometricEnabled: true,
    enabled: true,
  },
];

const DEFAULT_TOPICS = [
  { topic: "all-campus", label: "All Campus Announcements" },
  { topic: "emergency-sos", label: "Emergency SOS Broadcasts" },
  { topic: "dept:hostel-residential", label: "Hostel & Residential" },
  { topic: "dept:it-network-services", label: "IT & Network Services" },
  { topic: "dept:computer-science", label: "Computer Science" },
  { topic: "dept:administration", label: "Administration & Governance" },
];

export function MobilePwaHubView({
  currentUser,
  accessToken,
  demoMode,
  onOpenTicket,
  onOpenSos,
  onPrefillComplaint,
  onToast,
  t,
}) {
  const [subTab, setSubTab] = useState("push");

  // 1. Push & Topics
  const [devices, setDevices] = useState(DEMO_DEVICES);
  const [availableTopics, setAvailableTopics] = useState(DEFAULT_TOPICS);
  const [platform, setPlatform] = useState("android");
  const [pushTokenInput, setPushTokenInput] = useState("fcm_token_campus_device_2026_001");
  const [selectedTopics, setSelectedTopics] = useState([
    "all-campus",
    "emergency-sos",
    "dept:hostel-residential",
  ]);
  const [broadcastTopic, setBroadcastTopic] = useState("dept:hostel-residential");
  const [broadcastTitle, setBroadcastTitle] = useState("Hostel Block B Water Maintenance");
  const [broadcastBody, setBroadcastBody] = useState("Scheduled tank cleaning 2:00 PM - 3:30 PM.");

  // 2. Biometrics & Auto-Lock
  const [biometricInfo, setBiometricInfo] = useState({
    available: true,
    biometryType: "Face ID / Fingerprint",
    mode: "pwa_fallback",
  });
  const [biometricEnabled, setBiometricEnabled] = useState(true);
  const [autoLockMinutes, setAutoLockMinutes] = useState(5);
  const [vaultBackend, setVaultBackend] = useState("Keychain / Keystore (Web Vault fallback)");
  const [isLocked, setIsLocked] = useState(false);

  // 3. Camera compression, GPS geofence & Facility QR
  const [compressionStats, setCompressionStats] = useState(null);
  const [gpsLat, setGpsLat] = useState("12.9722");
  const [gpsLng, setGpsLng] = useState("77.5951");
  const [geofenceResult, setGeofenceResult] = useState(null);
  const [qrInput, setQrInput] = useState(
    "campus-cms://facility?location=Hostel%20Block%20B%20Room%20204&category=Hostel&zone=Hostel%20Zone&room=HB-204"
  );
  const [parsedQr, setParsedQr] = useState(null);

  // 4. Offline-First Dexie IndexedDB & Conflict Resolution
  const [syncStatus, setSyncStatus] = useState({
    engine: "IndexedDB (Dexie)",
    online: true,
    pendingDrafts: 0,
    pendingMutations: 0,
    unresolvedConflicts: 0,
    state: "synced",
  });
  const [offlineDrafts, setOfflineDrafts] = useState([]);
  const [syncConflicts, setSyncConflicts] = useState([]);
  const [conflictStrategy, setConflictStrategy] = useState("manual-merge");
  const [offlineDraftDesc, setOfflineDraftDesc] = useState("");
  const [mergePriority, setMergePriority] = useState("High");

  // 5. Deep Links, Share Target & Quick Actions
  const [deepLinkInput, setDeepLinkInput] = useState("campus-cms://ticket/C001");
  const [deepLinkParsed, setDeepLinkParsed] = useState(null);

  // 6. One-Tap SOS + Shake-to-SOS + Live Location Sharing
  const [shakeEnabled, setShakeEnabled] = useState(true);
  const [liveConsent, setLiveConsent] = useState(false);
  const [activeSosSession, setActiveSosSession] = useState(null);
  const [liveSessions, setLiveSessions] = useState([]);

  const isStaff = ["Department Coordinator", "Warden", "HOD", "Administrator", "Super Administrator"].includes(
    currentUser?.role
  );

  const refreshOfflineState = useCallback(async () => {
    const [status, drafts, conflicts] = await Promise.all([
      getOfflineSyncStatus(),
      listOfflineDraftsDb(),
      listSyncConflictsDb(),
    ]);
    setSyncStatus(status);
    setOfflineDrafts(drafts);
    setSyncConflicts(conflicts);
  }, []);

  const refreshRemoteState = useCallback(async () => {
    const bio = await checkBiometricAvailability();
    setBiometricInfo(bio);

    if (demoMode || !accessToken) {
      setDevices(DEMO_DEVICES);
      setAvailableTopics(DEFAULT_TOPICS);
      return;
    }
    await Promise.all([
      mobileApi
        .listDevices(accessToken)
        .then((d) => {
          setDevices(d.devices || []);
          if (d.availableTopics) setAvailableTopics(d.availableTopics);
        })
        .catch(() => undefined),
      mobileApi
        .listLiveSosSessions(accessToken)
        .then((d) => setLiveSessions(d.sessions || []))
        .catch(() => undefined),
    ]);
  }, [accessToken, demoMode]);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      if (!mounted) return;
      await Promise.all([refreshOfflineState(), refreshRemoteState()]);
    };
    void init();
    return () => {
      mounted = false;
    };
  }, [refreshOfflineState, refreshRemoteState]);

  useEffect(() => {
    if (!shakeEnabled) return undefined;
    const detector = createShakeDetector(
      () => {
        onToast?.("Shake-to-SOS gesture detected! Opening Emergency SOS.", "info");
        onOpenSos?.();
      },
      { thresholdG: 2.4, requiredShakes: 3 }
    );
    detector.start();
    return () => detector.stop();
  }, [shakeEnabled, onOpenSos, onToast]);

  const handleRegisterPush = async (e) => {
    e.preventDefault();
    if (!pushTokenInput.trim()) return;
    if (demoMode || !accessToken) {
      const next = {
        tokenId: `DEV-${Date.now().toString().slice(-4)}`,
        platform,
        provider: platform === "ios" ? "apns" : "fcm",
        pushToken: pushTokenInput.trim(),
        deviceModel: platform === "ios" ? "iPhone 16 (APNs)" : "Android (FCM)",
        topics: selectedTopics,
        biometricEnabled,
        enabled: true,
      };
      setDevices((prev) => [next, ...prev.filter((d) => d.pushToken !== next.pushToken)]);
      onToast?.(`Registered ${platform.toUpperCase()} push token with ${selectedTopics.length} topics (Demo).`);
      return;
    }
    try {
      await mobileApi.registerPushToken(accessToken, {
        platform,
        pushToken: pushTokenInput.trim(),
        topics: selectedTopics,
        biometricEnabled,
      });
      onToast?.(`Registered ${platform.toUpperCase()} push device token.`);
      await refreshRemoteState();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleBroadcastTopic = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.(`Broadcasted "${broadcastTitle}" to ${broadcastTopic} (Demo).`);
      return;
    }
    try {
      const res = await mobileApi.broadcastTopicPush(accessToken, {
        topic: broadcastTopic,
        title: broadcastTitle,
        body: broadcastBody,
      });
      onToast?.(`Sent topic push to ${res.recipientDeviceCount} device(s) on ${res.topic}.`);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleSaveSecureVault = async () => {
    const res = await secureStoreSet("biometric_session", {
      email: currentUser?.email || "student@campus.edu",
      biometricEnabled,
      autoLockMinutes,
      savedAt: new Date().toISOString(),
    });
    setVaultBackend(res.backend);
    onToast?.(`Saved token & biometric preferences in ${res.backend}.`);
  };

  const handleUnlockBiometric = async () => {
    const res = await verifyBiometricPrompt("Unlock Campus CMS Mobile Workspace");
    if (res.verified) {
      setIsLocked(false);
      onToast?.(`Unlocked via ${res.method}.`);
    }
  };

  const handleImageCompress = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await compressImageOnDevice(file, { maxWidth: 1280, quality: 0.72 });
    setCompressionStats(res);
    onToast?.(`Compressed image on-device (${res.savingsPercent}% smaller).`);
  };

  const handleValidateGeofence = async () => {
    const lat = Number(gpsLat);
    const lng = Number(gpsLng);
    if (demoMode) {
      const inside = Math.abs(lat - 12.9716) < 0.015 && Math.abs(lng - 77.5946) < 0.015;
      setGeofenceResult({
        insideCampus: inside,
        distanceMeters: inside ? 110 : 8400,
        radiusMeters: 1500,
        nearestZone: inside ? "Academic Block" : "Outside Campus Perimeter",
      });
      return;
    }
    try {
      const res = await mobileApi.validateGeofence({ lat, lng });
      setGeofenceResult(res);
      onToast?.(res.insideCampus ? `Verified inside campus (${res.nearestZone}).` : "Coordinates outside campus geofence.");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleParseQr = () => {
    const parsed = parseFacilityQrPayload(qrInput);
    setParsedQr(parsed);
    if (parsed) {
      onToast?.(`Decoded QR: ${parsed.location} (${parsed.category}).`);
    }
  };

  const handleQueueOfflineDraft = async (e) => {
    e.preventDefault();
    if (!offlineDraftDesc.trim()) return;
    await addOfflineDraftDb({
      description: offlineDraftDesc.trim(),
      category: "Hostel",
      priority: "Medium",
      location: "Queued Offline via Dexie",
    });
    setOfflineDraftDesc("");
    await refreshOfflineState();
    onToast?.("Saved draft to Dexie IndexedDB offline queue & registered Background Sync.");
  };

  const handleRunOfflineSync = async () => {
    const res = await syncOfflineQueueWithBackoff({
      conflictStrategy,
      baseBackoffMs: 500,
      submitDraftFn: async () => ({ ok: true }),
      applyMutationFn: async () => ({ ok: true }),
    });
    await refreshOfflineState();
    onToast?.(
      `Sync complete: ${res.syncedDrafts} draft(s), ${res.syncedMutations} mutation(s), ${res.conflictsDetected} conflict(s).`
    );
  };

  const handleSimulateConflict = async () => {
    await recordSyncConflict({
      mutationId: `MUT-DEMO-${Date.now().toString().slice(-3)}`,
      complaintId: "C001",
      localChanges: { priority: "High", status: "In Progress", note: "Updated offline on mobile" },
      serverState: { priority: "Medium", status: "Pending", version: 3 },
    });
    await refreshOfflineState();
    onToast?.("Simulated offline version conflict on C001 for Manual Merge UI.");
  };

  const handleResolveConflict = async (conflictId, strategy) => {
    await resolveSyncConflictDb(conflictId, {
      strategy,
      mergedFields: { priority: mergePriority },
    });
    await refreshOfflineState();
    onToast?.(`Resolved offline sync conflict (${strategy}).`);
  };

  const handleTestDeepLink = () => {
    const parsed = parseIncomingDeepLink(deepLinkInput);
    setDeepLinkParsed(parsed);
    if (!parsed) return;
    if (parsed.type === "open_ticket") {
      onOpenTicket?.(parsed.ticketId);
      onToast?.(`Deep link opened ticket ${parsed.ticketId}.`);
    } else if (parsed.type === "quick_action_sos") {
      onOpenSos?.();
    } else if (parsed.type === "share_target" || parsed.type === "facility_qr") {
      onPrefillComplaint?.(parsed);
      onToast?.(`Pre-filled complaint from ${parsed.type}.`);
    }
  };

  const handleStartLiveSos = async () => {
    if (!liveConsent) {
      onToast?.("Please check the explicit consent box before sharing live GPS with Campus Security.", "error");
      return;
    }
    const lat = Number(gpsLat) || 12.9716;
    const lng = Number(gpsLng) || 77.5946;
    if (demoMode || !accessToken) {
      const demoSess = {
        sessionId: "SOSLOC-DEMO1",
        complaintId: "C901",
        active: true,
        triggerMethod: "widget",
        latestCoords: { lat, lng, insideCampus: true, nearestZone: "Hostel Zone" },
        breadcrumbs: [{ lat, lng, timestamp: new Date().toISOString() }],
      };
      setActiveSosSession(demoSess);
      setLiveSessions((prev) => [demoSess, ...prev]);
      onToast?.("Live SOS location sharing started with Campus Security (Demo).");
      return;
    }
    try {
      const res = await mobileApi.startSosLiveLocation(accessToken, {
        consentGranted: true,
        triggerMethod: "widget",
        sosType: "Security Emergency",
        lat,
        lng,
      });
      setActiveSosSession(res.session);
      onToast?.(`Live SOS started (${res.session.sessionId} / ${res.session.complaintId}).`);
      await refreshRemoteState();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleStopLiveSos = async () => {
    if (!activeSosSession) return;
    if (demoMode || !accessToken) {
      setActiveSosSession(null);
      onToast?.("Stopped live SOS location sharing (Demo).");
      return;
    }
    try {
      await mobileApi.stopSosLiveLocation(accessToken, activeSosSession.sessionId);
      setActiveSosSession(null);
      onToast?.("Stopped live SOS location sharing.");
      await refreshRemoteState();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const toggleTopic = (topic) => {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((item) => item !== topic) : [...prev, topic]
    );
  };

  const label = (key, fallback) => (t ? t(`mobile.${key}`, fallback) : fallback);

  return (
    <section className="hub-container" aria-label="Mobile App & Offline-First PWA Hub">
      {isLocked && (
        <div className="status-banner status-banner-error" role="alertdialog" aria-label="Auto-lock screen">
          <div className="status-banner-content">
            <strong>App Auto-Locked</strong> — Biometric verification (Face ID / Fingerprint) required to resume.
          </div>
          <button type="button" className="btn btn-sm btn-primary" onClick={handleUnlockBiometric}>
            Unlock with Biometrics
          </button>
        </div>
      )}

      <div className="status-banner status-banner-demo" role="status" data-testid="offline-sync-indicator">
        <div className="status-banner-content">
          <strong>Runtime:</strong> {getNativePlatform().toUpperCase()} ·{" "}
          <strong>Offline DB:</strong> {syncStatus.engine} ·{" "}
          <strong>Sync State:</strong> <code>{syncStatus.state}</code> ({syncStatus.pendingDrafts} drafts,{" "}
          {syncStatus.unresolvedConflicts} conflicts)
        </div>
        <button type="button" className="btn btn-sm btn-secondary" onClick={handleRunOfflineSync}>
          Sync Now
        </button>
      </div>

      <div className="view-tabs view-tabs-wrap" role="tablist" aria-label="Mobile & PWA modules">
        {[
          ["push", label("pushTab", "Native Push & Topics")],
          ["biometrics", label("biometricsTab", "Biometrics & Auto-Lock")],
          ["capture", label("captureTab", "Camera, GPS & QR")],
          ["offline", label("offlineTab", "Offline Sync (Dexie)")],
          ["links", label("linksTab", "Deep Links & Shortcuts")],
          ["sos", label("sosTab", "SOS, Shake & Live GPS")],
        ].map(([key, title]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            className="view-tab-btn"
            onClick={() => setSubTab(key)}
          >
            {title}
          </button>
        ))}
      </div>

      {/* 1. NATIVE PUSH NOTIFICATIONS (FCM / APNS) & DEPARTMENT TOPICS */}
      {subTab === "push" && (
        <div className="hub-grid">
          <form className="panel-card" onSubmit={handleRegisterPush}>
            <h3>Native Push Registration (FCM Android · APNs iOS)</h3>
            <label className="form-field">
              <span>Platform</span>
              <select value={platform} onChange={(e) => setPlatform(e.target.value)}>
                <option value="android">Android (FCM)</option>
                <option value="ios">iOS (APNs)</option>
                <option value="web">PWA (Web Push)</option>
              </select>
            </label>
            <label className="form-field">
              <span>Device Push Token</span>
              <input
                type="text"
                value={pushTokenInput}
                onChange={(e) => setPushTokenInput(e.target.value)}
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.6rem" }}>
              {availableTopics.map((tp) => (
                <label key={tp.topic} style={{ display: "inline-flex", gap: "0.25rem", alignItems: "center" }}>
                  <input
                    type="checkbox"
                    checked={selectedTopics.includes(tp.topic)}
                    onChange={() => toggleTopic(tp.topic)}
                  />
                  <span>{tp.label}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="btn btn-sm btn-primary">
              Register Device &amp; Topics
            </button>
            <h4 style={{ marginTop: "0.75rem" }}>Registered Devices ({devices.length})</h4>
            <ul>
              {devices.map((d) => (
                <li key={d.tokenId || d.pushToken}>
                  <strong>{d.platform.toUpperCase()}</strong> ({d.provider.toUpperCase()}) ·{" "}
                  {(d.topics || []).join(", ")}
                </li>
              ))}
            </ul>
          </form>

          {isStaff && (
            <form className="panel-card" onSubmit={handleBroadcastTopic}>
              <h3>Department Topic Broadcast</h3>
              <label className="form-field">
                <span>Target Topic</span>
                <select value={broadcastTopic} onChange={(e) => setBroadcastTopic(e.target.value)}>
                  {availableTopics.map((tp) => (
                    <option key={tp.topic} value={tp.topic}>
                      {tp.label} ({tp.topic})
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Title</span>
                <input
                  type="text"
                  value={broadcastTitle}
                  onChange={(e) => setBroadcastTitle(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Message</span>
                <textarea rows={2} value={broadcastBody} onChange={(e) => setBroadcastBody(e.target.value)} />
              </label>
              <button type="submit" className="btn btn-sm btn-primary">
                Send Topic Push
              </button>
            </form>
          )}
        </div>
      )}

      {/* 2. BIOMETRICS, SECURE KEYCHAIN/KEYSTORE STORAGE & AUTO-LOCK */}
      {subTab === "biometrics" && (
        <div className="panel-card">
          <h3>Biometric Login (Face ID / Fingerprint), Keychain Storage &amp; Auto-Lock</h3>
          <p className="cell-sub">
            Availability: <strong>{biometricInfo.available ? "Supported" : "Unavailable"}</strong> (
            {biometricInfo.biometryType}) · Storage Vault: <code>{vaultBackend}</code>
          </p>
          <label style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.75rem" }}>
            <input
              type="checkbox"
              checked={biometricEnabled}
              onChange={(e) => setBiometricEnabled(e.target.checked)}
            />
            <span>Require Face ID / Fingerprint on app resume</span>
          </label>
          <label className="form-field">
            <span>Auto-Lock Inactivity Timeout (minutes)</span>
            <select value={autoLockMinutes} onChange={(e) => setAutoLockMinutes(Number(e.target.value))}>
              <option value={1}>1 minute</option>
              <option value={5}>5 minutes</option>
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
            </select>
          </label>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleSaveSecureVault}>
              Save to Keychain / Secure Vault
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => setIsLocked(true)}>
              Test Auto-Lock Now
            </button>
          </div>
        </div>
      )}

      {/* 3. CAMERA COMPRESSION, GPS GEOFENCE & FACILITY QR SCANNER */}
      {subTab === "capture" && (
        <div className="hub-grid">
          <div className="panel-card">
            <h3>Native Camera / Gallery Capture with On-Device Compression</h3>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="Capture photo for on-device compression"
              onChange={handleImageCompress}
            />
            {compressionStats && (
              <p className="cell-sub" data-testid="compression-stats">
                Original: {compressionStats.originalBytes} B → Compressed: {compressionStats.compressedBytes} B (
                <strong>{compressionStats.savingsPercent}% saved</strong>)
              </p>
            )}

            <h4 style={{ marginTop: "1rem" }}>GPS Auto-Location &amp; Campus Geofence Validation</h4>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
              <input
                type="text"
                aria-label="GPS Latitude"
                value={gpsLat}
                onChange={(e) => setGpsLat(e.target.value)}
                style={{ width: "120px" }}
              />
              <input
                type="text"
                aria-label="GPS Longitude"
                value={gpsLng}
                onChange={(e) => setGpsLng(e.target.value)}
                style={{ width: "120px" }}
              />
              <button type="button" className="btn btn-sm btn-primary" onClick={handleValidateGeofence}>
                Validate Campus Geofence
              </button>
            </div>
            {geofenceResult && (
              <p data-testid="geofence-result">
                <strong>{geofenceResult.insideCampus ? "Inside Campus" : "Outside Campus"}</strong> ·{" "}
                {geofenceResult.nearestZone} ({geofenceResult.distanceMeters}m from center)
              </p>
            )}
          </div>

          <div className="panel-card">
            <h3>Facility QR Code Scanner</h3>
            <label className="form-field">
              <span>Scanned Facility QR Payload</span>
              <input type="text" value={qrInput} onChange={(e) => setQrInput(e.target.value)} />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleParseQr}>
                Decode Facility QR
              </button>
              {parsedQr && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => onPrefillComplaint?.(parsedQr)}
                >
                  Report at {parsedQr.location}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. OFFLINE-FIRST DEXIE INDEXEDDB, EXPONENTIAL BACKOFF & MANUAL MERGE */}
      {subTab === "offline" && (
        <div className="hub-grid">
          <form className="panel-card" onSubmit={handleQueueOfflineDraft}>
            <h3>Offline-First Queue (Dexie IndexedDB + Background Sync)</h3>
            <label className="form-field">
              <span>Conflict Resolution Strategy</span>
              <select value={conflictStrategy} onChange={(e) => setConflictStrategy(e.target.value)}>
                <option value="manual-merge">Manual Merge UI (Recommended)</option>
                <option value="last-write-wins">Last-Write-Wins (Automatic)</option>
              </select>
            </label>
            <label className="form-field">
              <span>Queue Offline Complaint Draft</span>
              <input
                type="text"
                value={offlineDraftDesc}
                onChange={(e) => setOfflineDraftDesc(e.target.value)}
                placeholder="Hostel corridor tube light dead (queued offline)"
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button type="submit" className="btn btn-sm btn-primary">
                Save Draft to IndexedDB
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleRunOfflineSync}>
                Flush Queue (Exponential Backoff)
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleSimulateConflict}>
                Simulate Merge Conflict
              </button>
            </div>
            <p className="cell-sub" style={{ marginTop: "0.5rem" }}>
              Queued Offline Drafts: <strong>{offlineDrafts.length}</strong>
            </p>
          </form>

          <div className="panel-card">
            <h3>Manual Merge Conflict Resolution ({syncConflicts.length})</h3>
            {syncConflicts.length === 0 ? (
              <p className="cell-sub">No unresolved offline sync conflicts.</p>
            ) : (
              syncConflicts.map((c) => (
                <div key={c.conflictId} className="status-banner" style={{ marginBottom: "0.5rem" }}>
                  <div>
                    <strong>Ticket {c.complaintId}</strong> — Local: <code>{JSON.stringify(c.localChanges)}</code> vs
                    Server: <code>{JSON.stringify(c.serverState)}</code>
                  </div>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      aria-label="Merged priority"
                      value={mergePriority}
                      onChange={(e) => setMergePriority(e.target.value)}
                    >
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => handleResolveConflict(c.conflictId, "manual_merge")}
                    >
                      Apply Manual Merge
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => handleResolveConflict(c.conflictId, "keep_server")}
                    >
                      Keep Server
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 5. DEEP LINKS, UNIVERSAL LINKS, SHARE SHEET & QUICK ACTIONS */}
      {subTab === "links" && (
        <div className="panel-card">
          <h3>Deep Links, Universal Links, Share-Sheet &amp; Home-Screen Quick Actions</h3>
          <p className="cell-sub">
            Supports Android App Links (<code>/.well-known/assetlinks.json</code>), iOS Universal Links (
            <code>/.well-known/apple-app-site-association</code>), Share-Sheet (<code>/?action=share</code>), and
            PWA Home-Screen Shortcuts (<code>/?action=sos</code>, <code>/?action=new-complaint</code>).
          </p>
          <label className="form-field">
            <span>Test Deep Link / Universal Link / Share Target URL</span>
            <input
              type="text"
              value={deepLinkInput}
              onChange={(e) => setDeepLinkInput(e.target.value)}
            />
          </label>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleTestDeepLink}>
              Open Deep Link
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => onOpenSos?.()}>
              Quick Action: Emergency SOS
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => onPrefillComplaint?.({ description: "Shared from mobile share sheet" })}
            >
              Quick Action: Report to CMS
            </button>
          </div>
          {deepLinkParsed && (
            <p className="cell-sub" style={{ marginTop: "0.5rem" }}>
              Parsed Route: <code>{JSON.stringify(deepLinkParsed)}</code>
            </p>
          )}
        </div>
      )}

      {/* 6. ONE-TAP SOS WIDGET + SHAKE-TO-SOS + LIVE LOCATION SHARING */}
      {subTab === "sos" && (
        <div className="hub-grid">
          <div className="panel-card">
            <h3>One-Tap SOS Widget, Shake-to-SOS &amp; Live Location Sharing</h3>
            <label style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.5rem" }}>
              <input
                type="checkbox"
                checked={shakeEnabled}
                onChange={(e) => setShakeEnabled(e.target.checked)}
              />
              <span>Enable Shake-to-SOS gesture (3 firm shakes with 8s false-trigger cooldown)</span>
            </label>
            <div className="status-banner" style={{ marginBottom: "0.75rem" }}>
              <label style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={liveConsent}
                  onChange={(e) => setLiveConsent(e.target.checked)}
                />
                <span>
                  <strong>Explicit Consent:</strong> I consent to sharing my real-time GPS location with Campus
                  Security Control Room until I tap Stop Sharing.
                </span>
              </label>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button type="button" className="btn btn-sm btn-danger" onClick={handleStartLiveSos}>
                One-Tap SOS + Share Live GPS
              </button>
              {activeSosSession && (
                <button type="button" className="btn btn-sm btn-secondary" onClick={handleStopLiveSos}>
                  Stop Sharing Live Location
                </button>
              )}
            </div>
            {activeSosSession && (
              <p className="cell-sub" data-testid="active-sos-session" style={{ marginTop: "0.5rem" }}>
                Live Beacon Active: <code>{activeSosSession.sessionId}</code> (Ticket{" "}
                <code>{activeSosSession.complaintId}</code>) · Zone: {activeSosSession.latestCoords?.nearestZone}
              </p>
            )}
          </div>

          <div className="panel-card">
            <h3>Active Campus Security Live SOS Beacons ({liveSessions.length})</h3>
            {liveSessions.length === 0 ? (
              <p className="cell-sub">No active live GPS beacons.</p>
            ) : (
              <ul>
                {liveSessions.map((s) => (
                  <li key={s.sessionId}>
                    <strong>{s.sessionId}</strong> ({s.complaintId}) — {s.latestCoords?.nearestZone} (
                    {s.latestCoords?.lat}, {s.latestCoords?.lng})
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
