"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { signOut } from "@/lib/auth-client";

type OrgSummary = {
  id: string;
  name: string;
  slug: string;
  role: string;
};

type WebsiteItem = {
  id: string;
  name: string;
  domain: string;
  timezone: string;
  reportingCurrency: string;
};

type OAuthConnectionItem = {
  id: string;
  accountEmail: string | null;
  status: string;
  grantedScopes: string[];
  connectedAt: string;
};

type IntegrationItem = {
  id: string;
  provider: "GA4" | "GSC" | "GOOGLE_ADS" | "GOOGLE_BUSINESS";
  status: string;
  lastError: string | null;
  website: { id: string; name: string; domain: string };
  resources: Array<{ id: string; externalId: string; name: string; resourceType: string }>;
};

type DiscoveredResourceItem = {
  externalId: string;
  name: string;
  resourceType: string;
  metadata?: Record<string, unknown>;
};

type ReportRunItem = {
  id: string;
  status: string;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  website: { id: string; name: string; domain: string };
  tasks: Array<{ id: string; provider: string; status: string; error: string | null }>;
  report: { id: string; subject: string; generatedAt: string } | null;
  deliveries: Array<{ id: string; recipient: string; status: string; error: string | null }>;
};

type ScheduleItem = {
  id: string;
  name: string;
  frequency: string;
  timezone: string;
  recipients: string[];
  enabled: boolean;
  nextRunAt: string | null;
  website: { id: string; name: string; domain: string };
};

type PlatformSettingsStatus = {
  googleOAuthConfigured: boolean;
  googleClientIdConfigured: boolean;
  googleClientSecretConfigured: boolean;
  googleAdsDeveloperTokenConfigured: boolean;
  oauthRedirectUri: string;
};

type TabKey = "websites" | "integrations" | "reports" | "schedules" | "settings";

type Props = {
  user: {
    id: string;
    name: string;
    email: string;
  };
  initialOrganizations: OrgSummary[];
};

export function DashboardClient({ user, initialOrganizations }: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>("websites");
  const [organizations, setOrganizations] = useState<OrgSummary[]>(initialOrganizations);
  const [activeOrgId, setActiveOrgId] = useState<string>(initialOrganizations[0]?.id ?? "");
  const [feedback, setFeedback] = useState<string | null>(null);

  // Websites
  const [websites, setWebsites] = useState<WebsiteItem[]>([]);
  const [orgName, setOrgName] = useState("");
  const [siteName, setSiteName] = useState("");
  const [siteDomain, setSiteDomain] = useState("");
  const [siteTimezone, setSiteTimezone] = useState("Asia/Kolkata");
  const [siteCurrency, setSiteCurrency] = useState("INR");

  // Integrations
  const [connections, setConnections] = useState<OAuthConnectionItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [discoverProvider, setDiscoverProvider] = useState<
    "GA4" | "GSC" | "GOOGLE_ADS" | "GOOGLE_BUSINESS"
  >("GSC");
  const [discoveredResources, setDiscoveredResources] = useState<DiscoveredResourceItem[]>([]);
  const [selectedWebsiteForResource, setSelectedWebsiteForResource] = useState("");

  // Reports
  const [reports, setReports] = useState<ReportRunItem[]>([]);
  const [reportWebsiteId, setReportWebsiteId] = useState("");
  const [siteHealthScore, setSiteHealthScore] = useState("");
  const [siteHealthDelta, setSiteHealthDelta] = useState("");
  const [workCompleted, setWorkCompleted] = useState("");
  const [previewRunId, setPreviewRunId] = useState<string | null>(null);
  const [sendRecipients, setSendRecipients] = useState("");
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  // Schedules
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [schedName, setSchedName] = useState("Monthly Executive Report");
  const [schedWebsiteId, setSchedWebsiteId] = useState("");
  const [schedRecipients, setSchedRecipients] = useState("");
  const [schedAllowPartial, setSchedAllowPartial] = useState(false);

  // Platform Settings (encrypted in DB)
  const [settingsStatus, setSettingsStatus] = useState<PlatformSettingsStatus | null>(null);
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");
  const [googleAdsDevToken, setGoogleAdsDevToken] = useState("");

  const loadOrgData = useCallback(async (orgId: string) => {
    if (!orgId) return;
    const q = `organizationId=${encodeURIComponent(orgId)}`;
    const [wRes, iRes, rRes, sRes, pRes] = await Promise.all([
      fetch(`/api/v1/websites?${q}`).then((r) => r.json()),
      fetch(`/api/v1/integrations?${q}`).then((r) => r.json()),
      fetch(`/api/v1/reports?${q}`).then((r) => r.json()),
      fetch(`/api/v1/schedules?${q}`).then((r) => r.json()),
      fetch(`/api/v1/settings/platform?${q}`).then((r) => r.json()),
    ]);

    if (wRes.success) {
      const list = wRes.data.websites as WebsiteItem[];
      setWebsites(list);
      if (list[0]) {
        setSelectedWebsiteForResource((prev) => prev || list[0]!.id);
        setReportWebsiteId((prev) => prev || list[0]!.id);
        setSchedWebsiteId((prev) => prev || list[0]!.id);
      }
    }
    if (iRes.success) {
      setConnections(iRes.data.connections as OAuthConnectionItem[]);
      setIntegrations(iRes.data.integrations as IntegrationItem[]);
    }
    if (rRes.success) setReports(rRes.data.reports as ReportRunItem[]);
    if (sRes.success) setSchedules(sRes.data.schedules as ScheduleItem[]);
    if (pRes.success) setSettingsStatus(pRes.data as PlatformSettingsStatus);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab") as TabKey | null;
    if (tab && ["websites", "integrations", "reports", "schedules", "settings"].includes(tab)) {
      setActiveTab(tab);
    }
    if (params.get("connected") === "1") {
      const account = params.get("account");
      setFeedback(
        `Google account${account ? ` (${account})` : ""} connected with analytics & Gmail send permissions.`,
      );
    } else if (params.get("error")) {
      setFeedback(`Google OAuth error: ${params.get("error")}`);
    }
  }, []);

  useEffect(() => {
    if (activeOrgId) {
      void loadOrgData(activeOrgId);
    }
  }, [activeOrgId, loadOrgData]);

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/v1/organizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: orgName }),
    });
    const json = await res.json();
    if (json.success) {
      const created = json.data.organization as OrgSummary;
      setOrganizations((prev) => [...prev, created]);
      setActiveOrgId(created.id);
      setOrgName("");
      setFeedback(`Organization "${created.name}" created.`);
    } else {
      setFeedback(json.error?.message ?? "Failed to create organization");
    }
  }

  async function handleCreateWebsite(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrgId) return;
    setFeedback(null);
    const res = await fetch("/api/v1/websites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationId: activeOrgId,
        name: siteName,
        domain: siteDomain,
        timezone: siteTimezone,
        reportingCurrency: siteCurrency,
      }),
    });
    const json = await res.json();
    if (json.success) {
      setSiteName("");
      setSiteDomain("");
      setFeedback(`Website "${json.data.website.domain}" added.`);
      void loadOrgData(activeOrgId);
    } else {
      setFeedback(json.error?.message ?? "Failed to add website");
    }
  }

  async function handleDiscoverResources(connectionId: string) {
    setFeedback(null);
    setDiscoveredResources([]);
    const res = await fetch(
      `/api/v1/integrations/${connectionId}/resources?organizationId=${encodeURIComponent(activeOrgId)}&provider=${discoverProvider}`,
    );
    const json = await res.json();
    if (json.success) {
      setDiscoveredResources(json.data.resources as DiscoveredResourceItem[]);
      setFeedback(
        `Discovered ${(json.data.resources as DiscoveredResourceItem[]).length} ${discoverProvider} resources.`,
      );
    } else {
      setFeedback(json.error?.message ?? "Failed to discover resources");
    }
  }

  async function handleAttachResource(connectionId: string, resource: DiscoveredResourceItem) {
    if (!selectedWebsiteForResource) {
      setFeedback("Create and select a website first.");
      return;
    }
    const res = await fetch(`/api/v1/integrations/${connectionId}/resources`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationId: activeOrgId,
        websiteId: selectedWebsiteForResource,
        provider: discoverProvider,
        externalId: resource.externalId,
        name: resource.name,
        resourceType: resource.resourceType,
        metadata: resource.metadata,
      }),
    });
    const json = await res.json();
    if (json.success) {
      setFeedback(`Attached "${resource.name}" (${discoverProvider}) to website.`);
      void loadOrgData(activeOrgId);
    } else {
      setFeedback(json.error?.message ?? "Failed to attach resource");
    }
  }

  async function handleGenerateReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportWebsiteId) return;
    setFeedback(null);
    const manualInput: Record<string, unknown> = {};
    if (siteHealthScore) manualInput.siteHealthScore = Number(siteHealthScore);
    if (siteHealthDelta) manualInput.siteHealthDeltaPts = Number(siteHealthDelta);
    if (workCompleted.trim()) {
      manualInput.workSummaryCompleted = workCompleted
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    }

    const res = await fetch("/api/v1/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationId: activeOrgId,
        websiteId: reportWebsiteId,
        trendMonths: 3,
        deliveryMode: "PREVIEW",
        ...(Object.keys(manualInput).length > 0 ? { manualInput } : {}),
      }),
    });
    const json = await res.json();
    if (json.success) {
      setFeedback(`Report run ${json.data.reportRunId} queued for collection.`);
      void loadOrgData(activeOrgId);
    } else {
      setFeedback(json.error?.message ?? "Failed to create report run");
    }
  }

  async function handleSendReport(runId: string) {
    const recipients = sendRecipients
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      setFeedback("Enter at least one recipient email address.");
      return;
    }
    const res = await fetch(`/api/v1/reports/${runId}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId: activeOrgId, recipients }),
    });
    const json = await res.json();
    if (json.success) {
      setFeedback(`Queued email delivery to ${recipients.join(", ")}.`);
      void loadOrgData(activeOrgId);
    } else {
      setFeedback(json.error?.message ?? "Failed to queue email");
    }
  }

  async function handleCreateShareLink(runId: string) {
    const res = await fetch(`/api/v1/reports/${runId}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId: activeOrgId, expiresInDays: 30 }),
    });
    const json = await res.json();
    if (json.success) {
      setShareUrl(json.data.shareUrl as string);
      setFeedback("Created secure client share link (valid 30 days).");
    } else {
      setFeedback(json.error?.message ?? "Failed to create share link");
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    const recipients = schedRecipients
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch("/api/v1/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationId: activeOrgId,
        websiteId: schedWebsiteId,
        name: schedName,
        frequency: "MONTHLY",
        timezone: "Asia/Kolkata",
        recipients,
        completenessPolicy: { allowPartialDelivery: schedAllowPartial },
      }),
    });
    const json = await res.json();
    if (json.success) {
      setSchedRecipients("");
      setFeedback("Monthly schedule created.");
      void loadOrgData(activeOrgId);
    } else {
      setFeedback(json.error?.message ?? "Failed to create schedule");
    }
  }

  async function handleSavePlatformSettings(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/v1/settings/platform", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationId: activeOrgId,
        ...(googleClientId ? { googleClientId } : {}),
        ...(googleClientSecret ? { googleClientSecret } : {}),
        ...(googleAdsDevToken ? { googleAdsDeveloperToken: googleAdsDevToken } : {}),
      }),
    });
    const json = await res.json();
    if (json.success) {
      setGoogleClientId("");
      setGoogleClientSecret("");
      setGoogleAdsDevToken("");
      setFeedback("Encrypted platform settings saved to PostgreSQL.");
      void loadOrgData(activeOrgId);
    } else {
      setFeedback(json.error?.message ?? "Failed to save settings");
    }
  }

  async function handleSignOut() {
    await signOut();
    router.push("/login");
    router.refresh();
  }

  const activeOrg = organizations.find((o) => o.id === activeOrgId);
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "websites", label: "Websites" },
    { key: "integrations", label: "Integrations" },
    { key: "reports", label: "Reports & Preview" },
    { key: "schedules", label: "Schedules" },
    { key: "settings", label: "Platform Settings" },
  ];

  return (
    <div className="min-h-screen bg-[#f5f2eb]">
      <header className="bg-[#0d1821] text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-slate-400 uppercase">
              MarketingPulse
            </p>
            <p className="text-sm text-slate-200">
              {user.name} ({user.email})
            </p>
          </div>
          <div className="flex items-center gap-3">
            {organizations.length > 0 && (
              <select
                value={activeOrgId}
                onChange={(e) => setActiveOrgId(e.target.value)}
                className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-1.5 text-xs text-white"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.role})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {feedback && (
          <div className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-800 shadow-xs">
            {feedback}
          </div>
        )}

        {!activeOrg ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Create your first Organization</h2>
            <p className="mt-1 text-sm text-slate-500">
              An organization holds your agency Google connection, client websites, and reports.
            </p>
            <form onSubmit={handleCreateOrg} className="mt-4 flex gap-3">
              <input
                type="text"
                required
                minLength={2}
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g. Advait Labs"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Create organization
              </button>
            </form>
          </section>
        ) : (
          <>
            <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
                    activeTab === tab.key
                      ? "bg-[#0d1821] text-white"
                      : "bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>

            {activeTab === "websites" && (
              <div className="space-y-6">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <h2 className="text-lg font-semibold text-slate-900">
                    Websites — {activeOrg.name}
                  </h2>
                  <form onSubmit={handleCreateWebsite} className="mt-4 grid gap-3 sm:grid-cols-5">
                    <input
                      type="text"
                      required
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                      placeholder="Client / Website name"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      value={siteDomain}
                      onChange={(e) => setSiteDomain(e.target.value)}
                      placeholder="advaitlabs.com"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      value={siteTimezone}
                      onChange={(e) => setSiteTimezone(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      maxLength={3}
                      value={siteCurrency}
                      onChange={(e) => setSiteCurrency(e.target.value.toUpperCase())}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Add website
                    </button>
                  </form>

                  <div className="mt-6 divide-y divide-slate-100">
                    {websites.length === 0 ? (
                      <p className="py-4 text-sm text-slate-500">No websites added yet.</p>
                    ) : (
                      websites.map((site) => (
                        <div key={site.id} className="flex items-center justify-between py-3">
                          <div>
                            <p className="font-medium text-slate-900">{site.name}</p>
                            <p className="text-xs text-slate-500">{site.domain}</p>
                          </div>
                          <div className="flex gap-2 text-xs text-slate-600">
                            <span className="rounded bg-slate-100 px-2 py-1">{site.timezone}</span>
                            <span className="rounded bg-slate-100 px-2 py-1">
                              {site.reportingCurrency}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            )}

            {activeTab === "integrations" && (
              <div className="space-y-6">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900">
                        Single Agency Google Account
                      </h2>
                      <p className="text-sm text-slate-500">
                        Automatically synced from your Google sign-in. One login gives access to
                        GA4, Search Console, Google Ads, Business Profile, and Gmail Send.
                      </p>
                    </div>
                    <a
                      href={`/api/v1/integrations/google/connect?organizationId=${encodeURIComponent(activeOrgId)}`}
                      className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      {connections.length > 0 ? "Re-authorize Google" : "Connect Google Account"}
                    </a>
                  </div>

                  {!settingsStatus?.googleOAuthConfigured && (
                    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                      Configure your Google OAuth Client ID &amp; Secret once in the{" "}
                      <button
                        type="button"
                        onClick={() => setActiveTab("settings")}
                        className="font-semibold underline"
                      >
                        Platform Settings
                      </button>{" "}
                      tab first (stored encrypted in PostgreSQL — no GCP keys needed in `.env`).
                    </div>
                  )}

                  <div className="mt-6 space-y-4">
                    {connections.map((conn) => (
                      <div key={conn.id} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-slate-900">
                              {conn.accountEmail ?? "Connected Google Account"}
                            </p>
                            <p className="text-xs text-slate-500">
                              Status: <span className="font-medium">{conn.status}</span> •{" "}
                              {conn.grantedScopes.length} scopes • Gmail Send:{" "}
                              <span
                                className={
                                  conn.grantedScopes.includes(
                                    "https://www.googleapis.com/auth/gmail.send",
                                  )
                                    ? "font-medium text-emerald-700"
                                    : "font-medium text-amber-700"
                                }
                              >
                                {conn.grantedScopes.includes(
                                  "https://www.googleapis.com/auth/gmail.send",
                                )
                                  ? "Enabled"
                                  : "Not granted (click Connect Google Account once to add)"}
                              </span>
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={discoverProvider}
                              onChange={(e) =>
                                setDiscoverProvider(
                                  e.target.value as
                                    "GA4" | "GSC" | "GOOGLE_ADS" | "GOOGLE_BUSINESS",
                                )
                              }
                              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                            >
                              <option value="GSC">Search Console</option>
                              <option value="GA4">Google Analytics 4</option>
                              <option value="GOOGLE_ADS">Google Ads</option>
                              <option value="GOOGLE_BUSINESS">Business Profile</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => void handleDiscoverResources(conn.id)}
                              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                            >
                              Discover resources
                            </button>
                          </div>
                        </div>

                        {discoveredResources.length > 0 && (
                          <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                            {discoverProvider === "GOOGLE_ADS" &&
                              discoveredResources.every((r) =>
                                r.name.startsWith("Google Ads Customer "),
                              ) && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  Google Ads returned customer IDs without names because your
                                  Developer Token / GCP project currently has{" "}
                                  <strong>Test Account</strong> access only (403 on live accounts).
                                  Apply for <strong>Explorer or Basic Access</strong> in Google Ads
                                  API Center (or use an already-approved OAuth Client + Developer
                                  Token) to load account names and campaign metrics.
                                </div>
                              )}
                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-slate-600">Attach to website:</span>
                              <select
                                value={selectedWebsiteForResource}
                                onChange={(e) => setSelectedWebsiteForResource(e.target.value)}
                                className="rounded border border-slate-300 px-2 py-1"
                              >
                                {websites.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {w.name} ({w.domain})
                                  </option>
                                ))}
                              </select>
                            </div>
                            {discoveredResources.map((res) => (
                              <div
                                key={res.externalId}
                                className="flex items-center justify-between rounded bg-slate-50 px-3 py-2 text-xs"
                              >
                                <div>
                                  <p className="font-medium text-slate-900">{res.name}</p>
                                  <p className="font-mono text-slate-500">{res.externalId}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleAttachResource(conn.id, res)}
                                  className="rounded bg-[#0d1821] px-3 py-1 text-white"
                                >
                                  Attach
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <h3 className="text-base font-semibold text-slate-900">
                    Attached Website Integrations
                  </h3>
                  <div className="mt-4 divide-y divide-slate-100">
                    {integrations.length === 0 ? (
                      <p className="py-3 text-sm text-slate-500">
                        No provider resources attached to websites yet.
                      </p>
                    ) : (
                      integrations.map((intg) => (
                        <div key={intg.id} className="flex items-center justify-between py-3">
                          <div>
                            <p className="text-sm font-medium text-slate-900">
                              {intg.website.name} — {intg.provider}
                            </p>
                            <p className="text-xs text-slate-500">
                              {intg.resources.map((r) => r.name).join(", ") || "No resource"} •{" "}
                              {intg.status}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            )}

            {activeTab === "reports" && (
              <div className="space-y-6">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <h2 className="text-lg font-semibold text-slate-900">Generate Manual Report</h2>
                  <p className="text-sm text-slate-500">
                    Collects a 3-month trend + MoM KPI deltas from all connected providers for the
                    previous completed month.
                  </p>
                  <form onSubmit={handleGenerateReport} className="mt-4 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-4">
                      <select
                        value={reportWebsiteId}
                        onChange={(e) => setReportWebsiteId(e.target.value)}
                        required
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="">Select website</option>
                        {websites.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.domain})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={siteHealthScore}
                        onChange={(e) => setSiteHealthScore(e.target.value)}
                        placeholder="Site Health % (optional)"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <input
                        type="number"
                        min={-100}
                        max={100}
                        value={siteHealthDelta}
                        onChange={(e) => setSiteHealthDelta(e.target.value)}
                        placeholder="Health Δ pts (optional)"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                      >
                        Generate Report
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={workCompleted}
                      onChange={(e) => setWorkCompleted(e.target.value)}
                      placeholder="Optional work summary completed tasks (one per line)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </form>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-slate-900">Report History</h3>
                    <button
                      type="button"
                      onClick={() => void loadOrgData(activeOrgId)}
                      className="rounded-lg border border-slate-300 px-3 py-1 text-xs"
                    >
                      Refresh
                    </button>
                  </div>

                  {shareUrl && (
                    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                      Client Share Link:{" "}
                      <a href={shareUrl} target="_blank" rel="noreferrer" className="underline">
                        {shareUrl}
                      </a>
                    </div>
                  )}

                  <div className="mt-4 divide-y divide-slate-100">
                    {reports.length === 0 ? (
                      <p className="py-4 text-sm text-slate-500">No report runs yet.</p>
                    ) : (
                      reports.map((run) => (
                        <div key={run.id} className="space-y-2 py-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="font-medium text-slate-900">
                                {run.website.name} — {run.periodStart.slice(0, 10)} to{" "}
                                {run.periodEnd.slice(0, 10)}
                              </p>
                              <p className="text-xs text-slate-500">
                                Status: <span className="font-semibold">{run.status}</span> • Tasks:{" "}
                                {run.tasks.map((t) => `${t.provider}:${t.status}`).join(", ") ||
                                  "none"}
                              </p>
                              {run.deliveries.length > 0 && (
                                <p className="mt-0.5 text-xs text-slate-600">
                                  Deliveries:{" "}
                                  {run.deliveries
                                    .map(
                                      (d) =>
                                        `${d.recipient} (${d.status}${d.error ? ` — ${d.error}` : ""})`,
                                    )
                                    .join(", ")}
                                </p>
                              )}
                            </div>
                            {run.report && (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewRunId(previewRunId === run.id ? null : run.id)
                                  }
                                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
                                >
                                  {previewRunId === run.id ? "Hide Preview" : "Preview HTML"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCreateShareLink(run.id)}
                                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
                                >
                                  Share Link
                                </button>
                              </div>
                            )}
                          </div>

                          {previewRunId === run.id && (
                            <div className="space-y-3 pt-2">
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={sendRecipients}
                                  onChange={(e) => setSendRecipients(e.target.value)}
                                  placeholder="client@example.com, team@agency.com"
                                  className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSendReport(run.id)}
                                  className="rounded-lg bg-[#0d1821] px-4 py-1.5 text-xs font-medium text-white"
                                >
                                  Send Email
                                </button>
                              </div>
                              <iframe
                                title="Report HTML Preview"
                                src={`/api/v1/reports/${run.id}/html?organizationId=${encodeURIComponent(activeOrgId)}`}
                                className="h-[680px] w-full rounded-xl border border-slate-200 bg-[#f5f2eb]"
                              />
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            )}

            {activeTab === "schedules" && (
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <h2 className="text-lg font-semibold text-slate-900">Automated Schedules</h2>
                <form onSubmit={handleCreateSchedule} className="mt-4 grid gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    value={schedName}
                    onChange={(e) => setSchedName(e.target.value)}
                    placeholder="Schedule name"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    value={schedWebsiteId}
                    onChange={(e) => setSchedWebsiteId(e.target.value)}
                    required
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Select website</option>
                    {websites.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={schedRecipients}
                    onChange={(e) => setSchedRecipients(e.target.value)}
                    placeholder="client@domain.com, ceo@domain.com"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white"
                  >
                    Create Monthly Schedule
                  </button>
                </form>
                <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={schedAllowPartial}
                    onChange={(e) => setSchedAllowPartial(e.target.checked)}
                  />
                  Allow automatic delivery when one provider fails (partial report with warnings)
                </label>

                <div className="mt-6 divide-y divide-slate-100">
                  {schedules.length === 0 ? (
                    <p className="py-4 text-sm text-slate-500">No schedules configured yet.</p>
                  ) : (
                    schedules.map((s) => (
                      <div key={s.id} className="flex items-center justify-between py-3 text-sm">
                        <div>
                          <p className="font-medium text-slate-900">
                            {s.name} — {s.website.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {s.frequency} ({s.timezone}) • Recipients: {s.recipients.join(", ")} •
                            Next run: {s.nextRunAt ? s.nextRunAt.slice(0, 10) : "—"}
                          </p>
                        </div>
                        <span
                          className={`rounded px-2 py-1 text-xs font-medium ${
                            s.enabled
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {s.enabled ? "Active" : "Paused"}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}

            {activeTab === "settings" && (
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <h2 className="text-lg font-semibold text-slate-900">Platform Settings</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` directly in `.env` (or
                  save optional encrypted overrides here).
                </p>

                {settingsStatus && (
                  <div className="mt-4 rounded-lg bg-slate-50 p-4 text-xs text-slate-700">
                    <p>
                      <strong>Authorized Redirect URI (paste in Google Cloud Console):</strong>{" "}
                      <code className="rounded bg-white px-2 py-0.5 font-mono">
                        {settingsStatus.oauthRedirectUri}
                      </code>
                    </p>
                    <p className="mt-2">
                      Google OAuth Client:{" "}
                      <strong>
                        {settingsStatus.googleOAuthConfigured ? "Configured" : "Not configured"}
                      </strong>{" "}
                      • Google Ads Developer Token:{" "}
                      <strong>
                        {settingsStatus.googleAdsDeveloperTokenConfigured
                          ? "Configured"
                          : "Optional (needed for Google Ads)"}
                      </strong>
                    </p>
                  </div>
                )}

                <form onSubmit={handleSavePlatformSettings} className="mt-5 max-w-xl space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Google OAuth Client ID
                    </label>
                    <input
                      type="text"
                      value={googleClientId}
                      onChange={(e) => setGoogleClientId(e.target.value)}
                      placeholder="1234567890-abc.apps.googleusercontent.com"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Google OAuth Client Secret
                    </label>
                    <input
                      type="password"
                      value={googleClientSecret}
                      onChange={(e) => setGoogleClientSecret(e.target.value)}
                      placeholder="GOCSPX-..."
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Google Ads Developer Token (optional, required only for Google Ads)
                    </label>
                    <input
                      type="password"
                      value={googleAdsDevToken}
                      onChange={(e) => setGoogleAdsDevToken(e.target.value)}
                      placeholder="Your MCC Developer Token"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                  >
                    Save encrypted settings
                  </button>
                </form>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
