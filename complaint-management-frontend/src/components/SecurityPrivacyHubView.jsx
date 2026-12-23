import { useCallback, useEffect, useState } from "react";
import { privacyApi, securityApi } from "../services/apiClient.js";
import { IconDownload, IconLock } from "./Icons.jsx";

const DEMO_PERMISSIONS = [
  { key: "complaint.reassign", group: "Complaints", label: "Reassign Officer" },
  { key: "complaint.view_confidential", group: "Complaints", label: "View Confidential Cases" },
  { key: "report.export", group: "Analytics", label: "Export Reports" },
  { key: "budget.sign", group: "Governance", label: "E-Sign Budgets" },
  { key: "audit.verify", group: "Security & Audit", label: "Verify Hash-Chain Audit" },
  { key: "privacy.approve_erasure", group: "Privacy", label: "Approve Erasure Requests" },
  { key: "security.manage_rbac", group: "Security & Audit", label: "Manage Permission Matrix" },
  { key: "security.rotate_keys", group: "Security & Audit", label: "Rotate Encryption Keys" },
];

const DEMO_ROLES = [
  { name: "Student", isSystem: true, description: "Campus student", permissions: [] },
  { name: "Department Coordinator", isSystem: true, description: "Department responder", permissions: ["complaint.reassign", "report.export"] },
  { name: "HOD", isSystem: true, description: "Head of Department", permissions: ["complaint.reassign", "complaint.view_confidential", "report.export", "budget.sign"] },
  { name: "Administrator", isSystem: true, description: "Campus Administrator", permissions: ["complaint.reassign", "complaint.view_confidential", "report.export", "budget.sign", "audit.verify", "privacy.approve_erasure", "security.rotate_keys"] },
  { name: "Super Administrator", isSystem: true, description: "Multi-campus Super Admin", permissions: DEMO_PERMISSIONS.map((p) => p.key) },
];

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SecurityPrivacyHubView({
  currentUser,
  accessToken,
  demoMode,
  onToast,
  t = (_k, fb) => fb,
}) {
  const [subTab, setSubTab] = useState("passkeys");

  // 1. Passkeys & Password Breach Check
  const [passkeys, setPasskeys] = useState([]);
  const [passkeyName, setPasskeyName] = useState("MacBook Touch ID");
  const [passkeyType, setPasskeyType] = useState("platform");
  const [breachPassword, setBreachPassword] = useState("");
  const [breachResult, setBreachResult] = useState(null);

  // 2. DPDP / GDPR Privacy
  const [consents, setConsents] = useState([]);
  const [erasureReason, setErasureReason] = useState("");
  const [erasureRequests, setErasureRequests] = useState([]);
  const [retention, setRetention] = useState({
    retentionDaysResolved: 365,
    retentionDaysAuditLogs: 730,
    retentionDaysNotifications: 180,
    autoPurgeEnabled: false,
    dpoEmail: "dpo@campus.edu",
  });
  const [purgeSummary, setPurgeSummary] = useState(null);

  // 3. Fine-Grained RBAC Matrix
  const [rbacRoles, setRbacRoles] = useState([]);
  const [permCatalog, setPermCatalog] = useState([]);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");

  // 4. Hash-Chain Audit & AES-256-GCM Key Rotation
  const [auditVerification, setAuditVerification] = useState(null);
  const [encryptionStatus, setEncryptionStatus] = useState(null);
  const [newKeyId, setNewKeyId] = useState("k2");

  // 5. Security Controls & CSP Review
  const [headersReview, setHeadersReview] = useState(null);
  const [secSettingsForm, setSecSettingsForm] = useState({
    captchaOnPublicForms: false,
    blockBreachedPasswords: false,
    cspReportOnly: true,
    impossibleTravelKmh: 900,
    ipAllowList: "",
    ipDenyList: "",
  });

  const isAdmin =
    demoMode || ["Administrator", "Super Administrator"].includes(currentUser?.role);
  const isSuperAdmin = demoMode || currentUser?.role === "Super Administrator";
  const canViewRbac =
    demoMode || ["HOD", "Administrator", "Super Administrator"].includes(currentUser?.role);

  const loadPasskeys = useCallback(async () => {
    if (demoMode || !accessToken) {
      setPasskeys((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                credentialId: "cred-demo-platform-01",
                deviceName: "Laptop Platform Passkey",
                authenticatorType: "platform",
                algorithm: "ES256",
                counter: 3,
                createdAt: "2026-12-01T10:00:00.000Z",
              },
            ]
      );
      return;
    }
    try {
      const data = await securityApi.listPasskeys(accessToken);
      setPasskeys(data.credentials || []);
    } catch {
      // ignore unauthenticated view
    }
  }, [accessToken, demoMode]);

  const loadPrivacy = useCallback(async () => {
    if (demoMode || !accessToken) {
      setConsents([
        { purpose: "grievance_processing", label: "Grievance Processing & Resolution", granted: true, lawfulBasis: "legitimate_interest" },
        { purpose: "notifications", label: "Multi-Channel Status Alerts", granted: true, lawfulBasis: "consent" },
        { purpose: "ai_assistance", label: "AI Classification & Chatbot Assistance", granted: true, lawfulBasis: "consent" },
        { purpose: "analytics_anonymized", label: "Anonymized Campus Analytics", granted: true, lawfulBasis: "public_interest" },
      ]);
      return;
    }
    try {
      const [cData, eData] = await Promise.all([
        privacyApi.getConsents(accessToken),
        privacyApi.listErasureRequests(accessToken),
      ]);
      setConsents(cData.currentState || []);
      setErasureRequests(eData.requests || []);
      if (canViewRbac) {
        const rData = await privacyApi.getRetention(accessToken).catch(() => null);
        if (rData?.privacySettings) setRetention(rData.privacySettings);
      }
    } catch {
      // ignore
    }
  }, [accessToken, canViewRbac, demoMode]);

  const loadRbac = useCallback(async () => {
    if (demoMode || !accessToken) {
      setRbacRoles(DEMO_ROLES);
      setPermCatalog(DEMO_PERMISSIONS);
      return;
    }
    try {
      const data = await securityApi.getRbacRoles(accessToken);
      setRbacRoles(data.roles || []);
      setPermCatalog(data.catalog || []);
    } catch {
      // ignore
    }
  }, [accessToken, demoMode]);

  const loadAuditAndEncryption = useCallback(async () => {
    if (demoMode || !accessToken) {
      setEncryptionStatus({
        algorithm: "AES-256-GCM",
        activeKeyId: "k1",
        availableKeyIds: ["k1"],
        encryptedComplaintsCount: 2,
      });
      return;
    }
    try {
      const enc = await securityApi.getEncryptionStatus(accessToken);
      setEncryptionStatus(enc);
    } catch {
      // ignore
    }
  }, [accessToken, demoMode]);

  const loadHeadersReview = useCallback(async () => {
    if (demoMode || !accessToken) {
      setHeadersReview({
        cspMode: "report-only",
        cspHeaderName: "Content-Security-Policy-Report-Only",
        headers: [
          { name: "Content-Security-Policy-Report-Only", value: "default-src 'self'; object-src 'none'", status: "report-only" },
          { name: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains", status: "enforced" },
          { name: "X-Frame-Options", value: "DENY", status: "enforced" },
        ],
        recentCspViolations: [],
      });
      return;
    }
    try {
      const review = await securityApi.getHeadersReview(accessToken);
      setHeadersReview(review);
      setSecSettingsForm({
        captchaOnPublicForms: Boolean(review.captchaOnPublicForms),
        blockBreachedPasswords: Boolean(review.blockBreachedPasswords),
        cspReportOnly: review.cspMode === "report-only",
        impossibleTravelKmh: review.impossibleTravelKmh ?? 900,
        ipAllowList: (review.ipRules?.allowList || []).join(", "),
        ipDenyList: (review.ipRules?.denyList || []).join(", "),
      });
    } catch {
      // ignore
    }
  }, [accessToken, demoMode]);

  useEffect(() => {
    if (subTab === "passkeys") loadPasskeys();
    if (subTab === "privacy") loadPrivacy();
    if (subTab === "rbac" && canViewRbac) loadRbac();
    if (subTab === "audit" && isAdmin) loadAuditAndEncryption();
    if (subTab === "controls" && canViewRbac) loadHeadersReview();
  }, [
    subTab,
    canViewRbac,
    isAdmin,
    loadPasskeys,
    loadPrivacy,
    loadRbac,
    loadAuditAndEncryption,
    loadHeadersReview,
  ]);

  const handleRegisterPasskey = async () => {
    if (demoMode || !accessToken) {
      const created = {
        credentialId: `cred-demo-${Date.now().toString().slice(-4)}`,
        deviceName: passkeyName || "Passkey",
        authenticatorType: passkeyType,
        algorithm: "ES256",
        counter: 0,
        createdAt: new Date().toISOString(),
      };
      setPasskeys((prev) => [created, ...prev]);
      onToast?.(`Registered ${passkeyType} passkey "${created.deviceName}" (Demo).`);
      return;
    }
    try {
      const opts = await securityApi.getPasskeyRegisterOptions(accessToken, passkeyType);
      // Use browser WebAuthn API when available, otherwise notify user cleanly
      if (typeof navigator !== "undefined" && navigator.credentials?.create) {
        const challengeBytes = Uint8Array.from(opts.publicKey.challenge, (c) => c.charCodeAt(0));
        const userIdBytes = Uint8Array.from(opts.publicKey.user.id, (c) => c.charCodeAt(0));
        const cred = await navigator.credentials.create({
          publicKey: {
            ...opts.publicKey,
            challenge: challengeBytes,
            user: { ...opts.publicKey.user, id: userIdBytes },
          },
        });
        onToast?.(`Passkey ceremony completed on device (${cred?.id || passkeyName}).`);
      } else {
        onToast?.(
          `Passkey challenge issued (${opts.publicKey.rp.id}). Use a WebAuthn-capable browser or FIDO2 security key to finish enrollment.`,
          "info"
        );
      }
      await loadPasskeys();
    } catch (err) {
      onToast?.(err.message || "Passkey registration failed", "error");
    }
  };

  const handleDeletePasskey = async (credentialId) => {
    if (demoMode || !accessToken) {
      setPasskeys((prev) => prev.filter((p) => p.credentialId !== credentialId));
      onToast?.("Removed passkey credential (Demo).");
      return;
    }
    try {
      await securityApi.deletePasskey(accessToken, credentialId);
      setPasskeys((prev) => prev.filter((p) => p.credentialId !== credentialId));
      onToast?.("Removed passkey credential.");
    } catch (err) {
      onToast?.(err.message || "Failed to remove passkey", "error");
    }
  };

  const handleCheckBreach = async (e) => {
    e.preventDefault();
    if (!breachPassword) return;
    if (demoMode) {
      const common = ["password", "123456", "12345678", "qwerty", "admin"].includes(
        breachPassword.toLowerCase()
      );
      setBreachResult({
        breached: common,
        breachCount: common ? 9545824 : 0,
        hashPrefix: "5BAA6",
        source: "offline-k-anonymity-dataset",
      });
      return;
    }
    try {
      const res = await securityApi.checkPasswordBreach(breachPassword);
      setBreachResult(res);
    } catch (err) {
      onToast?.(err.message || "Breach check failed", "error");
    }
  };

  const handleToggleConsent = async (purpose, granted) => {
    if (demoMode || !accessToken) {
      setConsents((prev) =>
        prev.map((c) => (c.purpose === purpose ? { ...c, granted } : c))
      );
      onToast?.(`Updated consent for ${purpose} (Demo).`);
      return;
    }
    try {
      await privacyApi.recordConsent(accessToken, { purpose, granted, version: "2026.1" });
      setConsents((prev) =>
        prev.map((c) => (c.purpose === purpose ? { ...c, granted } : c))
      );
      onToast?.(`Recorded DPDP/GDPR consent change for ${purpose}.`);
    } catch (err) {
      onToast?.(err.message || "Failed to record consent", "error");
    }
  };

  const handleExportMyData = async () => {
    if (demoMode || !accessToken) {
      downloadJson("my-campus-cms-data.json", {
        exportFormat: "DPDP-GDPR-PORTABILITY-v1",
        exportedAt: new Date().toISOString(),
        profile: currentUser || { email: "demo@campus.edu" },
        consents,
      });
      onToast?.("Downloaded personal data archive (JSON).");
      return;
    }
    try {
      const data = await privacyApi.exportMyData(accessToken);
      downloadJson(`campus-cms-personal-data-${new Date().toISOString().slice(0, 10)}.json`, data);
      onToast?.("Downloaded DPDP/GDPR personal data portability archive.");
    } catch (err) {
      onToast?.(err.message || "Data export failed", "error");
    }
  };

  const handleRequestErasure = async (e) => {
    e.preventDefault();
    if (!erasureReason.trim()) return;
    if (demoMode || !accessToken) {
      const reqItem = {
        requestId: `ERS-${Date.now().toString().slice(-4)}`,
        userEmail: currentUser?.email || "student@campus.edu",
        reason: erasureReason,
        status: "Pending",
        requestedAt: new Date().toISOString(),
      };
      setErasureRequests((prev) => [reqItem, ...prev]);
      setErasureReason("");
      onToast?.("Submitted Right to Erasure request for DPO/Admin review (Demo).");
      return;
    }
    try {
      const data = await privacyApi.requestErasure(accessToken, erasureReason);
      setErasureRequests((prev) => [data.request, ...prev]);
      setErasureReason("");
      onToast?.("Submitted Right to Erasure request for Admin approval.");
    } catch (err) {
      onToast?.(err.message || "Erasure request failed", "error");
    }
  };

  const handleReviewErasure = async (requestId, decision) => {
    if (demoMode || !accessToken) {
      setErasureRequests((prev) =>
        prev.map((r) =>
          r.requestId === requestId
            ? { ...r, status: decision === "approve" ? "Completed" : "Rejected" }
            : r
        )
      );
      onToast?.(`Erasure request ${requestId} ${decision === "approve" ? "anonymized" : "rejected"} (Demo).`);
      return;
    }
    try {
      const data = await privacyApi.reviewErasure(accessToken, requestId, decision, `Reviewed via Security Hub`);
      setErasureRequests((prev) =>
        prev.map((r) => (r.requestId === requestId ? data.request : r))
      );
      onToast?.(`Erasure request ${requestId}: ${data.request.status}.`);
    } catch (err) {
      onToast?.(err.message || "Review failed", "error");
    }
  };

  const handleRunRetention = async (dryRun) => {
    if (demoMode || !accessToken) {
      setPurgeSummary({
        dryRun,
        retentionDaysResolved: retention.retentionDaysResolved,
        archivedOrPurgedComplaints: 2,
        purgedNotifications: 14,
      });
      onToast?.(`Retention ${dryRun ? "dry-run" : "purge"} completed (Demo).`);
      return;
    }
    try {
      const data = await privacyApi.runRetentionPurge(accessToken, { dryRun });
      setPurgeSummary(data.summary);
      onToast?.(`Retention ${dryRun ? "dry-run preview" : "purge"} complete.`);
    } catch (err) {
      onToast?.(err.message || "Retention job failed", "error");
    }
  };

  const handleToggleRolePerm = async (role, permKey) => {
    const has = role.permissions.includes(permKey);
    const nextPerms = has
      ? role.permissions.filter((p) => p !== permKey)
      : [...role.permissions, permKey];

    if (demoMode || !accessToken) {
      setRbacRoles((prev) =>
        prev.map((r) => (r.name === role.name ? { ...r, permissions: nextPerms } : r))
      );
      return;
    }
    try {
      const data = await securityApi.updateRole(accessToken, role.name, { permissions: nextPerms });
      setRbacRoles((prev) => prev.map((r) => (r.name === role.name ? data.role : r)));
      onToast?.(`Updated ${role.name}: ${permKey} ${has ? "disabled" : "enabled"}.`);
    } catch (err) {
      onToast?.(err.message || "Failed to update permission", "error");
    }
  };

  const handleCreateRole = async (e) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    const payload = {
      name: newRoleName.trim(),
      description: newRoleDesc.trim() || "Custom campus role",
      permissions: ["complaint.view_own", "report.view"],
    };
    if (demoMode || !accessToken) {
      setRbacRoles((prev) => [...prev, { ...payload, isSystem: false }]);
      setNewRoleName("");
      setNewRoleDesc("");
      onToast?.(`Created custom role "${payload.name}" (Demo).`);
      return;
    }
    try {
      const data = await securityApi.createRole(accessToken, payload);
      setRbacRoles((prev) => [...prev, data.role]);
      setNewRoleName("");
      setNewRoleDesc("");
      onToast?.(`Created custom role "${data.role.name}".`);
    } catch (err) {
      onToast?.(err.message || "Failed to create role", "error");
    }
  };

  const handleVerifyAudit = async () => {
    if (demoMode || !accessToken) {
      setAuditVerification({
        valid: true,
        checkedCount: 24,
        latestHash: "8f3b2c9a1d7e4012a98b6c55e123456789abcdef0123456789abcdef01234567",
        verifiedAt: new Date().toISOString(),
        issues: [],
      });
      return;
    }
    try {
      const res = await securityApi.verifyAuditChain(accessToken);
      setAuditVerification(res);
      onToast?.(res.valid ? `Audit hash chain verified (${res.checkedCount} entries intact).` : "Audit chain tampering detected!", res.valid ? "success" : "error");
    } catch (err) {
      onToast?.(err.message || "Audit verification failed", "error");
    }
  };

  const handleRotateKey = async () => {
    if (!newKeyId.trim()) return;
    if (demoMode || !accessToken) {
      setEncryptionStatus((prev) => ({
        ...prev,
        activeKeyId: newKeyId.trim(),
        availableKeyIds: Array.from(new Set([...(prev?.availableKeyIds || ["k1"]), newKeyId.trim()])),
      }));
      onToast?.(`Rotated AES-256-GCM field encryption key to ${newKeyId.trim()} (Demo).`);
      return;
    }
    try {
      const summary = await securityApi.rotateEncryptionKey(accessToken, {
        newKeyId: newKeyId.trim(),
      });
      await loadAuditAndEncryption();
      onToast?.(
        `Rotated AES-256-GCM key to ${summary.activeKeyId} (${summary.rotatedComplaints} complaints re-encrypted).`
      );
    } catch (err) {
      onToast?.(err.message || "Key rotation failed", "error");
    }
  };

  const handleSaveSecuritySettings = async (e) => {
    e.preventDefault();
    const payload = {
      captchaOnPublicForms: secSettingsForm.captchaOnPublicForms,
      blockBreachedPasswords: secSettingsForm.blockBreachedPasswords,
      cspReportOnly: secSettingsForm.cspReportOnly,
      impossibleTravelKmh: Number(secSettingsForm.impossibleTravelKmh) || 900,
      ipAllowList: secSettingsForm.ipAllowList.split(",").map((s) => s.trim()).filter(Boolean),
      ipDenyList: secSettingsForm.ipDenyList.split(",").map((s) => s.trim()).filter(Boolean),
    };
    if (demoMode || !accessToken) {
      onToast?.("Saved IP rules, CAPTCHA, breach check & CSP settings (Demo).");
      return;
    }
    try {
      await securityApi.updateSecuritySettings(accessToken, payload);
      await loadHeadersReview();
      onToast?.("Updated platform security controls.");
    } catch (err) {
      onToast?.(err.message || "Failed to update security settings", "error");
    }
  };

  return (
    <section className="security-hub-wrap" aria-label="Security, RBAC & DPDP/GDPR Privacy Hub">
      <div className="analytics-subtabs" role="tablist" aria-label="Security and Privacy sections">
        {[
          ["passkeys", t("security.passkeysTab", "Passkeys & Breach Check")],
          ["privacy", t("security.privacyTab", "DPDP / GDPR Privacy")],
          ...(canViewRbac ? [["rbac", t("security.rbacTab", "Permission Matrix")]] : []),
          ...(isAdmin ? [["audit", t("security.auditTab", "Audit Chain & Encryption")]] : []),
          ...(canViewRbac ? [["controls", t("security.controlsTab", "IP, CAPTCHA & CSP")]] : []),
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            className={`btn btn-sm ${subTab === key ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setSubTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. PASSKEYS & PASSWORD BREACH CHECK */}
      {subTab === "passkeys" && (
        <div className="analytics-chart-grid">
          <article className="panel-card">
            <h3>WebAuthn / Passkeys (Passwordless &amp; 2FA)</h3>
            <p className="muted-caption">
              Enroll platform passkeys (Touch ID, Face ID, Windows Hello) or FIDO2 hardware security keys.
            </p>
            <div className="form-row-2" style={{ marginTop: "0.6rem" }}>
              <label>
                Device Name
                <input
                  type="text"
                  value={passkeyName}
                  onChange={(e) => setPasskeyName(e.target.value)}
                />
              </label>
              <label>
                Authenticator Type
                <select value={passkeyType} onChange={(e) => setPasskeyType(e.target.value)}>
                  <option value="platform">Platform (Touch ID / Windows Hello)</option>
                  <option value="cross-platform">Hardware Security Key (YubiKey / USB)</option>
                </select>
              </label>
            </div>
            <div style={{ marginTop: "0.65rem" }}>
              <button type="button" className="btn btn-sm btn-primary" onClick={handleRegisterPasskey}>
                <IconLock size={14} /> Register Passkey
              </button>
            </div>

            <div className="saved-reports-list" style={{ marginTop: "0.9rem" }}>
              {passkeys.map((cred) => (
                <div key={cred.credentialId} className="saved-report-item">
                  <div>
                    <strong>{cred.deviceName}</strong>
                    <span className="muted-caption">
                      {" "}· {cred.authenticatorType} · {cred.algorithm} · Uses: {cred.counter}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => handleDeletePasskey(cred.credentialId)}
                  >
                    Revoke
                  </button>
                </div>
              ))}
              {passkeys.length === 0 && (
                <p className="muted-caption">No passkeys enrolled yet.</p>
              )}
            </div>
          </article>

          <article className="panel-card">
            <h3>Password Breach Check (k-Anonymity)</h3>
            <p className="muted-caption">
              Only the first 5 characters of the SHA-1 hash are ever queried — plaintext passwords never leave the server.
            </p>
            <form className="nl-query-form" onSubmit={handleCheckBreach}>
              <input
                type="password"
                aria-label="Password to check for breaches"
                placeholder="Enter a password to check..."
                value={breachPassword}
                onChange={(e) => setBreachPassword(e.target.value)}
              />
              <button type="submit" className="btn btn-sm btn-primary">
                Check Breach Status
              </button>
            </form>
            {breachResult && (
              <div
                className={`integrity-banner ${breachResult.breached ? "is-invalid" : "is-valid"}`}
                style={{ marginTop: "0.75rem" }}
              >
                {breachResult.breached ? (
                  <span>
                    <strong>Breached Password!</strong> Appeared{" "}
                    {breachResult.breachCount.toLocaleString()} time(s) (SHA-1 prefix{" "}
                    <code>{breachResult.hashPrefix}</code>).
                  </span>
                ) : (
                  <span>
                    <strong>Not found in known breaches</strong> (SHA-1 prefix{" "}
                    <code>{breachResult.hashPrefix}</code>).
                  </span>
                )}
              </div>
            )}
          </article>
        </div>
      )}

      {/* 2. DPDP / GDPR PRIVACY */}
      {subTab === "privacy" && (
        <div className="analytics-section">
          <div className="analytics-chart-grid">
            <article className="panel-card">
              <div className="analytics-toolbar">
                <h3>DPDP Act / GDPR Consent Preferences</h3>
                <button type="button" className="btn btn-sm btn-primary" onClick={handleExportMyData}>
                  <IconDownload /> Download My Data (JSON)
                </button>
              </div>
              <div className="saved-reports-list" style={{ marginTop: "0.6rem" }}>
                {consents.map((item) => (
                  <label key={item.purpose} className="saved-report-item">
                    <div>
                      <strong>{item.label}</strong>
                      <div className="muted-caption">Lawful basis: {item.lawfulBasis}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(item.granted)}
                      onChange={(e) => handleToggleConsent(item.purpose, e.target.checked)}
                    />
                  </label>
                ))}
              </div>
            </article>

            <article className="panel-card">
              <h3>Right to Erasure / Anonymization</h3>
              <p className="muted-caption">
                Request anonymization of your personal identifiers while preserving anonymized institutional metrics. Requires Admin/DPO approval.
              </p>
              <form className="report-builder-form" onSubmit={handleRequestErasure}>
                <label>
                  Reason for Erasure Request
                  <input
                    type="text"
                    required
                    value={erasureReason}
                    onChange={(e) => setErasureReason(e.target.value)}
                    placeholder="e.g., Graduated — requesting DPDP Section 12 erasure"
                  />
                </label>
                <button type="submit" className="btn btn-sm btn-danger">
                  Submit Erasure Request
                </button>
              </form>

              <div className="saved-reports-list" style={{ marginTop: "0.75rem" }}>
                {erasureRequests.map((reqItem) => (
                  <div key={reqItem.requestId} className="saved-report-item">
                    <div>
                      <strong>{reqItem.requestId}</strong> · {reqItem.userEmail} ·{" "}
                      <span className="badge-recognition">{reqItem.status}</span>
                      <div className="muted-caption">{reqItem.reason}</div>
                    </div>
                    {isAdmin && reqItem.status === "Pending" && (
                      <div className="analytics-actions-inline">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => handleReviewErasure(reqItem.requestId, "approve")}
                        >
                          Approve &amp; Anonymize
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => handleReviewErasure(reqItem.requestId, "reject")}
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </article>
          </div>

          {isAdmin && (
            <article className="panel-card">
              <h3>Data-Retention Policies &amp; Automated Purge</h3>
              <div className="form-row-2">
                <label>
                  Resolved Complaints Retention (Days)
                  <input
                    type="number"
                    min={30}
                    value={retention.retentionDaysResolved}
                    onChange={(e) =>
                      setRetention((p) => ({ ...p, retentionDaysResolved: Number(e.target.value) }))
                    }
                  />
                </label>
                <label>
                  Notification Logs Retention (Days)
                  <input
                    type="number"
                    min={7}
                    value={retention.retentionDaysNotifications}
                    onChange={(e) =>
                      setRetention((p) => ({ ...p, retentionDaysNotifications: Number(e.target.value) }))
                    }
                  />
                </label>
              </div>
              <div className="analytics-actions-inline" style={{ marginTop: "0.65rem" }}>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => handleRunRetention(true)}>
                  Dry-Run Retention Preview
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => handleRunRetention(false)}>
                  Execute Retention Purge
                </button>
              </div>
              {purgeSummary && (
                <p className="muted-caption" style={{ marginTop: "0.5rem" }}>
                  {purgeSummary.dryRun ? "Dry-Run:" : "Executed:"}{" "}
                  {purgeSummary.archivedOrPurgedComplaints} resolved complaint(s),{" "}
                  {purgeSummary.purgedNotifications} notification log(s) eligible/purged.
                </p>
              )}
            </article>
          )}
        </div>
      )}

      {/* 3. FINE-GRAINED RBAC MATRIX */}
      {subTab === "rbac" && canViewRbac && (
        <div className="analytics-section">
          {isSuperAdmin && (
            <article className="panel-card">
              <h3>Create Custom Role (Super Admin)</h3>
              <form className="nl-query-form" onSubmit={handleCreateRole}>
                <input
                  type="text"
                  placeholder="Custom Role Name (e.g., Campus Auditor)"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  required
                />
                <input
                  type="text"
                  placeholder="Role Description"
                  value={newRoleDesc}
                  onChange={(e) => setNewRoleDesc(e.target.value)}
                />
                <button type="submit" className="btn btn-sm btn-primary">
                  Create Custom Role
                </button>
              </form>
            </article>
          )}

          <article className="panel-card">
            <h3>Fine-Grained Permission Matrix ({rbacRoles.length} Roles)</h3>
            <div className="table-scroll">
              <table className="data-table rbac-matrix-table">
                <thead>
                  <tr>
                    <th>Permission</th>
                    {rbacRoles.map((r) => (
                      <th key={r.name}>{r.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {permCatalog.map((perm) => (
                    <tr key={perm.key}>
                      <td>
                        <strong><code>{perm.key}</code></strong>
                        <div className="muted-caption">{perm.label}</div>
                      </td>
                      {rbacRoles.map((role) => (
                        <td key={`${role.name}-${perm.key}`}>
                          <input
                            type="checkbox"
                            aria-label={`${role.name} ${perm.key}`}
                            checked={role.permissions.includes(perm.key)}
                            disabled={!isSuperAdmin}
                            onChange={() => handleToggleRolePerm(role, perm.key)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </div>
      )}

      {/* 4. TAMPER-EVIDENT AUDIT HASH CHAIN & AES-256-GCM ENCRYPTION */}
      {subTab === "audit" && isAdmin && (
        <div className="analytics-chart-grid">
          <article className="panel-card">
            <div className="analytics-toolbar">
              <h3>Tamper-Evident Audit Hash Chain</h3>
              <button type="button" className="btn btn-sm btn-primary" onClick={handleVerifyAudit}>
                Verify Chain Integrity
              </button>
            </div>
            <p className="muted-caption">
              Every audit record stores a SHA-256 hash chained to the previous entry&apos;s hash.
            </p>
            {auditVerification && (
              <div
                className={`integrity-banner ${auditVerification.valid ? "is-valid" : "is-invalid"}`}
                style={{ marginTop: "0.75rem" }}
              >
                <div>
                  <strong>
                    {auditVerification.valid
                      ? `Chain Valid (${auditVerification.checkedCount} entries verified)`
                      : `Tampering Detected (${auditVerification.issues.length} issue(s))`}
                  </strong>
                  <div className="muted-caption">
                    Latest SHA-256: <code>{String(auditVerification.latestHash || "").slice(0, 28)}…</code>
                  </div>
                </div>
              </div>
            )}
          </article>

          <article className="panel-card">
            <h3>AES-256-GCM Field-Level Encryption &amp; Key Rotation</h3>
            {encryptionStatus && (
              <div className="muted-caption" style={{ marginBottom: "0.75rem" }}>
                Algorithm: <strong>{encryptionStatus.algorithm}</strong> · Active Key:{" "}
                <code>{encryptionStatus.activeKeyId}</code> · Encrypted Complaints:{" "}
                <strong>{encryptionStatus.encryptedComplaintsCount}</strong>
              </div>
            )}
            <div className="nl-query-form">
              <input
                type="text"
                aria-label="New encryption key ID"
                value={newKeyId}
                onChange={(e) => setNewKeyId(e.target.value)}
                placeholder="New key ID (e.g., k2)"
              />
              <button type="button" className="btn btn-sm btn-primary" onClick={handleRotateKey}>
                Rotate Key &amp; Re-Encrypt
              </button>
            </div>
          </article>
        </div>
      )}

      {/* 5. IP RULES, CAPTCHA & CSP HEADERS REVIEW */}
      {subTab === "controls" && canViewRbac && (
        <div className="analytics-chart-grid">
          <article className="panel-card">
            <h3>IP Allow/Deny Lists, CAPTCHA &amp; Impossible Travel</h3>
            <form className="report-builder-form" onSubmit={handleSaveSecuritySettings}>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={secSettingsForm.captchaOnPublicForms}
                  onChange={(e) =>
                    setSecSettingsForm((p) => ({ ...p, captchaOnPublicForms: e.target.checked }))
                  }
                />
                Enforce CAPTCHA / Cloudflare Turnstile on public registration forms
              </label>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={secSettingsForm.blockBreachedPasswords}
                  onChange={(e) =>
                    setSecSettingsForm((p) => ({ ...p, blockBreachedPasswords: e.target.checked }))
                  }
                />
                Block known breached passwords (HIBP k-anonymity)
              </label>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={secSettingsForm.cspReportOnly}
                  onChange={(e) =>
                    setSecSettingsForm((p) => ({ ...p, cspReportOnly: e.target.checked }))
                  }
                />
                CSP Report-Only Mode (collect violations without blocking)
              </label>
              <label>
                IP Allow List (comma-separated IPs / CIDRs)
                <input
                  type="text"
                  value={secSettingsForm.ipAllowList}
                  onChange={(e) => setSecSettingsForm((p) => ({ ...p, ipAllowList: e.target.value }))}
                  placeholder="e.g., 10.0.0.0/8, 127.0.0.1"
                />
              </label>
              <label>
                IP Deny List (comma-separated IPs / CIDRs)
                <input
                  type="text"
                  value={secSettingsForm.ipDenyList}
                  onChange={(e) => setSecSettingsForm((p) => ({ ...p, ipDenyList: e.target.value }))}
                  placeholder="e.g., 203.0.113.42, 198.51.100.0/24"
                />
              </label>
              <label>
                Impossible-Travel Alert Threshold (km/h)
                <input
                  type="number"
                  min={100}
                  max={5000}
                  value={secSettingsForm.impossibleTravelKmh}
                  onChange={(e) =>
                    setSecSettingsForm((p) => ({ ...p, impossibleTravelKmh: Number(e.target.value) }))
                  }
                />
              </label>
              {isAdmin && (
                <button type="submit" className="btn btn-sm btn-primary">
                  Save Security Controls
                </button>
              )}
            </form>
          </article>

          <article className="panel-card">
            <h3>Security Headers &amp; CSP Review</h3>
            {headersReview && (
              <>
                <p className="muted-caption">
                  CSP Mode: <strong>{headersReview.cspMode}</strong> (<code>{headersReview.cspHeaderName}</code>)
                </p>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Header</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(headersReview.headers || []).map((h) => (
                        <tr key={h.name}>
                          <td><code>{h.name}</code></td>
                          <td><span className="badge-recognition">{h.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </article>
        </div>
      )}
    </section>
  );
}
