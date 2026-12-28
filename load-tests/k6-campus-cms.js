import http from "k6/http";
import { check, group, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

/**
 * Campus CMS v4.15.0 Production Load Test Suite (k6)
 *
 * Run:
 *   k6 run -e BASE_URL=http://127.0.0.1:5000 load-tests/k6-campus-cms.js
 *   k6 run -e BASE_URL=https://staging.cms.campus.edu -e VUS=250 load-tests/k6-campus-cms.js
 *
 * Target SLOs (500 concurrent users / ~250 RPS sustained):
 *   - p(95) latency < 250ms, p(99) latency < 600ms
 *   - Error rate < 1% (excluding intentional 429 rate-limit verification)
 *   - Cursor pagination p(95) < 120ms, Fuzzy search p(95) < 200ms
 */

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:5000";
const PEAK_VUS = Number(__ENV.VUS || 150);

const cursorLatency = new Trend("cms_cursor_pagination_ms", true);
const searchLatency = new Trend("cms_fuzzy_search_ms", true);
const submitLatency = new Trend("cms_complaint_submit_ms", true);
const businessErrors = new Rate("cms_business_errors");

export const options = {
  scenarios: {
    browse_cursor_and_search: {
      executor: "ramping-vus",
      startVUs: 10,
      stages: [
        { duration: "30s", target: Math.round(PEAK_VUS * 0.5) },
        { duration: "1m", target: PEAK_VUS },
        { duration: "30s", target: 0 },
      ],
      exec: "browseAndSearch",
    },
    submit_complaints_steady: {
      executor: "constant-arrival-rate",
      rate: 25,
      timeUnit: "1s",
      duration: "2m",
      preAllocatedVUs: 30,
      maxVUs: 100,
      exec: "submitAndInspect",
    },
    sos_spike_stress: {
      executor: "ramping-arrival-rate",
      startRate: 5,
      timeUnit: "1s",
      preAllocatedVUs: 20,
      maxVUs: 80,
      stages: [
        { duration: "20s", target: 10 },
        { duration: "20s", target: 50 },
        { duration: "20s", target: 5 },
      ],
      exec: "healthAndBrandingCheck",
    },
  },
  thresholds: {
    http_req_duration: ["p(95)<250", "p(99)<600"],
    http_req_failed: ["rate<0.01"],
    cms_cursor_pagination_ms: ["p(95)<120"],
    cms_fuzzy_search_ms: ["p(95)<200"],
    cms_complaint_submit_ms: ["p(95)<350"],
    cms_business_errors: ["rate<0.01"],
  },
};

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: "student@campus.edu", password: "Password@123" }),
    { headers: { "Content-Type": "application/json" } }
  );
  const ok = check(loginRes, { "setup login 200": (r) => r.status === 200 });
  const accessToken = ok ? loginRes.json("accessToken") : "";
  return { accessToken };
}

export function browseAndSearch(data) {
  const headers = data.accessToken ? { Authorization: `Bearer ${data.accessToken}` } : {};

  group("Cursor Pagination Feed", () => {
    const res1 = http.get(`${BASE_URL}/api/scale/complaints/cursor?limit=20&status=Pending`, { headers });
    cursorLatency.add(res1.timings.duration);
    const ok1 = check(res1, { "cursor page 1 is 200": (r) => r.status === 200 });
    businessErrors.add(!ok1);

    const nextCursor = ok1 ? res1.json("nextCursor") : null;
    if (nextCursor) {
      const res2 = http.get(
        `${BASE_URL}/api/scale/complaints/cursor?limit=20&cursor=${encodeURIComponent(nextCursor)}`,
        { headers }
      );
      cursorLatency.add(res2.timings.duration);
      check(res2, { "cursor page 2 is 200": (r) => r.status === 200 });
    }
  });

  group("Typo-Tolerant Global Search", () => {
    const terms = ["wifii", "hostle", "proejctor", "water", "library"];
    const term = terms[Math.floor(Math.random() * terms.length)];
    const res = http.get(`${BASE_URL}/api/scale/search?q=${term}&limit=10`, { headers });
    searchLatency.add(res.timings.duration);
    const ok = check(res, { "search 200": (r) => r.status === 200 });
    businessErrors.add(!ok);
  });

  sleep(0.5);
}

export function submitAndInspect(data) {
  const headers = {
    "Content-Type": "application/json",
    ...(data.accessToken ? { Authorization: `Bearer ${data.accessToken}` } : {}),
  };

  const payload = JSON.stringify({
    student_name: "Load Test Student",
    student_id: "K6-2026-001",
    category: "IT & Wi-Fi",
    priority: "Medium",
    location: "Academic Block Lab 4",
    description: `Automated k6 load-test ticket checking throughput at ${Date.now()}`,
  });

  const res = http.post(`${BASE_URL}/api/complaints`, payload, { headers });
  submitLatency.add(res.timings.duration);
  const ok = check(res, { "submit complaint 201": (r) => r.status === 201 });
  businessErrors.add(!ok);
}

export function healthAndBrandingCheck() {
  const res1 = http.get(`${BASE_URL}/api/health/ready`);
  const res2 = http.get(`${BASE_URL}/api/scale/tenants/branding?tenantId=default`);
  const ok =
    check(res1, { "ready 200": (r) => r.status === 200 }) &&
    check(res2, { "branding 200": (r) => r.status === 200 });
  businessErrors.add(!ok);
}
