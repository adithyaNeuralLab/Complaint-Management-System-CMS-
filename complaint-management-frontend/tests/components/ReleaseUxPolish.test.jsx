import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "../../src/components/CommandPalette.jsx";
import { EmptyStateIllustration } from "../../src/components/EmptyStateIllustration.jsx";
import { KeyboardShortcutsModal } from "../../src/components/KeyboardShortcutsModal.jsx";
import { OnboardingTourModal } from "../../src/components/OnboardingTourModal.jsx";
import { WhatsNewModal } from "../../src/components/WhatsNewModal.jsx";
import {
  SUPPORTED_LANGUAGES,
  createTranslator,
  getTranslationCoverageReport,
  isRtlLanguage,
} from "../../src/i18n/translations.js";
import {
  captureFrontendException,
  getFrontendSentryConfig,
  initFrontendSentry,
} from "../../src/services/sentryClient.js";

afterEach(() => {
  cleanup();
});

describe("v5.0.0 UX Polish, 9-Language (+ RTL Urdu) i18n & Frontend Sentry", () => {
  it("verifies 100% i18n coverage across all 9 languages and RTL detection for Urdu", () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual([
      "en",
      "kn",
      "hi",
      "ta",
      "te",
      "ml",
      "mr",
      "bn",
      "ur",
    ]);
    expect(isRtlLanguage("ur")).toBe(true);
    expect(isRtlLanguage("en")).toBe(false);

    const report = getTranslationCoverageReport();
    expect(report.totalBaseKeys).toBeGreaterThan(20);
    expect(report.supportedLanguageCount).toBe(9);
    for (const locale of report.locales) {
      expect(locale.coveragePct).toBe(100);
      expect(locale.missingCount).toBe(0);
    }

    const tUrdu = createTranslator("ur");
    expect(tUrdu("appTitle")).toContain("شکایات");
    const tTelugu = createTranslator("te");
    expect(tTelugu("appTitle")).toContain("ఫిర్యాదు");
    const tFallback = createTranslator("unknown-lang");
    expect(tFallback("appTitle")).toContain("Smart Complaint");
  });

  it("filters and executes commands in CommandPalette (Ctrl+K)", () => {
    const runAnalytics = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette
        open
        onClose={onClose}
        commands={[
          { id: "analytics", group: "Navigate", label: "Go to Analytics Suite", keywords: "charts", action: runAnalytics },
          { id: "sos", group: "Safety", label: "Trigger SOS", keywords: "panic", action: vi.fn() },
        ]}
      />
    );

    const input = screen.getByLabelText(/search commands/i);
    fireEvent.change(input, { target: { value: "charts" } });
    expect(screen.getByText(/Go to Analytics Suite/i)).toBeInTheDocument();
    expect(screen.queryByText(/Trigger SOS/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText(/Go to Analytics Suite/i));
    expect(runAnalytics).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders KeyboardShortcutsModal, OnboardingTourModal role steps, WhatsNewModal flag toggle, and EmptyStateIllustration", () => {
    const closeShortcuts = vi.fn();
    render(<KeyboardShortcutsModal open onClose={closeShortcuts} />);
    expect(screen.getByText(/Command Palette/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close/i }));
    expect(closeShortcuts).toHaveBeenCalledTimes(1);
    cleanup();

    const closeTour = vi.fn();
    render(<OnboardingTourModal open role="Administrator" onClose={closeTour} />);
    expect(screen.getByText(/Guided Tour · Administrator \(1\/3\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next Step/i }));
    expect(screen.getByText(/Guided Tour · Administrator \(2\/3\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next Step/i }));
    fireEvent.click(screen.getByRole("button", { name: /Finish Tour/i }));
    expect(closeTour).toHaveBeenCalledTimes(1);
    cleanup();

    const onToggleFlag = vi.fn();
    render(
      <WhatsNewModal
        open
        isAdmin
        onClose={vi.fn()}
        onToggleFlag={onToggleFlag}
        featureFlags={[
          { key: "command_palette", name: "Command Palette (Ctrl+K)", enabled: true, rolloutPercent: 100 },
        ]}
      />
    );
    expect(screen.getByText(/What's New · v5.0.0/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Enabled/i }));
    expect(onToggleFlag).toHaveBeenCalledWith("command_palette", false);
    cleanup();

    const onAction = vi.fn();
    render(
      <EmptyStateIllustration
        variant="tickets"
        title="No tickets found"
        subtitle="Try clearing filters."
        actionLabel="Create Ticket"
        onAction={onAction}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Create Ticket/i }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("initializes and captures exceptions in frontend Sentry client", () => {
    const teardown = initFrontendSentry();
    const entry = captureFrontendException(new Error("UI render glitch"), { view: "records" });
    expect(entry.message).toBe("UI render glitch");
    expect(getFrontendSentryConfig().release).toBe("campus-cms@5.0.0");
    expect(getFrontendSentryConfig().capturedCount).toBeGreaterThanOrEqual(1);
    teardown();
  });
});
