import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityPrivacyHubView } from "../../src/components/SecurityPrivacyHubView.jsx";
import { privacyApi, securityApi } from "../../src/services/apiClient.js";

describe("SecurityPrivacyHubView (Passkeys, DPDP/GDPR, RBAC Matrix, Audit Hash Chain, Encryption & CSP)", () => {
  beforeEach(() => {
    vi.spyOn(securityApi, "listPasskeys").mockResolvedValue({
      credentials: [
        {
          credentialId: "cred-1",
          deviceName: "YubiKey 5C NFC",
          authenticatorType: "cross-platform",
          algorithm: "ES256",
          counter: 4,
          createdAt: "2026-12-20T10:00:00.000Z",
        },
      ],
    });
    vi.spyOn(securityApi, "deletePasskey").mockResolvedValue({ deleted: true });
    vi.spyOn(securityApi, "checkPasswordBreach").mockResolvedValue({
      breached: true,
      breachCount: 9545824,
      hashPrefix: "5BAA6",
      source: "offline-k-anonymity-dataset",
    });
    vi.spyOn(privacyApi, "getConsents").mockResolvedValue({
      currentState: [
        {
          purpose: "ai_assistance",
          label: "AI Classification & Chatbot Assistance",
          lawfulBasis: "consent",
          granted: true,
        },
      ],
    });
    vi.spyOn(privacyApi, "recordConsent").mockResolvedValue({ consent: { purpose: "ai_assistance", granted: false } });
    vi.spyOn(privacyApi, "listErasureRequests").mockResolvedValue({
      requests: [
        {
          requestId: "ERS-1001",
          userEmail: "student@campus.edu",
          reason: "Graduated DPDP erasure",
          status: "Pending",
        },
      ],
    });
    vi.spyOn(privacyApi, "reviewErasure").mockResolvedValue({
      request: {
        requestId: "ERS-1001",
        userEmail: "student@campus.edu",
        reason: "Graduated DPDP erasure",
        status: "Completed",
      },
    });
    vi.spyOn(privacyApi, "getRetention").mockResolvedValue({
      privacySettings: {
        retentionDaysResolved: 365,
        retentionDaysNotifications: 180,
        autoPurgeEnabled: false,
      },
    });
    vi.spyOn(privacyApi, "runRetentionPurge").mockResolvedValue({
      summary: { dryRun: true, archivedOrPurgedComplaints: 3, purgedNotifications: 12 },
    });
    vi.spyOn(securityApi, "getRbacRoles").mockResolvedValue({
      roles: [
        { name: "Department Coordinator", isSystem: true, permissions: ["complaint.reassign"] },
        { name: "Super Administrator", isSystem: true, permissions: ["complaint.reassign", "budget.sign", "security.manage_rbac"] },
      ],
      catalog: [
        { key: "complaint.reassign", label: "Reassign Officer" },
        { key: "budget.sign", label: "E-Sign Budgets" },
      ],
    });
    vi.spyOn(securityApi, "createRole").mockResolvedValue({
      role: { name: "Campus Auditor", isSystem: false, permissions: ["complaint.view_own"] },
    });
    vi.spyOn(securityApi, "updateRole").mockResolvedValue({
      role: { name: "Department Coordinator", isSystem: true, permissions: ["complaint.reassign", "budget.sign"] },
    });
    vi.spyOn(securityApi, "getEncryptionStatus").mockResolvedValue({
      algorithm: "AES-256-GCM",
      activeKeyId: "k1",
      availableKeyIds: ["k1"],
      encryptedComplaintsCount: 2,
    });
    vi.spyOn(securityApi, "verifyAuditChain").mockResolvedValue({
      valid: true,
      checkedCount: 18,
      latestHash: "abcdef0123456789abcdef0123456789",
      issues: [],
    });
    vi.spyOn(securityApi, "rotateEncryptionKey").mockResolvedValue({
      previousKeyId: "k1",
      activeKeyId: "k2",
      rotatedComplaints: 2,
    });
    vi.spyOn(securityApi, "getHeadersReview").mockResolvedValue({
      cspMode: "report-only",
      cspHeaderName: "Content-Security-Policy-Report-Only",
      headers: [
        { name: "Content-Security-Policy-Report-Only", value: "default-src 'self'", status: "report-only" },
      ],
      ipRules: { allowList: [], denyList: [] },
      recentCspViolations: [],
    });
    vi.spyOn(securityApi, "updateSecuritySettings").mockResolvedValue({ securitySettings: {} });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Passkey credential management and checks breached passwords via k-anonymity", async () => {
    render(
      <SecurityPrivacyHubView
        currentUser={{ role: "Super Administrator", email: "superadmin@campus.edu" }}
        accessToken="tok"
        demoMode={false}
        onToast={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("YubiKey 5C NFC")).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Password to check for breaches/i), {
      target: { value: "password" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Check Breach Status/i }));

    await waitFor(() => {
      expect(screen.getByText(/Breached Password!/i)).toBeTruthy();
      expect(screen.getByText("5BAA6")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Revoke/i }));
    await waitFor(() => expect(securityApi.deletePasskey).toHaveBeenCalledWith("tok", "cred-1"));
  });

  it("manages DPDP/GDPR consents, Admin erasure approval, and retention dry-run", async () => {
    render(
      <SecurityPrivacyHubView
        currentUser={{ role: "Super Administrator", email: "superadmin@campus.edu" }}
        accessToken="tok"
        demoMode={false}
        onToast={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: /DPDP \/ GDPR Privacy/i }));

    await waitFor(() => {
      expect(screen.getByText("AI Classification & Chatbot Assistance")).toBeTruthy();
      expect(screen.getByText("ERS-1001")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Approve & Anonymize/i }));
    await waitFor(() => expect(privacyApi.reviewErasure).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /Dry-Run Retention Preview/i }));
    await waitFor(() => expect(screen.getByText(/3 resolved complaint\(s\)/i)).toBeTruthy());
  });

  it("lets Super Admin edit fine-grained RBAC matrix, verify Audit Hash Chain, rotate AES keys & inspect CSP", async () => {
    render(
      <SecurityPrivacyHubView
        currentUser={{ role: "Super Administrator", email: "superadmin@campus.edu" }}
        accessToken="tok"
        demoMode={false}
        onToast={vi.fn()}
      />
    );

    // RBAC tab
    fireEvent.click(screen.getByRole("tab", { name: /Permission Matrix/i }));
    await waitFor(() => expect(screen.getByText("budget.sign")).toBeTruthy());

    fireEvent.click(screen.getByLabelText("Department Coordinator budget.sign"));
    await waitFor(() => expect(securityApi.updateRole).toHaveBeenCalled());

    // Audit & Encryption tab
    fireEvent.click(screen.getByRole("tab", { name: /Audit Chain & Encryption/i }));
    await waitFor(() => expect(screen.getByText("AES-256-GCM")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Verify Chain Integrity/i }));
    await waitFor(() => expect(screen.getByText(/Chain Valid \(18 entries verified\)/i)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Rotate Key & Re-Encrypt/i }));
    await waitFor(() => expect(securityApi.rotateEncryptionKey).toHaveBeenCalled());

    // IP, CAPTCHA & CSP tab
    fireEvent.click(screen.getByRole("tab", { name: /IP, CAPTCHA & CSP/i }));
    await waitFor(() =>
      expect(screen.getAllByText("Content-Security-Policy-Report-Only").length).toBeGreaterThanOrEqual(1)
    );

    fireEvent.click(screen.getByRole("button", { name: /Save Security Controls/i }));
    await waitFor(() => expect(securityApi.updateSecuritySettings).toHaveBeenCalled());
  });
});
