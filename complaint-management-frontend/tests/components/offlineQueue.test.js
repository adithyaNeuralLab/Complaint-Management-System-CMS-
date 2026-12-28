import { describe, expect, it, vi } from "vitest";
import {
  enqueueOfflineDraft,
  loadOfflineDrafts,
  removeOfflineDraft,
  saveOfflineDrafts,
} from "../../src/services/offlineQueue.js";
import { createTranslator, TRANSLATIONS } from "../../src/i18n/translations.js";

describe("offlineQueue service & i18n translator", () => {
  it("loads empty array initially and recovers gracefully from corrupt storage JSON", () => {
    expect(loadOfflineDrafts()).toEqual([]);

    localStorage.setItem("cms_offline_complaint_queue_v1", "{not-valid-json");
    expect(loadOfflineDrafts()).toEqual([]);

    localStorage.setItem("cms_offline_complaint_queue_v1", JSON.stringify({ not: "array" }));
    expect(loadOfflineDrafts()).toEqual([]);
  });

  it("enqueues, persists, and removes offline complaint drafts", () => {
    const afterFirst = enqueueOfflineDraft({
      student_name: "Offline Student",
      category: "Hostel",
      description: "Water leakage in hostel corridor",
    });
    expect(afterFirst).toHaveLength(1);
    expect(afterFirst[0].draftId).toMatch(/^DRAFT-/);
    expect(loadOfflineDrafts()).toHaveLength(1);

    const afterSecond = enqueueOfflineDraft({
      student_name: "Offline Student 2",
      category: "Library",
      description: "Study desk lamp flickering",
    });
    expect(afterSecond).toHaveLength(2);

    const remaining = removeOfflineDraft(afterFirst[0].draftId);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].payload.category).toBe("Library");
  });

  it("ignores localStorage quota errors when saving drafts", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => saveOfflineDrafts([{ draftId: "D1", payload: {} }])).not.toThrow();
  });

  it("resolves nested EN/KN/HI/TA translations and falls back cleanly", () => {
    const tEn = createTranslator("en");
    const tKn = createTranslator("kn");
    const tHi = createTranslator("hi");
    const tTa = createTranslator("ta");

    expect(tEn("appTitle")).toBe(TRANSLATIONS.en.appTitle);
    expect(tKn("tabs.records")).toBe(TRANSLATIONS.kn.tabs.records);
    expect(tHi("errors.validationFailed")).toBe(TRANSLATIONS.hi.errors.validationFailed);
    expect(tTa("health.ready")).toBe(TRANSLATIONS.ta.health.ready);
    expect(tEn("ai.allowExternalAi")).toBe("Allow external AI");
    expect(tKn("ai.suggestReply")).toBe(TRANSLATIONS.kn.ai.suggestReply);
    expect(tHi("ai.sources")).toBe(TRANSLATIONS.hi.ai.sources);
    expect(tTa("ai.piiProtected")).toBe(TRANSLATIONS.ta.ai.piiProtected);
    expect(tEn("tabs.triage")).toBe("Smart Triage");
    expect(tKn("triage.incidentClusters")).toBe(TRANSLATIONS.kn.triage.incidentClusters);
    expect(tHi("triage.triageRules")).toBe(TRANSLATIONS.hi.triage.triageRules);
    expect(tTa("triage.modelEvaluation")).toBe(TRANSLATIONS.ta.triage.modelEvaluation);
    expect(tEn("tabs.notifications")).toBe("Notifications");
    expect(tKn("notifications.preferences")).toBe(TRANSLATIONS.kn.notifications.preferences);
    expect(tHi("notifications.deliveryLogs")).toBe(TRANSLATIONS.hi.notifications.deliveryLogs);
    expect(tTa("notifications.failedJobs")).toBe(TRANSLATIONS.ta.notifications.failedJobs);
    expect(tEn("collab.liveThread")).toBe("Live Thread");
    expect(tKn("collab.internalNote")).toBe(TRANSLATIONS.kn.collab.internalNote);
    expect(tHi("collab.cannedResponses")).toBe(TRANSLATIONS.hi.collab.cannedResponses);
    expect(tTa("collab.editConflict")).toBe(TRANSLATIONS.ta.collab.editConflict);
    expect(tEn("tabs.impact")).toBe("Impact & Feedback");
    expect(tKn("impact.youSaidWeDid")).toBe(TRANSLATIONS.kn.impact.youSaidWeDid);
    expect(tHi("impact.anonymousPortal")).toBe(TRANSLATIONS.hi.impact.anonymousPortal);
    expect(tTa("impact.campusHero")).toBe(TRANSLATIONS.ta.impact.campusHero);
    expect(tEn("analytics.dashboardTab")).toBe("Executive Dashboard");
    expect(tKn("analytics.forecastTab")).toBe(TRANSLATIONS.kn.analytics.forecastTab);
    expect(tHi("analytics.builderTab")).toBe(TRANSLATIONS.hi.analytics.builderTab);
    expect(tTa("analytics.nlTab")).toBe(TRANSLATIONS.ta.analytics.nlTab);
    expect(tEn("tabs.security")).toBe("Security & Privacy");
    expect(tKn("security.passkeysTab")).toBe(TRANSLATIONS.kn.security.passkeysTab);
    expect(tHi("security.privacyTab")).toBe(TRANSLATIONS.hi.security.privacyTab);
    expect(tTa("security.rbacTab")).toBe(TRANSLATIONS.ta.security.rbacTab);
    expect(tEn("tabs.services")).toBe("Campus Services");
    expect(tKn("services.hostelTab")).toBe(TRANSLATIONS.kn.services.hostelTab);
    expect(tHi("services.messTab")).toBe(TRANSLATIONS.hi.services.messTab);
    expect(tTa("services.statutoryTab")).toBe(TRANSLATIONS.ta.services.statutoryTab);
    expect(tEn("tabs.iot")).toBe("IoT & Assets");
    expect(tKn("iot.sensorsTab")).toBe(TRANSLATIONS.kn.iot.sensorsTab);
    expect(tHi("iot.pmTab")).toBe(TRANSLATIONS.hi.iot.pmTab);
    expect(tTa("iot.lifecycleTab")).toBe(TRANSLATIONS.ta.iot.lifecycleTab);
    expect(tEn("tabs.integrations")).toBe("Integrations & API");
    expect(tKn("integrations.botsTab")).toBe(TRANSLATIONS.kn.integrations.botsTab);
    expect(tHi("integrations.webhooksTab")).toBe(TRANSLATIONS.hi.integrations.webhooksTab);
    expect(tTa("integrations.developerTab")).toBe(TRANSLATIONS.ta.integrations.developerTab);
    expect(tEn("tabs.mobile")).toBe("Mobile & PWA");
    expect(tKn("mobile.pushTab")).toBe(TRANSLATIONS.kn.mobile.pushTab);
    expect(tHi("mobile.offlineTab")).toBe(TRANSLATIONS.hi.mobile.offlineTab);
    expect(tTa("mobile.sosTab")).toBe(TRANSLATIONS.ta.mobile.sosTab);
    expect(tEn("tabs.scale")).toBe("Scale & Tenants");
    expect(tKn("scale.cacheTab")).toBe(TRANSLATIONS.kn.scale.cacheTab);
    expect(tHi("scale.tenantsTab")).toBe(TRANSLATIONS.hi.scale.tenantsTab);
    expect(tTa("scale.perfTab")).toBe(TRANSLATIONS.ta.scale.perfTab);
    expect(tEn("nonexistent.key", "Fallback Text")).toBe("Fallback Text");
    expect(tEn("nonexistent.key")).toBe("nonexistent.key");
  });
});
