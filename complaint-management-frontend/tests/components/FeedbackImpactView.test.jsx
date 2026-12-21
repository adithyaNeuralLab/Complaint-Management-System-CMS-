import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackImpactView } from "../../src/components/FeedbackImpactView.jsx";
import { feedbackApi } from "../../src/services/apiClient.js";

describe("FeedbackImpactView (You Said We Did, Anonymous CAPTCHA, Scorecards, Campus Heroes & Survey Config)", () => {
  beforeEach(() => {
    vi.spyOn(feedbackApi, "getYouSaidWeDid").mockResolvedValue({
      stats: { totalFixed: 3, avgCsat: 4.8, npsScore: 67, avgResolutionHours: 16, categoriesImproved: ["Hostel"] },
      items: [
        {
          complaint_id: "C004",
          category: "Classroom",
          department: "Academic Facilities",
          location: "Hall A-204",
          youSaid: "Projector flickering",
          weDid: "Replaced HDMI coupler",
          resolvedDate: "2026-12-01",
          resolutionHours: 12,
          upvotes: 6,
          csat: 5,
        },
      ],
    });
    vi.spyOn(feedbackApi, "getAnonymousCaptcha").mockResolvedValue({
      question: "What is 6 + 3?",
      challengeToken: "signed-cap-token",
    });
    vi.spyOn(feedbackApi, "submitAnonymous").mockResolvedValue({
      complaint_id: "C901",
      oneTimeTrackingToken: "ANON-1122-3344-5566",
      encryptedContactStored: true,
      warning: "Save this one-time token securely.",
    });
    vi.spyOn(feedbackApi, "trackAnonymous").mockResolvedValue({
      complaint: {
        complaint_id: "C901",
        category: "Safety & Ethics",
        status: "Pending",
        description: "Anonymous safety report",
        comments: [],
      },
      encryptedContactConfigured: true,
    });
    vi.spyOn(feedbackApi, "getRecognition").mockResolvedValue({
      leaderboard: [
        {
          officerName: "Vikram Menon",
          role: "Department Coordinator",
          department: "Hostel",
          avgResolutionHours: 14,
          avgCsat: 4.9,
          npsScore: 80,
          reopenRatePct: 0,
          slaCompliancePct: 98,
          badges: [{ id: "fast_responder", label: "Fast Responder", description: "≤ 24h" }],
        },
      ],
      campusHeroes: [
        { studentName: "Aarav Sharma", department: "CSE", fixedReports: 3, communityUpvotes: 12, tier: "Campus Trailblazer" },
      ],
      myPrivacy: { leaderboardOptIn: true, campusHeroOptIn: true },
    });
    vi.spyOn(feedbackApi, "getScorecards").mockResolvedValue({
      officerScorecards: [],
      departmentScorecards: [
        {
          department: "Hostel",
          totalTickets: 4,
          resolvedCount: 3,
          avgResolutionHours: 14,
          avgCsat: 4.9,
          npsScore: 80,
          reopenRatePct: 0,
          slaCompliancePct: 98,
          monthlyTrend: [{ month: "2026-12", total: 4, resolved: 3, slaCompliancePct: 98 }],
        },
      ],
    });
    vi.spyOn(feedbackApi, "updatePrivacy").mockResolvedValue({
      privacyPreferences: { leaderboardOptIn: false, campusHeroOptIn: true },
    });
    vi.spyOn(feedbackApi, "getSurveyTemplates").mockResolvedValue({
      reopenWindowDays: 14,
      surveyReminderAfterHours: 24,
      templates: { Hostel: [{ questionId: "h1", prompt: "Room clean?", type: "boolean" }] },
    });
    vi.spyOn(feedbackApi, "runSurveyReminders").mockResolvedValue({
      checked: 4,
      remindersSent: 2,
      ticketIds: ["C001", "C002"],
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders You Said We Did wall, submits zero-login anonymous report, displays scorecards/Campus Heroes & runs admin reminders", async () => {
    const onToast = vi.fn();
    render(
      <FeedbackImpactView
        currentUser={{ name: "Adithya M", role: "Administrator", email: "admin@campus.edu" }}
        accessToken="tok-admin"
        demoMode={false}
        onToast={onToast}
      />
    );

    // 1. You Said, We Did wall
    await waitFor(() => expect(screen.getByText(/Replaced HDMI coupler/)).toBeInTheDocument());
    expect(screen.getByText("67")).toBeInTheDocument();

    // 2. Zero-login Anonymous Report + Token Tracker
    fireEvent.click(screen.getByRole("tab", { name: "Anonymous Report (No Login)" }));
    await waitFor(() => expect(screen.getByText(/What is 6 \+ 3\?/)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Anonymous report location"), {
      target: { value: "East Wing" },
    });
    fireEvent.change(screen.getByLabelText("Anonymous report description"), {
      target: { value: "Broken stair railing on 3rd floor." },
    });
    fireEvent.change(screen.getByLabelText("CAPTCHA answer"), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Anonymously" }));

    await waitFor(() => expect(screen.getByText("ANON-1122-3344-5566")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Anonymous tracking token"), {
      target: { value: "ANON-1122-3344-5566" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Track Token" }));
    await waitFor(() => expect(screen.getByText("Anonymous safety report")).toBeInTheDocument());

    // 3. Scorecards, Badges, Campus Heroes & Privacy Opt-In
    fireEvent.click(screen.getByRole("tab", { name: "Scorecards & Campus Heroes" }));
    await waitFor(() => expect(screen.getByText(/Fast Responder/)).toBeInTheDocument());
    expect(screen.getByText(/Aarav Sharma/)).toBeInTheDocument();
    expect(screen.getByText("Campus Trailblazer")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Show my name on Officer Leaderboard"));
    await waitFor(() => expect(feedbackApi.updatePrivacy).toHaveBeenCalled());

    // 4. Admin Survey Config & Reminders
    fireEvent.click(screen.getByRole("tab", { name: "Survey Config & Reminders" }));
    await waitFor(() => expect(screen.getByText(/Room clean\?/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Send Survey Reminders Now" }));
    await waitFor(() => expect(feedbackApi.runSurveyReminders).toHaveBeenCalled());
  });

  it("hides admin survey config tab from students", async () => {
    render(
      <FeedbackImpactView
        currentUser={{ name: "Aarav Sharma", role: "Student", email: "student@campus.edu" }}
        accessToken="tok-student"
        demoMode={false}
      />
    );
    await waitFor(() => expect(feedbackApi.getYouSaidWeDid).toHaveBeenCalled());
    expect(screen.queryByRole("tab", { name: "Survey Config & Reminders" })).not.toBeInTheDocument();
  });
});
