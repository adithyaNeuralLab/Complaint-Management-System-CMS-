import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScaleMultiTenantHubView } from "../../src/components/ScaleMultiTenantHubView.jsx";
import { createTranslator } from "../../src/i18n/translations.js";

describe("ScaleMultiTenantHubView & VirtualizedList (v4.15.0)", () => {
  it("renders all 5 scale tabs, virtualizes 2000 rows in O(viewport), runs fuzzy search, presign/lifecycle & tenant onboarding", () => {
    const onToast = vi.fn();
    const onOpenTicket = vi.fn();

    render(
      <ScaleMultiTenantHubView
        currentUser={{
          name: "Super Admin",
          email: "superadmin@campus.edu",
          role: "Super Administrator",
        }}
        accessToken=""
        demoMode={true}
        onOpenTicket={onOpenTicket}
        onToast={onToast}
        t={createTranslator("en")}
      />
    );

    // 1. Redis Cache tab
    expect(screen.getByTestId("cache-backend")).toHaveTextContent("memory-lru");
    fireEvent.click(screen.getByRole("button", { name: /Flush All Cache/i }));
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/Invalidated all cache/i));

    // 2. Cursor, Indexes & Fuzzy Search tab
    fireEvent.click(screen.getByRole("tab", { name: /Cursor, Indexes & Search/i }));
    expect(screen.getByText(/cursor_feed_by_tenant_status/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Fuzzy Search/i }));
    expect(screen.getByText(/C001 · IT & Wi-Fi/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Open$/i }));
    expect(onOpenTicket).toHaveBeenCalledWith("C001");

    // 3. Object Storage & ClamAV tab
    fireEvent.click(screen.getByRole("tab", { name: /Object Storage & ClamAV/i }));
    fireEvent.click(screen.getByRole("button", { name: /Generate Pre-Signed URL/i }));
    expect(screen.getByTestId("presign-url-output")).toHaveTextContent("AWS4-HMAC-SHA256");
    fireEvent.click(screen.getByRole("button", { name: /Dry-Run Lifecycle Tiering/i }));
    expect(screen.getByTestId("lifecycle-report-output")).toHaveTextContent("1");

    // 4. Multi-Tenant Onboarding Wizard tab
    fireEvent.click(screen.getByRole("tab", { name: /Multi-Tenant Onboarding/i }));
    fireEvent.click(screen.getByRole("button", { name: /Onboard Isolated Tenant/i }));
    expect(screen.getByText(/North Campus Institute of Tech/i)).toBeInTheDocument();

    // 5. Virtualization & Lighthouse tab — proves 2000 rows render < 25 DOM nodes!
    fireEvent.click(screen.getByRole("tab", { name: /Virtualization & Lighthouse/i }));
    const virt = screen.getByTestId("virtualized-list");
    expect(Number(virt.getAttribute("data-total-count"))).toBe(2000);
    expect(Number(virt.getAttribute("data-rendered-count"))).toBeLessThan(25);
  });
});
