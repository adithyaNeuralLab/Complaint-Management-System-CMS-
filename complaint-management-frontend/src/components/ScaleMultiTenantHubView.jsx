import { useCallback, useEffect, useMemo, useState } from "react";
import { scaleApi } from "../services/apiClient.js";
import { VirtualizedList } from "./VirtualizedList.jsx";

const DEMO_CACHE = {
  backend: "memory-lru",
  redisConnected: false,
  entriesInMemory: 14,
  hits: 412,
  misses: 38,
  hitRatePct: 91.6,
  sets: 42,
  invalidations: 4,
};

const DEMO_EXPLAIN = {
  collection: "complaints",
  indexCount: 11,
  explainPlans: [
    {
      queryName: "cursor_feed_by_tenant_status",
      winningStage: "IXSCAN",
      nReturned: 20,
      totalKeysExamined: 20,
      totalDocsExamined: 20,
      executionTimeMillis: 2,
    },
    {
      queryName: "filter_by_tenant_category_priority",
      winningStage: "IXSCAN",
      nReturned: 8,
      totalKeysExamined: 8,
      totalDocsExamined: 8,
      executionTimeMillis: 1,
    },
  ],
};

const DEMO_STORAGE = {
  config: { provider: "local", bucket: "campus-cms-media", region: "ap-south-1" },
  clamAvMode: "clamav-eicar-guard",
  objects: [
    {
      objectKey: "default/evidence/demo-leak.jpg",
      originalName: "demo-leak.jpg",
      sizeBytes: 184320,
      compressedBytes: 64210,
      virusScanStatus: "clean",
      storageTier: "standard",
    },
  ],
  rules: [
    {
      ruleId: "LIFE-EVIDENCE-365",
      name: "Evidence Tiering & 365-Day Retention",
      prefix: "evidence/",
      transitionToInfrequentDays: 30,
      archiveDays: 90,
      expireAfterDays: 365,
    },
  ],
};

const DEMO_TENANTS = [
  {
    tenantId: "default",
    name: "Main Campus University (Default Tenant)",
    domains: ["localhost", "cms.campus.edu"],
    status: "active",
    branding: { primaryColor: "#1d4ed8", accentColor: "#0ea5e9", portalTitle: "Smart Campus CMS" },
    config: { slaHoursByPriority: { High: 24, Medium: 72, Low: 120 }, holidays: ["2026-08-15"] },
  },
];

export function ScaleMultiTenantHubView({ currentUser, accessToken, demoMode, onOpenTicket, onToast, t }) {
  const [subTab, setSubTab] = useState("cache");
  const [cacheStats, setCacheStats] = useState(DEMO_CACHE);
  const [explainData, setExplainData] = useState(DEMO_EXPLAIN);

  // Global fuzzy search & cursor pagination
  const [searchQuery, setSearchQuery] = useState("wifii");
  const [searchResults, setSearchResults] = useState([]);
  const [cursorItems, setCursorItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);

  // Object storage & lifecycle
  const [storageData, setStorageData] = useState(DEMO_STORAGE);
  const [presignFilename, setPresignFilename] = useState("corridor-photo.jpg");
  const [presignResult, setPresignResult] = useState(null);
  const [lifecycleReport, setLifecycleReport] = useState(null);

  // Multi-tenant onboarding wizard
  const [tenants, setTenants] = useState(DEMO_TENANTS);
  const [newTenantId, setNewTenantId] = useState("north-tech");
  const [newTenantName, setNewTenantName] = useState("North Campus Institute of Tech");
  const [newTenantDomain, setNewTenantDomain] = useState("north.campus.edu");
  const [newTenantColor, setNewTenantColor] = useState("#0f766e");
  const [newTenantAdminEmail, setNewTenantAdminEmail] = useState("admin@north.campus.edu");
  const [newTenantSlaHigh, setNewTenantSlaHigh] = useState(12);

  const isSuperAdmin = currentUser?.role === "Super Administrator";
  const isStaff = ["Department Coordinator", "Warden", "HOD", "Administrator", "Super Administrator"].includes(
    currentUser?.role
  );

  // 2,000-row virtualized benchmark dataset
  const largeBenchmarkRows = useMemo(
    () =>
      Array.from({ length: 2000 }, (_, i) => ({
        id: `VIRT-${String(i + 1).padStart(4, "0")}`,
        category: ["Hostel", "IT & Wi-Fi", "Classroom", "Library", "Transport"][i % 5],
        status: ["Pending", "In Progress", "Resolved", "Escalated"][i % 4],
        summary: `High-volume campus record #${i + 1} rendered via O(viewport) virtualization`,
      })),
    []
  );

  const refreshAll = useCallback(async () => {
    if (demoMode || !accessToken) {
      setCacheStats(DEMO_CACHE);
      setExplainData(DEMO_EXPLAIN);
      setStorageData(DEMO_STORAGE);
      setTenants(DEMO_TENANTS);
      return;
    }
    const jobs = [
      scaleApi.getStorageStatus(accessToken).then(setStorageData).catch(() => undefined),
      scaleApi
        .listComplaintsCursor(accessToken, { limit: 10 })
        .then((d) => {
          setCursorItems(d.items || []);
          setNextCursor(d.nextCursor || null);
        })
        .catch(() => undefined),
    ];
    if (isStaff) {
      jobs.push(
        scaleApi.getCacheStats(accessToken).then((d) => setCacheStats(d.cache)).catch(() => undefined),
        scaleApi.getIndexExplain(accessToken).then(setExplainData).catch(() => undefined)
      );
    }
    if (isSuperAdmin) {
      jobs.push(
        scaleApi.listTenants(accessToken).then((d) => setTenants(d.tenants || [])).catch(() => undefined)
      );
    }
    await Promise.all(jobs);
  }, [accessToken, demoMode, isStaff, isSuperAdmin]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (!active) return;
      await refreshAll();
    };
    void init();
    return () => {
      active = false;
    };
  }, [refreshAll]);

  const handleInvalidateCache = async (scope) => {
    if (demoMode || !accessToken) {
      setCacheStats((prev) => ({ ...prev, invalidations: prev.invalidations + 1, entriesInMemory: 0 }));
      onToast?.(`Invalidated ${scope} cache (Demo).`);
      return;
    }
    try {
      const res = await scaleApi.invalidateCache(accessToken, { scope });
      setCacheStats(res.cache);
      onToast?.(`Invalidated ${res.invalidated} key(s) in scope '${scope}'.`);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleGlobalSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    if (demoMode || !accessToken) {
      setSearchResults([
        {
          entityType: "complaint",
          id: "C001",
          title: "C001 · IT & Wi-Fi (High)",
          snippet: "Campus Wi-Fi intermittent in Hostel Block B",
          fuzzyMatches: [`${searchQuery}->wifi`],
          score: 15,
        },
      ]);
      onToast?.(`Fuzzy search matched typo "${searchQuery}" (Demo).`);
      return;
    }
    try {
      const res = await scaleApi.globalSearch(accessToken, { q: searchQuery.trim() });
      setSearchResults(res.results || []);
      onToast?.(`Found ${res.totalMatches} match(es) via ${res.engine}.`);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleLoadNextCursor = async () => {
    if (!nextCursor || demoMode || !accessToken) return;
    try {
      const res = await scaleApi.listComplaintsCursor(accessToken, { cursor: nextCursor, limit: 10 });
      setCursorItems((prev) => [...prev, ...(res.items || [])]);
      setNextCursor(res.nextCursor || null);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handlePresign = async () => {
    if (demoMode || !accessToken) {
      setPresignResult({
        provider: "s3",
        objectKey: `default/evidence/${presignFilename}`,
        url: `https://campus-cms-media.s3.ap-south-1.amazonaws.com/default/evidence/${presignFilename}?X-Amz-Algorithm=AWS4-HMAC-SHA256`,
      });
      onToast?.("Generated pre-signed upload URL (Demo).");
      return;
    }
    try {
      const res = await scaleApi.presignUpload(accessToken, {
        filename: presignFilename,
        mimeType: "image/jpeg",
      });
      setPresignResult(res);
      onToast?.(`Generated ${res.provider.toUpperCase()} pre-signed upload URL.`);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleRunLifecycle = async () => {
    if (demoMode || !accessToken) {
      setLifecycleReport({
        dryRun: true,
        evaluatedObjects: 1,
        transitionsCount: 1,
        transitions: [{ objectKey: "default/evidence/demo-leak.jpg", fromTier: "standard", toTier: "archive" }],
      });
      onToast?.("Simulated storage lifecycle dry-run (Demo).");
      return;
    }
    try {
      const res = await scaleApi.runStorageLifecycle(accessToken, { dryRun: true, simulateAgeDays: 95 });
      setLifecycleReport(res);
      onToast?.(`Lifecycle dry-run: ${res.transitionsCount} transition(s) planned.`);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleOnboardTenant = async (e) => {
    e.preventDefault();
    if (!newTenantId.trim() || !newTenantName.trim()) return;
    if (demoMode || !accessToken) {
      const created = {
        tenantId: newTenantId.trim().toLowerCase(),
        name: newTenantName.trim(),
        domains: [newTenantDomain.trim()],
        status: "active",
        branding: { primaryColor: newTenantColor, portalTitle: newTenantName.trim() },
        config: { slaHoursByPriority: { High: Number(newTenantSlaHigh), Medium: 72, Low: 120 } },
      };
      setTenants((prev) => [created, ...prev.filter((item) => item.tenantId !== created.tenantId)]);
      onToast?.(`Onboarded tenant '${created.tenantId}' with isolated SLA & branding (Demo).`);
      return;
    }
    try {
      const res = await scaleApi.onboardTenant(accessToken, {
        tenantId: newTenantId.trim().toLowerCase(),
        name: newTenantName.trim(),
        domains: [newTenantDomain.trim()],
        branding: {
          primaryColor: newTenantColor,
          portalTitle: newTenantName.trim(),
        },
        config: {
          slaHoursByPriority: { High: Number(newTenantSlaHigh) || 24, Medium: 72, Low: 120 },
          workingDays: [1, 2, 3, 4, 5, 6],
          holidays: ["2026-08-15"],
        },
        adminName: `${newTenantName.trim()} Admin`,
        adminEmail: newTenantAdminEmail.trim(),
      });
      onToast?.(`Onboarded tenant '${res.tenant.tenantId}' & admin ${res.adminUser.email}.`);
      await refreshAll();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const label = (key, fallback) => (t ? t(`scale.${key}`, fallback) : fallback);

  return (
    <section className="hub-container" aria-label="Scale, Performance & Multi-Tenant Hub">
      <div className="view-tabs view-tabs-wrap" role="tablist" aria-label="Scale & Multi-Tenant sections">
        {[
          ["cache", label("cacheTab", "Redis Cache & Rate Limits")],
          ["search", label("searchTab", "Cursor, Indexes & Search")],
          ["storage", label("storageTab", "Object Storage & ClamAV")],
          ["tenants", label("tenantsTab", "Multi-Tenant Onboarding")],
          ["perf", label("perfTab", "Virtualization & Lighthouse")],
        ].map(([key, title]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            className="view-tab-btn"
            onClick={() => setSubTab(key)}
          >
            {title}
          </button>
        ))}
      </div>

      {/* 1. REDIS CACHE & DISTRIBUTED RATE LIMITING */}
      {subTab === "cache" && (
        <div className="panel-card">
          <h3>Distributed Redis Cache &amp; Rate-Limit Store</h3>
          <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <span>Backend: <strong data-testid="cache-backend">{cacheStats.backend}</strong></span>
            <span>Hit Rate: <strong>{cacheStats.hitRatePct}%</strong></span>
            <span>Hits / Misses: <strong>{cacheStats.hits} / {cacheStats.misses}</strong></span>
            <span>Invalidations: <strong>{cacheStats.invalidations}</strong></span>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => handleInvalidateCache("config")}>
              Invalidate Config Cache
            </button>
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => handleInvalidateCache("kb")}>
              Invalidate KB Cache
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => handleInvalidateCache("all")}>
              Flush All Cache
            </button>
          </div>
        </div>
      )}

      {/* 2. CURSOR PAGINATION, MONGODB EXPLAIN() & TYPO-TOLERANT GLOBAL SEARCH */}
      {subTab === "search" && (
        <div className="hub-grid">
          <form className="panel-card" onSubmit={handleGlobalSearch}>
            <h3>Global Typo-Tolerant Search (Atlas Search / MiniSearch Fallback)</h3>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <input
                type="text"
                aria-label="Global typo-tolerant search query"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Try typos like 'wifii', 'hostle', 'proejctor'"
              />
              <button type="submit" className="btn btn-sm btn-primary">
                Fuzzy Search
              </button>
            </div>
            <ul style={{ marginTop: "0.75rem" }}>
              {searchResults.map((r) => (
                <li key={`${r.entityType}-${r.id}`}>
                  <strong>[{r.entityType.toUpperCase()}] {r.title}</strong>{" "}
                  {r.fuzzyMatches?.length > 0 && <code>({r.fuzzyMatches.join(", ")})</code>}
                  {r.entityType === "complaint" && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      style={{ marginLeft: "0.5rem" }}
                      onClick={() => onOpenTicket?.(r.id)}
                    >
                      Open
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </form>

          <div className="panel-card">
            <h3>MongoDB Compound Indexes &amp; explain(&quot;executionStats&quot;)</h3>
            <p className="cell-sub">
              Collection: <code>{explainData.collection}</code> · Active Indexes:{" "}
              <strong>{explainData.indexCount}</strong>
            </p>
            <ul>
              {(explainData.explainPlans || []).map((p) => (
                <li key={p.queryName}>
                  <code>{p.queryName}</code> → <strong>{p.winningStage}</strong> (keys:{" "}
                  {p.totalKeysExamined}, docs: {p.totalDocsExamined}, {p.executionTimeMillis}ms)
                </li>
              ))}
            </ul>
            {cursorItems.length > 0 && (
              <p className="cell-sub">
                Cursor Feed Loaded: <strong>{cursorItems.length}</strong>{" "}
                {nextCursor && (
                  <button type="button" className="btn btn-sm btn-secondary" onClick={handleLoadNextCursor}>
                    Load Next Cursor
                  </button>
                )}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 3. OBJECT STORAGE, CLAMAV & LIFECYCLE RULES */}
      {subTab === "storage" && (
        <div className="hub-grid">
          <div className="panel-card">
            <h3>Multi-Cloud Object Storage (Local · S3 · MinIO · Azure) &amp; ClamAV</h3>
            <p className="cell-sub">
              Provider: <strong>{storageData.config?.provider?.toUpperCase()}</strong> · Bucket:{" "}
              <code>{storageData.config?.bucket}</code> · Antivirus: <code>{storageData.clamAvMode}</code>
            </p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
              <input
                type="text"
                aria-label="Filename for pre-signed URL"
                value={presignFilename}
                onChange={(e) => setPresignFilename(e.target.value)}
              />
              <button type="button" className="btn btn-sm btn-primary" onClick={handlePresign}>
                Generate Pre-Signed URL
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleRunLifecycle}>
                Dry-Run Lifecycle Tiering
              </button>
            </div>
            {presignResult && (
              <p className="cell-sub" data-testid="presign-url-output">
                Pre-Signed ({presignResult.provider}): <code>{presignResult.url}</code>
              </p>
            )}
            {lifecycleReport && (
              <p className="cell-sub" data-testid="lifecycle-report-output">
                Lifecycle Sweep: evaluated {lifecycleReport.evaluatedObjects} object(s),{" "}
                <strong>{lifecycleReport.transitionsCount}</strong> tier transition(s).
              </p>
            )}
          </div>

          <div className="panel-card">
            <h3>Lifecycle Rules ({(storageData.rules || []).length})</h3>
            <ul>
              {(storageData.rules || []).map((r) => (
                <li key={r.ruleId}>
                  <strong>{r.name}</strong> (<code>{r.prefix}</code>): Infrequent {r.transitionToInfrequentDays}d ·
                  Archive {r.archiveDays}d · Expire {r.expireAfterDays}d
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 4. TRUE MULTI-TENANT ONBOARDING WIZARD */}
      {subTab === "tenants" && (
        <div className="hub-grid">
          <form className="panel-card" onSubmit={handleOnboardTenant}>
            <h3>Super-Admin Tenant Onboarding Wizard</h3>
            <label className="form-field">
              <span>Tenant Slug ID</span>
              <input type="text" value={newTenantId} onChange={(e) => setNewTenantId(e.target.value)} />
            </label>
            <label className="form-field">
              <span>Institution / Campus Name</span>
              <input type="text" value={newTenantName} onChange={(e) => setNewTenantName(e.target.value)} />
            </label>
            <label className="form-field">
              <span>Custom Domain</span>
              <input type="text" value={newTenantDomain} onChange={(e) => setNewTenantDomain(e.target.value)} />
            </label>
            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
              <label className="form-field">
                <span>Brand Color</span>
                <input type="color" value={newTenantColor} onChange={(e) => setNewTenantColor(e.target.value)} />
              </label>
              <label className="form-field">
                <span>High SLA (Hours)</span>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={newTenantSlaHigh}
                  onChange={(e) => setNewTenantSlaHigh(Number(e.target.value))}
                />
              </label>
            </div>
            <label className="form-field">
              <span>Initial Tenant Admin Email</span>
              <input
                type="email"
                value={newTenantAdminEmail}
                onChange={(e) => setNewTenantAdminEmail(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-sm btn-primary" disabled={!isSuperAdmin && !demoMode}>
              Onboard Isolated Tenant
            </button>
          </form>

          <div className="panel-card">
            <h3>Provisioned Tenants ({tenants.length})</h3>
            <ul>
              {tenants.map((tn) => (
                <li key={tn.tenantId}>
                  <span
                    style={{
                      display: "inline-block",
                      width: "10px",
                      height: "10px",
                      borderRadius: "999px",
                      background: tn.branding?.primaryColor || "#1d4ed8",
                      marginRight: "0.4rem",
                    }}
                  />
                  <strong>{tn.name}</strong> (<code>{tn.tenantId}</code>) · Domains:{" "}
                  {(tn.domains || []).join(", ")} · High SLA: {tn.config?.slaHoursByPriority?.High || 24}h
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 5. FRONTEND PERFORMANCE: VIRTUALIZATION, CODE SPLITTING & LIGHTHOUSE */}
      {subTab === "perf" && (
        <div className="panel-card">
          <h3>List Virtualization (2,000 Rows · O(viewport) DOM) &amp; Lighthouse ≥90 Budget</h3>
          <p className="cell-sub">
            Route-level <code>React.lazy</code> code splitting, Vite Rollup manual chunks, lazy-loaded images, and
            <code>lighthouserc.json</code> enforcing ≥ 90% Performance / Accessibility / Best-Practices / PWA.
          </p>
          <VirtualizedList
            items={largeBenchmarkRows}
            itemHeight={42}
            containerHeight={240}
            overscan={3}
            ariaLabel="2000-row virtualized ticket benchmark"
            renderItem={(row) => (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.45rem 0.75rem",
                  borderBottom: "1px solid var(--border-subtle, #1e293b)",
                  fontSize: "0.85rem",
                }}
              >
                <span>
                  <strong>{row.id}</strong> · {row.category} — {row.summary}
                </span>
                <code>{row.status}</code>
              </div>
            )}
          />
        </div>
      )}
    </section>
  );
}
