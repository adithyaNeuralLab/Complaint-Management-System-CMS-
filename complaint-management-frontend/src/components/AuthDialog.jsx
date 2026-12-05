import { useId, useState } from "react";
import { DEMO_USERS } from "../constants/complaints.js";
import { IconClose, IconEye, IconLock } from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";

function AuthBody({ titleId, onClose, onLogin, onRegister, onDemoSwitch, demoMode }) {
  const emailId = useId();
  const passwordId = useId();
  const nameId = useId();
  const roleId = useId();
  const deptId = useId();
  const idField = useId();

  const [mode, setMode] = useState("login");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "Student",
    department: "Computer Science",
    studentOrStaffId: "",
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") {
        await onLogin({ email: form.email, password: form.password });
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
      </div>

      {error && (
        <div className="field-error-box" role="alert">
          {error}
        </div>
      )}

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

        <button type="submit" className="btn btn-primary" disabled={busy}>
          <IconLock size={15} />
          <span>{busy ? "Authenticating..." : mode === "login" ? "Sign In" : "Create Account"}</span>
        </button>
      </form>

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

export function AuthDialog({ open, onClose, onLogin, onRegister, onDemoSwitch, demoMode }) {
  const titleId = useId();
  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId} className="dialog-lg">
      <AuthBody
        titleId={titleId}
        onClose={onClose}
        onLogin={onLogin}
        onRegister={onRegister}
        onDemoSwitch={onDemoSwitch}
        demoMode={demoMode}
      />
    </ModalDialog>
  );
}
