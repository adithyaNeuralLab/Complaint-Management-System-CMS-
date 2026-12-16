import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthDialog } from "../../src/components/AuthDialog.jsx";
import { authApi } from "../../src/services/apiClient.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function renderAuthDialog(overrides = {}) {
  const props = {
    open: true,
    currentUser: null,
    accessToken: "",
    onClose: vi.fn(),
    onLogin: vi.fn().mockResolvedValue({}),
    onRegister: vi.fn().mockResolvedValue({}),
    onSsoLogin: vi.fn().mockResolvedValue({}),
    onDemoSwitch: vi.fn(),
    demoMode: true,
    onToast: vi.fn(),
    ...overrides,
  };
  return { ...render(<AuthDialog {...props} />), props };
}

describe("AuthDialog", () => {
  it("submits email/password login, supports password toggle, and handles 2FA challenge", async () => {
    const user = userEvent.setup();
    const onLogin = vi
      .fn()
      .mockResolvedValueOnce({ requires2fa: true })
      .mockResolvedValueOnce({ accessToken: "tok" });
    const { props } = renderAuthDialog({ onLogin });

    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(passwordInput).toHaveAttribute("type", "text");

    await user.type(screen.getByLabelText("Campus Email"), "student@campus.edu");
    await user.type(passwordInput, "Password@123");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    const otpField = await screen.findByPlaceholderText(/6-digit OTP/i);
    await user.type(otpField, "123456");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(onLogin).toHaveBeenLastCalledWith({
      email: "student@campus.edu",
      password: "Password@123",
      otpCode: "123456",
    });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("displays authentication error alert on login failure", async () => {
    const user = userEvent.setup();
    renderAuthDialog({ onLogin: vi.fn().mockRejectedValue(new Error("Invalid email or password")) });

    await user.type(screen.getByLabelText("Campus Email"), "student@campus.edu");
    await user.type(screen.getByLabelText("Password"), "WrongPass1");
    await user.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("switches to Register tab and submits registration form", async () => {
    const user = userEvent.setup();
    const { props } = renderAuthDialog();

    await user.click(screen.getByRole("tab", { name: "Register" }));
    await user.type(screen.getByLabelText("Full Name"), "Ananya Rao");
    await user.selectOptions(screen.getByLabelText("Role"), "Faculty");
    await user.type(screen.getByLabelText("Campus Email"), "ananya@campus.edu");
    await user.type(screen.getByLabelText("Password"), "SecurePass@99");
    await user.type(screen.getByLabelText("Student / Staff ID"), "FAC-2026-88");

    await user.click(screen.getByRole("button", { name: "Create Account" }));
    expect(props.onRegister).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Ananya Rao",
        email: "ananya@campus.edu",
        role: "Faculty",
        studentOrStaffId: "FAC-2026-88",
      })
    );
  });

  it("triggers Google/Microsoft SSO and Quick Role Switcher in demo mode", async () => {
    const user = userEvent.setup();
    const { props } = renderAuthDialog();

    await user.click(screen.getByRole("button", { name: "Google Campus SSO" }));
    expect(props.onSsoLogin).toHaveBeenCalledWith("google", "student@campus.edu", undefined);

    await user.click(screen.getByRole("button", { name: "Microsoft 365 SSO" }));
    expect(props.onSsoLogin).toHaveBeenCalledWith("microsoft", "student@campus.edu", undefined);

    await user.click(screen.getByRole("button", { name: /Adithya M/i }));
    expect(props.onDemoSwitch).toHaveBeenCalled();
  });

  it("renders 2FA & Sessions security tab for signed-in users and allows 2FA setup & session revoke", async () => {
    const user = userEvent.setup();
    const currentUser = {
      name: "Aarav Sharma",
      email: "student@campus.edu",
      role: "Student",
      twoFactorEnabled: true,
    };
    const { props } = renderAuthDialog({ currentUser, demoMode: true });

    expect(screen.getByRole("tab", { name: /2FA & Sessions/i })).toHaveAttribute("aria-selected", "true");

    await user.click(screen.getByRole("button", { name: "Setup 2FA Secret" }));
    expect(screen.getByText("DEMO2FASECRETKEY32")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("Enter 6-digit OTP"), "654321");
    await user.click(screen.getByRole("button", { name: /Verify & Enable/i }));
    expect(props.onToast).toHaveBeenCalledWith("2FA verified & active (Demo).");

    await user.click(screen.getByRole("button", { name: "Disable 2FA" }));
    expect(props.onToast).toHaveBeenCalledWith("2FA disabled for account.");

    await user.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => {
      expect(screen.queryByText("Current Browser Session")).not.toBeInTheDocument();
    });
  });

  it("handles live API 2FA/session actions, SSO errors, tab switching, and quick-role fallback", async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, "getSessions").mockResolvedValue([
      {
        sessionId: "SES-LIVE01",
        device: "Firefox Linux",
        ip: "10.0.0.5",
        loginAt: "2026-12-16T10:00:00.000Z",
        suspicious: true,
      },
    ]);
    vi.spyOn(authApi, "setup2fa").mockResolvedValue({
      secret: "LIVE2FASECRETKEY",
      backupCodes: ["11112222", "33334444"],
    });
    vi.spyOn(authApi, "verify2fa").mockResolvedValue({ success: true });
    vi.spyOn(authApi, "disable2fa").mockResolvedValue({ success: true });
    vi.spyOn(authApi, "revokeSession").mockResolvedValue([]);

    const currentUser = {
      name: "Aarav Sharma",
      email: "student@campus.edu",
      role: "Student",
      twoFactorEnabled: true,
    };

    const onLogin = vi
      .fn()
      .mockResolvedValueOnce({ accessToken: "live-tok" })
      .mockRejectedValueOnce(new Error("Backend unreachable"));
    const onSsoLogin = vi.fn().mockRejectedValue(new Error("SSO domain rejected"));

    const { props } = renderAuthDialog({
      currentUser,
      accessToken: "valid-jwt",
      demoMode: false,
      onLogin,
      onSsoLogin,
    });

    // Sessions loaded from live authApi.getSessions
    expect(await screen.findByText("Firefox Linux")).toBeInTheDocument();
    expect(screen.getByText("Suspicious")).toBeInTheDocument();

    // Live 2FA setup + verify + disable
    await user.click(screen.getByRole("button", { name: "Setup 2FA Secret" }));
    expect(await screen.findByText("LIVE2FASECRETKEY")).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("Enter 6-digit OTP"), "123456");
    await user.click(screen.getByRole("button", { name: /Verify & Enable/i }));
    await waitFor(() => {
      expect(props.onToast).toHaveBeenCalledWith("2FA enabled for your account.");
    });

    await user.click(screen.getByRole("button", { name: "Disable 2FA" }));
    await waitFor(() => {
      expect(props.onToast).toHaveBeenCalledWith("2FA disabled for account.");
    });

    // Live session revoke
    await user.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => {
      expect(screen.queryByText("Firefox Linux")).not.toBeInTheDocument();
    });

    // Tab switching & SSO error + Department input + quick-role live & fallback
    await user.click(screen.getByRole("tab", { name: "Sign In" }));
    await user.click(screen.getByRole("button", { name: "Google Campus SSO" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("SSO domain rejected");

    await user.click(screen.getByRole("tab", { name: "Register" }));
    const deptInput = screen.getByLabelText("Department");
    await user.clear(deptInput);
    await user.type(deptInput, "Mechanical Engineering");
    expect(deptInput).toHaveValue("Mechanical Engineering");

    await user.click(screen.getByRole("tab", { name: /2FA & Sessions/i }));
    expect(screen.getByText(/Two-Factor Authentication/i)).toBeInTheDocument();

    // Quick role switcher in live mode: first succeeds via onLogin, second falls back to onDemoSwitch
    await user.click(screen.getByRole("button", { name: /Adithya M/i }));
    expect(onLogin).toHaveBeenCalledWith({
      email: "admin@campus.edu",
      password: "Password@123",
    });

    await user.click(screen.getByRole("button", { name: /Adithya M/i }));
    await waitFor(() => {
      expect(props.onDemoSwitch).toHaveBeenCalled();
    });
  });
});
