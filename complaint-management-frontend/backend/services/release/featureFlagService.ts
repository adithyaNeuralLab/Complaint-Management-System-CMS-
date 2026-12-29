import crypto from "crypto";
import { FeatureFlag, type IFeatureFlag } from "../../models";
import { NotFoundError } from "../../utils/errors";
import { nowIso } from "../complaintHelpers";

export const DEFAULT_FEATURE_FLAGS: Array<Partial<IFeatureFlag>> = [
  {
    key: "command_palette",
    name: "Command Palette (Ctrl+K)",
    description: "Keyboard-first navigation, instant tab jumping, and quick actions.",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: [],
    allowedTenants: [],
  },
  {
    key: "onboarding_tour",
    name: "Role-Based Guided Onboarding Tour",
    description: "Interactive walkthrough tailored per role (Student, Coordinator, Warden, Admin).",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: [],
    allowedTenants: [],
  },
  {
    key: "whats_new_modal",
    name: "In-App What's New Changelog Modal",
    description: "Displays v5.0.0 launch highlights and live feature-flag controls.",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: [],
    allowedTenants: [],
  },
  {
    key: "rtl_urdu_mode",
    name: "9-Language i18n + Urdu RTL Layout",
    description: "Adds Telugu, Malayalam, Marathi, Bengali & right-to-left Urdu UI support.",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: [],
    allowedTenants: [],
  },
  {
    key: "ai_streaming_rag",
    name: "Streaming RAG AI Chatbot",
    description: "Token-by-token SSE streaming chatbot with citation chips and PII guardrails.",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: [],
    allowedTenants: [],
  },
  {
    key: "smart_triage_clustering",
    name: "Embedding Incident Clustering",
    description: "Auto-clusters duplicate campus incidents with bulk status propagation.",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: ["Department Coordinator", "HOD", "Administrator", "Super Administrator"],
    allowedTenants: [],
  },
  {
    key: "mobile_shake_sos",
    name: "Mobile Shake-to-SOS & Live GPS",
    description: "Explicit-consent live GPS sharing & shake trigger for Campus Security.",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: [],
    allowedTenants: [],
  },
  {
    key: "multi_tenant_branding",
    name: "Multi-Tenant Custom Branding",
    description: "Per-tenant domain, color palette, SLA & holiday configuration.",
    enabled: true,
    rolloutPercent: 100,
    allowedRoles: [],
    allowedTenants: [],
  },
];

export const WHATS_NEW_V5_RELEASE = {
  version: "5.0.0",
  releaseDate: "2026-12-29",
  headline: "Campus CMS v5.0.0 — Production Cloud, SRE Observability, Supply-Chain Security & 9-Language UX Launch",
  highlights: [
    {
      category: "UX Polish & Global Accessibility",
      title: "Command Palette (Ctrl+K), Keyboard Shortcuts (?) & Guided Role Tours",
      summary: "Navigate any module in milliseconds, follow tailored onboarding per role, and switch seamlessly across 9 languages including right-to-left Urdu (ur).",
    },
    {
      category: "Cloud Infrastructure & SRE",
      title: "Kubernetes, Helm Chart, Terraform & Canary / Blue-Green CI",
      summary: "Production K8s manifests with HPA (2-12 pods), TLS Ingress, automated cloud backups + monthly restore drills, OpenTelemetry W3C traces, Sentry, Loki/ELK, and Grafana alerts.",
    },
    {
      category: "Supply-Chain Security",
      title: "Dependabot, CodeQL, Trivy, CycloneDX SBOM & Cosign Signed Containers",
      summary: "Automated vulnerability scanning, software bill of materials generation, and keyless OIDC Docker image signatures on every release tag.",
    },
    {
      category: "Feature Flags & Documentation",
      title: "Self-Hosted DB Feature Flags & VitePress Documentation Portal",
      summary: "Deterministic percentage rollouts, role/tenant targeting, complete role guides, Mermaid architecture diagrams, runbooks, and Day 1-15 regression verification.",
    },
  ],
};

function hashRolloutBucket(flagKey: string, subject: string): number {
  const digest = crypto.createHash("sha256").update(`${flagKey}:${subject}`).digest();
  return digest.readUInt16BE(0) % 100;
}

export function evaluateFeatureFlag(
  flag: Pick<IFeatureFlag, "key" | "enabled" | "rolloutPercent" | "allowedRoles" | "allowedTenants">,
  ctx: { userEmail?: string; role?: string; tenantId?: string }
): boolean {
  if (!flag.enabled) return false;
  if (flag.allowedRoles && flag.allowedRoles.length > 0) {
    if (!ctx.role || !flag.allowedRoles.includes(ctx.role)) return false;
  }
  if (flag.allowedTenants && flag.allowedTenants.length > 0) {
    const tid = (ctx.tenantId || "default").toLowerCase();
    if (!flag.allowedTenants.includes(tid)) return false;
  }
  const pct = Math.max(0, Math.min(100, flag.rolloutPercent ?? 100));
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  const bucket = hashRolloutBucket(flag.key, ctx.userEmail || ctx.tenantId || "anonymous");
  return bucket < pct;
}

export async function listAndEvaluateFeatureFlags(ctx: {
  userEmail?: string;
  role?: string;
  tenantId?: string;
}) {
  const flags = await FeatureFlag.find({}).sort({ key: 1 }).lean();
  const evaluated: Record<string, boolean> = {};
  for (const f of flags) {
    evaluated[f.key] = evaluateFeatureFlag(f, ctx);
  }
  return { flags, evaluated };
}

export async function updateFeatureFlagByKey(
  key: string,
  patch: Partial<IFeatureFlag>,
  actorEmail: string
) {
  const updated = await FeatureFlag.findOneAndUpdate(
    { key: key.toLowerCase() },
    { $set: { ...patch, updatedBy: actorEmail, updatedAtIso: nowIso() } },
    { new: true }
  ).lean();
  if (!updated) throw new NotFoundError(`Feature flag '${key}' not found`);
  return updated;
}
