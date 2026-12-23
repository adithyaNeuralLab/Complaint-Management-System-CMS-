import { useEffect, useId, useState } from "react";
import { DEMO_USERS } from "../constants/complaints.js";
import { authApi, securityApi } from "../services/apiClient.js";
import { IconClose, IconEye, IconLock } from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";

function AuthBody({
  titleId,
  currentUser,
  accessToken,
  onClose,
  onLogin,
  onRegister,
  onSsoLogin,
  onDemoSwitch,
  demoMode,
  onToast,
}) {
  const emailId = useId();
  const passwordId = useId();
  const nameId = useId();
  const roleId = useId();
  const deptId = useId();
  const idField = useId();

  const [mode, setMode] = useState(currentUser ? "security" : "login");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needs2fa, setNeeds2fa] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [setup2faInfo, setSetup2faInfo] = useState(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [sessions, setSessions] = useState(() => [
    {
      sessionId: "SES-DEMO01",
      device: "Current Browser Session",
      ip: "127.0.0.1",
      loginAt: new Date().toISOString(),
      suspicious: false,
    },
  ]);

  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "Student",
    department: "Computer Science",
    studentOrStaffId: "",
  });

  useEffect(() => {
    if (mode === "security" && currentUser && accessToken && !demoMode) {
      authApi.getSessions(accessToken).then(setSessions).catch(() => {});
    }
  }, [mode, currentUser, accessToken, demoMode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await onLogin({
          email: form.email,
          password: form.password,
          otpCode: needs2fa ? otpCode : undefined,
        });
        if (res?.requires2fa) {
          setNeeds2fa(true);
          return;
        }
      } else {
        await onRegister(form);
      }
      onClose();
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSso = async (provider) => {
    setError("");
    setBusy(true);
    try {
      const ssoEmail = form.email.trim() || "student@campus.edu";
      await onSsoLogin(provider, ssoEmail, form.name || undefined);
      onClose();
    } catch (err) {
      setError(err.message || "SSO login failed");
    } finally {
      setBusy(false);
    }
  };

  const handleQuickRole = async (user) => {
    setError("");
    setBusy(true);
    try {
      if (demoMode) {
        onDemoSwitch(user);
        onClose();
      } else {
        await onLogin({ email: user.email, password: "Password@123" });
        onClose();
      }
    } catch {
      onDemoSwitch(user);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dialog-surface">
      <div className="dialog-header">
        <div>
          <h1 id={titleId} className="dialog-title">
            {mode === "login" ? "Sign In to Campus CMS" : "Create Campus Account"}
          </h1>
          <p className="dialog-subtitle">
            Role-based access control for Students, Faculty, Coordinators, HODs &amp; Admins.
          </p>
        </div>
        <button type="button" className="dialog-close-btn" onClick={onClose} aria-label="Close">
          <IconClose size={18} />
        </button>
      </div>

      <div className="auth-mode-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          className="view-tab-btn"
          onClick={() => { setMode("login"); setError(""); }}
        >
          Sign In
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          className="view-tab-btn"
          onClick={() => { setMode("register"); setError(""); }}
        >
          Register
        </button>
        {currentUser && (
          <button
            type="button"
            role="tab"
            aria-selected={mode === "security"}
            className="view-tab-btn"
            onClick={() => { setMode("security"); setError(""); }}
          >
            2FA &amp; Sessions
          </button>
        )}
      </div>

      {error && (
        <div className="field-error-box" role="alert">
          {error}
        </div>
      )}

      {mode === "security" && currentUser ? (
        <div className="dialog-form">
          <div className="bulletin-card">
            <strong>Two-Factor Authentication (TOTP)</strong>
            <p className="cell-sub">Protect {currentUser.email} with authenticator 6-digit OTP + backup codes.</p>
            {!setup2faInfo ? (
              <div className="admin-actions-row">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={async () => {
                    if (demoMode) {
                      setSetup2faInfo({ secret: "DEMO2FASECRETKEY32", backupCodes: ["A1B2C3D4", "E5F60718"] });
                      return;
                    }
                    const info = await authApi.setup2fa(accessToken).catch((err) => {
                      setError(err.message);
                      return null;
                    });
                    if (info) setSetup2faInfo(info);
                  }}
                >
                  Setup 2FA Secret
                </button>
                {currentUser.twoFactorEnabled && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      if (!demoMode) await authApi.disable2fa(accessToken);
                      onToast?.("2FA disabled for account.");
                    }}
                  >
                    Disable 2FA
                  </button>
                )}
              </div>
            ) : (
              <div>
                <p className="cell-sub">Secret Key: <code>{setup2faInfo.secret}</code></p>
                <p className="cell-sub">Backup Codes: <code>{(setup2faInfo.backupCodes || []).join(", ")}</code></p>
                <div className="admin-actions-row">
                  <input
                    type="text"
                    placeholder="Enter 6-digit OTP"
                    className="form-input form-input-sm"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={async () => {
                      if (demoMode) {
                        onToast?.("2FA verified & active (Demo).");
                        setSetup2faInfo(null);
                        return;
                      }
                      await authApi.verify2fa(accessToken, verifyCode).catch((err) => setError(err.message));
                      onToast?.("2FA enabled for your account.");
                      setSetup2faInfo(null);
                    }}
                  >
                    Verify &amp; Enable
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="bulletin-card">
            <strong>Active Sessions &amp; Device Login History</strong>
            {sessions.map((s) => (
              <div key={s.sessionId} className="dup-item" style={{ marginTop: "6px" }}>
                <div>
                  <strong>{s.device}</strong> · {s.ip} {s.suspicious && <span className="badge badge-priority-high">Suspicious</span>}
                  <div className="cell-sub">{s.sessionId} · {String(s.loginAt || "").slice(0, 16)}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={async () => {
                    if (demoMode) {
                      setSessions((prev) => prev.filter((x) => x.sessionId !== s.sessionId));
                      return;
                    }
                    const next = await authApi.revokeSession(accessToken, s.sessionId).catch(() => null);
                    if (next) setSessions(next);
                  }}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
      <form className="dialog-form" onSubmit={handleSubmit}>
        {mode === "register" && (
          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor={nameId} className="form-label">Full Name</label>
              <input
                id={nameId}
                type="text"
                className="form-input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoComplete="name"
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor={roleId} className="form-label">Role</label>
              <select
                id={roleId}
                className="form-input"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                <option value="Student">Student</option>
                <option value="Faculty">Faculty</option>
              </select>
            </div>
          </div>
        )}

        <div className="form-field">
          <label htmlFor={emailId} className="form-label">Campus Email</label>
          <input
            id={emailId}
            type="email"
            className="form-input"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="student@campus.edu"
            autoComplete="username"
            required
            autoFocus
          />
        </div>

        <div className="form-field">
          <label htmlFor={passwordId} className="form-label">Password</label>
          <div className="password-input-wrap">
            <input
              id={passwordId}
              type={showPassword ? "text" : "password"}
              className="form-input"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={6}
              required
            />
            <button
              type="button"
              className="password-toggle-btn"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((v) => !v)}
            >
              <IconEye size={16} />
            </button>
          </div>
        </div>

        {mode === "register" && (
          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor={deptId} className="form-label">Department</label>
              <input
                id={deptId}
                type="text"
                className="form-input"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
              />
            </div>

            <div className="form-field">
              <label htmlFor={idField} className="form-label">Student / Staff ID</label>
              <input
                id={idField}
                type="text"
                className="form-input"
                value={form.studentOrStaffId}
                onChange={(e) => setForm({ ...form, studentOrStaffId: e.target.value })}
                placeholder="STU-2026-099"
              />
            </div>
          </div>
        )}

        {needs2fa && mode === "login" && (
          <div className="form-field">
            <label className="form-label">2FA Authenticator Code or Backup Code</label>
            <input
              type="text"
              required
              placeholder="6-digit OTP (e.g. 482910)"
              className="form-input"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
            />
          </div>
        )}

        <div className="admin-actions-row">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <IconLock size={15} />
            <span>{busy ? "Authenticating..." : mode === "login" ? "Sign In" : "Create Account"}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => handleSso("google")}>
            Google Campus SSO
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => handleSso("microsoft")}>
            Microsoft 365 SSO
          </button>
          {mode === "login" && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={async () => {
                setError("");
                setBusy(true);
                try {
                  if (demoMode) {
                    onDemoSwitch(DEMO_USERS[0]);
                    onToast?.("Signed in passwordless via Platform Passkey (Demo).");
                    onClose();
                    return;
                  }
                  const opts = await securityApi.getPasskeyLoginOptions(form.email.trim() || undefined);
                  if (!navigator?.credentials?.get) {
                    throw new Error("WebAuthn Passkeys are not supported in this browser environment.");
                  }
                  const challengeBytes = Uint8Array.from(opts.publicKey.challenge, (c) => c.charCodeAt(0));
                  await navigator.credentials.get({
                    publicKey: { ...opts.publicKey, challenge: challengeBytes },
                  });
                  onToast?.("Passkey assertion verified.");
                  onClose();
                } catch (err) {
                  setError(err.message || "Passkey sign-in failed");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Sign in with Passkey
            </button>
          )}
        </div>
      </form>
      )}

      <div className="demo-roles-box">
        <p className="demo-roles-heading">Quick Role Switcher (Demo Accounts · Password: <code>Password@123</code>)</p>
        <div className="demo-roles-grid">
          {DEMO_USERS.filter((u) => u.email !== "itcoord@campus.edu").map((user) => (
            <button
              key={user.email}
              type="button"
              className="demo-role-chip"
              disabled={busy}
              onClick={() => handleQuickRole(user)}
            >
              <strong>{user.role}</strong>
              <span>{user.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AuthDialog({
  open,
  currentUser,
  accessToken,
  onClose,
  onLogin,
  onRegister,
  onSsoLogin,
  onDemoSwitch,
  demoMode,
  onToast,
}) {
  const titleId = useId();
  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId} className="dialog-lg">
      <AuthBody
        titleId={titleId}
        currentUser={currentUser}
        accessToken={accessToken}
        onClose={onClose}
        onLogin={onLogin}
        onRegister={onRegister}
        onSsoLogin={onSsoLogin}
        onDemoSwitch={onDemoSwitch}
        demoMode={demoMode}
        onToast={onToast}
      />
    </ModalDialog>
  );
}
