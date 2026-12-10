"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { signIn, signOut } from "@/lib/auth-client";

type ProviderKey = "GSC" | "GA4" | "GOOGLE_ADS" | "GOOGLE_BUSINESS";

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
  provider: ProviderKey;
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

const PROVIDER_LABELS: Record<ProviderKey, string> = {
  GSC: "Search Console",
  GA4: "Google Analytics 4",
  GOOGLE_ADS: "Google Ads",
  GOOGLE_BUSINESS: "Business Profile",
};

const PROVIDER_ORDER: ProviderKey[] = ["GSC", "GA4", "GOOGLE_ADS", "GOOGLE_BUSINESS"];

function statusBadgeClass(status: string): string {
  switch (status) {
    case "CONNECTED":
    case "READY":
    case "SENT":
    case "SUCCEEDED":
    case "DELIVERED":
    case "SUBMITTED":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "PARTIAL":
    case "COLLECTING":
    case "PROCESSING":
    case "GENERATING":
    case "SENDING":
    case "QUEUED":
    case "PENDING":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "FAILED":
    case "ERROR":
    case "REAUTH_REQUIRED":
    case "BOUNCED":
      return "bg-red-50 text-red-700 border-red-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

export function DashboardClient({ user, initialOrganizations }: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>("websites");
  const [organizations, setOrganizations] = useState<OrgSummary[]>(initialOrganizations);
  const [activeOrgId, setActiveOrgId] = useState<string>(initialOrganizations[0]?.id ?? "");
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);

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
  const [discoverProvider, setDiscoverProvider] = useState<ProviderKey>("GSC");
  const [discoveredResources, setDiscoveredResources] = useState<DiscoveredResourceItem[]>([]);
  const [resourceFilter, setResourceFilter] = useState("");
  const [discovering, setDiscovering] = useState(false);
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

  // Platform Settings
  const [settingsStatus, setSettingsStatus] = useState<PlatformSettingsStatus | null>(null);
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleClientSecret, setGoogleClientSecret] = useState("");
  const [googleAdsDevToken, setGoogleAdsDevToken] = useState("");

  const showOk = (text: string) => setNotice({ type: "ok", text });
  const showErr = (text: string) => setNotice({ type: "error", text });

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
      showOk(
        `Google account${account ? ` (${account})` : ""} connected with analytics & Gmail send permissions.`,
      );
    } else if (params.get("error")) {
      showErr(`Google OAuth error: ${params.get("error")}`);
    }
  }, []);

  useEffect(() => {
    if (activeOrgId) {
      void loadOrgData(activeOrgId);
    }
  }, [activeOrgId, loadOrgData]);

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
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
      showOk(`Organization "${created.name}" created.`);
    } else {
      showErr(json.error?.message ?? "Failed to create organization");
    }
  }

  async function handleCreateWebsite(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrgId) return;
    setNotice(null);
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
      showOk(`Added website "${json.data.website.domain}".`);
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to add website");
    }
  }

  async function handleDeleteWebsite(websiteId: string, name: string) {
    const res = await fetch(
      `/api/v1/websites/${websiteId}?organizationId=${encodeURIComponent(activeOrgId)}`,
      { method: "DELETE" },
    );
    const json = await res.json();
    if (json.success) {
      showOk(`Removed website "${name}".`);
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to remove website");
    }
  }

  async function handleDiscoverResources(connectionId: string) {
    setNotice(null);
    setDiscovering(true);
    setDiscoveredResources([]);
    setResourceFilter("");
    try {
      const res = await fetch(
        `/api/v1/integrations/${connectionId}/resources?organizationId=${encodeURIComponent(activeOrgId)}&provider=${discoverProvider}`,
      );
      const json = await res.json();
      if (json.success) {
        const items = json.data.resources as DiscoveredResourceItem[];
        setDiscoveredResources(items);
        showOk(`Found ${items.length} ${PROVIDER_LABELS[discoverProvider]} properties.`);
      } else {
        showErr(json.error?.message ?? "Failed to discover properties");
      }
    } finally {
      setDiscovering(false);
    }
  }

  async function handleAttachResource(connectionId: string, resource: DiscoveredResourceItem) {
    if (!selectedWebsiteForResource) {
      showErr("Create and select a website first.");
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
      showOk(`Linked "${resource.name}" (${PROVIDER_LABELS[discoverProvider]}).`);
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to link property");
    }
  }

  async function handleDetachResource(integrationId: string, resourceId: string, label: string) {
    const res = await fetch(
      `/api/v1/integrations/${integrationId}/resources?organizationId=${encodeURIComponent(activeOrgId)}&resourceId=${encodeURIComponent(resourceId)}`,
      { method: "DELETE" },
    );
    const json = await res.json();
    if (json.success) {
      showOk(`Unlinked "${label}".`);
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to unlink property");
    }
  }

  async function handleTestIntegration(integrationId: string) {
    setNotice(null);
    const res = await fetch(
      `/api/v1/integrations/${integrationId}/test?organizationId=${encodeURIComponent(activeOrgId)}`,
      { method: "POST" },
    );
    const json = await res.json();
    if (json.success) {
      showOk("Connection test succeeded.");
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Connection test failed");
      void loadOrgData(activeOrgId);
    }
  }

  async function handleGenerateReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportWebsiteId) return;
    setNotice(null);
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
      showOk(`Report queued (${json.data.reportRunId}). Click Refresh in a moment.`);
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to generate report");
    }
  }

  async function handleSendReport(runId: string) {
    const recipients = sendRecipients
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      showErr("Enter at least one recipient email address.");
      return;
    }
    const res = await fetch(`/api/v1/reports/${runId}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId: activeOrgId, recipients }),
    });
    const json = await res.json();
    if (json.success) {
      showOk(`Sending report to ${recipients.join(", ")}...`);
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to queue email");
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
      showOk("Created 30-day client share link.");
    } else {
      showErr(json.error?.message ?? "Failed to create share link");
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
      showOk("Monthly schedule created.");
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to create schedule");
    }
  }

  async function handleToggleSchedule(schedule: ScheduleItem) {
    const res = await fetch(`/api/v1/schedules/${schedule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId: activeOrgId, enabled: !schedule.enabled }),
    });
    const json = await res.json();
    if (json.success) {
      showOk(`${schedule.name} ${!schedule.enabled ? "resumed" : "paused"}.`);
      void loadOrgData(activeOrgId);
    }
  }

  async function handleRunScheduleNow(schedule: ScheduleItem) {
    const res = await fetch(
      `/api/v1/schedules/${schedule.id}/run?organizationId=${encodeURIComponent(activeOrgId)}`,
      { method: "POST" },
    );
    const json = await res.json();
    if (json.success) {
      showOk(`Triggered "${schedule.name}" now.`);
      setActiveTab("reports");
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to trigger schedule");
    }
  }

  async function handleSavePlatformSettings(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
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
      showOk("Encrypted settings saved.");
      void loadOrgData(activeOrgId);
    } else {
      showErr(json.error?.message ?? "Failed to save settings");
    }
  }

  async function handleSignOut() {
    await signOut();
    router.push("/login");
    router.refresh();
  }

  const activeOrg = organizations.find((o) => o.id === activeOrgId);
  const primaryConn = connections[0];
  const attachedExternalIds = new Set(
    integrations
      .filter((i) => i.website.id === selectedWebsiteForResource && i.provider === discoverProvider)
      .flatMap((i) => i.resources.map((r) => r.externalId)),
  );
  const filteredResources = discoveredResources.filter((r) => {
    if (!resourceFilter.trim()) return true;
    const q = resourceFilter.toLowerCase();
    return r.name.toLowerCase().includes(q) || r.externalId.toLowerCase().includes(q);
  });

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: "websites", label: "Websites", count: websites.length },
    { key: "integrations", label: "Integrations", count: integrations.length },
    { key: "reports", label: "Reports", count: reports.length },
    { key: "schedules", label: "Schedules", count: schedules.length },
    { key: "settings", label: "Settings" },
  ];

  return (
    <div className="min-h-screen bg-[#f6f4ef] text-slate-900">
      <header className="border-b border-slate-800 bg-[#0d1821] text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-xs font-bold">
              MP
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight">MarketingPulse</p>
              <p className="text-xs text-slate-400">{user.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {organizations.length > 0 && (
              <select
                value={activeOrgId}
                onChange={(e) => setActiveOrgId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {notice && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
              notice.type === "error"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-900"
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="ml-4 text-xs opacity-60 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {!activeOrg ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Create your Organization</h2>
            <p className="mt-1 text-sm text-slate-500">
              An organization groups your agency Google account, client websites, and reports.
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
            <nav className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
                    activeTab === tab.key
                      ? "bg-[#0d1821] text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none ${
                        activeTab === tab.key
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </nav>

            {activeTab === "websites" && (
              <div className="space-y-5">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <h2 className="text-base font-semibold text-slate-900">Add a Client Website</h2>
                  <form onSubmit={handleCreateWebsite} className="mt-4 grid gap-3 sm:grid-cols-5">
                    <input
                      type="text"
                      required
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                      placeholder="Client name"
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
                      Add Website
                    </button>
                  </form>
                </section>

                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <div className="border-b border-slate-100 px-6 py-4">
                    <h3 className="text-base font-semibold text-slate-900">
                      Websites — {activeOrg.name}
                    </h3>
                  </div>
                  {websites.length === 0 ? (
                    <p className="px-6 py-8 text-center text-sm text-slate-500">
                      No websites yet. Add your first client domain above.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {websites.map((site) => {
                        const siteIntegrations = integrations.filter(
                          (i) => i.website.id === site.id,
                        );
                        return (
                          <div
                            key={site.id}
                            className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                          >
                            <div>
                              <p className="font-semibold text-slate-900">{site.name}</p>
                              <p className="text-xs text-slate-500">
                                {site.domain} • {site.timezone} • {site.reportingCurrency}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                                {siteIntegrations.length} source
                                {siteIntegrations.length === 1 ? "" : "s"}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedWebsiteForResource(site.id);
                                  setActiveTab("integrations");
                                }}
                                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Sources
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReportWebsiteId(site.id);
                                  setActiveTab("reports");
                                }}
                                className="rounded-lg bg-[#0d1821] px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                              >
                                Reports
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteWebsite(site.id, site.name)}
                                className="rounded-lg px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === "integrations" && (
              <div className="space-y-6">
                {/* 1. Single Agency Google Account */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h2 className="text-base font-semibold text-slate-900">
                          Google Account Connection
                        </h2>
                        {primaryConn && (
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusBadgeClass(primaryConn.status)}`}
                          >
                            {primaryConn.status}
                          </span>
                        )}
                      </div>
                      {primaryConn ? (
                        <p className="mt-1 text-xs text-slate-500">
                          Signed in as{" "}
                          <strong className="text-slate-800">
                            {primaryConn.accountEmail ?? user.email}
                          </strong>{" "}
                          • Gmail Send:{" "}
                          <strong
                            className={
                              primaryConn.grantedScopes.includes(
                                "https://www.googleapis.com/auth/gmail.send",
                              )
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }
                          >
                            {primaryConn.grantedScopes.includes(
                              "https://www.googleapis.com/auth/gmail.send",
                            )
                              ? "Enabled"
                              : "Not granted yet"}
                          </strong>
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-slate-500">
                          Connect your agency Google account once to access all analytics &amp;
                          Gmail sending.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void signIn.social({
                          provider: "google",
                          callbackURL: "/dashboard?tab=integrations&connected=1",
                        })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      {primaryConn ? "Re-authorize Google" : "Connect Google Account"}
                    </button>
                  </div>

                  {/* Link new property bar */}
                  {primaryConn && (
                    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <p className="text-xs font-semibold text-slate-700">
                        Link a Google Property to a Website
                      </p>
                      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                        <select
                          value={selectedWebsiteForResource}
                          onChange={(e) => setSelectedWebsiteForResource(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          {websites.length === 0 && <option value="">No websites yet</option>}
                          {websites.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} ({w.domain})
                            </option>
                          ))}
                        </select>
                        <select
                          value={discoverProvider}
                          onChange={(e) => {
                            setDiscoverProvider(e.target.value as ProviderKey);
                            setDiscoveredResources([]);
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          {PROVIDER_ORDER.map((p) => (
                            <option key={p} value={p}>
                              {PROVIDER_LABELS[p]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={discovering}
                          onClick={() => void handleDiscoverResources(primaryConn.id)}
                          className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {discovering ? "Loading..." : "Find Properties"}
                        </button>
                      </div>

                      {discoveredResources.length > 0 && (
                        <div className="mt-4 space-y-2.5">
                          {discoverProvider === "GOOGLE_ADS" &&
                            discoveredResources.every((r) =>
                              r.name.startsWith("Google Ads Customer "),
                            ) && (
                              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                Google Ads currently shows IDs only because this Developer Token /
                                GCP project has <strong>Test Account</strong> access. Apply for{" "}
                                <strong>Explorer or Basic Access</strong> in Google Ads API Center
                                to load account names and metrics.
                              </div>
                            )}

                          {discoveredResources.length > 5 && (
                            <input
                              type="text"
                              value={resourceFilter}
                              onChange={(e) => setResourceFilter(e.target.value)}
                              placeholder="Filter properties by name or ID..."
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                            />
                          )}

                          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                            {filteredResources.map((res) => {
                              const alreadyLinked = attachedExternalIds.has(res.externalId);
                              return (
                                <div
                                  key={res.externalId}
                                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-slate-900">
                                      {res.name}
                                    </p>
                                    <p className="truncate font-mono text-[11px] text-slate-500">
                                      {res.externalId}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={alreadyLinked}
                                    onClick={() => void handleAttachResource(primaryConn.id, res)}
                                    className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium ${
                                      alreadyLinked
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-[#0d1821] text-white hover:bg-slate-800"
                                    }`}
                                  >
                                    {alreadyLinked ? "Linked ✓" : "Link"}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* 2. Connected Integrations grouped cleanly by Website */}
                <section className="space-y-4">
                  <h3 className="text-sm font-semibold tracking-wide text-slate-600 uppercase">
                    Connected Sources by Website
                  </h3>

                  {websites.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                      Add a website first to link data sources.
                    </div>
                  ) : (
                    websites.map((site) => {
                      const siteIntegrations = integrations.filter((i) => i.website.id === site.id);

                      return (
                        <div
                          key={site.id}
                          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                        >
                          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-6 py-3.5">
                            <div>
                              <h4 className="font-semibold text-slate-900">{site.name}</h4>
                              <p className="text-xs text-slate-500">{site.domain}</p>
                            </div>
                            <span className="text-xs text-slate-500">
                              {siteIntegrations.length} of 4 sources linked
                            </span>
                          </div>

                          <div className="divide-y divide-slate-100">
                            {PROVIDER_ORDER.map((provider) => {
                              const intg = siteIntegrations.find((i) => i.provider === provider);
                              return (
                                <div
                                  key={provider}
                                  className="flex flex-wrap items-center justify-between gap-3 px-6 py-3"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className="text-sm font-medium text-slate-900">
                                        {PROVIDER_LABELS[provider]}
                                      </span>
                                      <span
                                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                          intg
                                            ? statusBadgeClass(intg.status)
                                            : "border-slate-200 bg-slate-50 text-slate-500"
                                        }`}
                                      >
                                        {intg ? intg.status : "Not linked"}
                                      </span>
                                    </div>

                                    {intg && intg.resources.length > 0 && (
                                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                                        {intg.resources.map((r) => (
                                          <span
                                            key={r.id}
                                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700"
                                          >
                                            <span>{r.name}</span>
                                            <button
                                              type="button"
                                              title={`Unlink ${r.name}`}
                                              onClick={() =>
                                                void handleDetachResource(intg.id, r.id, r.name)
                                              }
                                              className="text-slate-400 hover:text-red-600"
                                            >
                                              ×
                                            </button>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  {intg && (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => void handleTestIntegration(intg.id)}
                                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        Test
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </section>
              </div>
            )}

            {activeTab === "reports" && (
              <div className="space-y-6">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <h2 className="text-base font-semibold text-slate-900">Generate Report</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Fetches the previous completed month + 3-month trend from linked sources.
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

                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                    <h3 className="text-base font-semibold text-slate-900">Report History</h3>
                    <button
                      type="button"
                      onClick={() => void loadOrgData(activeOrgId)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                    >
                      Refresh
                    </button>
                  </div>

                  {shareUrl && (
                    <div className="border-b border-emerald-200 bg-emerald-50 px-6 py-3 text-xs text-emerald-900">
                      Share Link:{" "}
                      <a href={shareUrl} target="_blank" rel="noreferrer" className="underline">
                        {shareUrl}
                      </a>
                    </div>
                  )}

                  {reports.length === 0 ? (
                    <p className="px-6 py-8 text-center text-sm text-slate-500">
                      No report runs yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {reports.map((run) => (
                        <div key={run.id} className="space-y-3 px-6 py-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-2.5">
                                <p className="font-semibold text-slate-900">{run.website.name}</p>
                                <span className="text-xs text-slate-500">
                                  {run.periodStart.slice(0, 10)} → {run.periodEnd.slice(0, 10)}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(run.status)}`}
                                >
                                  {run.status}
                                </span>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {run.tasks.map((t) => (
                                  <span
                                    key={t.id}
                                    title={t.error ?? undefined}
                                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(t.status)}`}
                                  >
                                    {PROVIDER_LABELS[t.provider as ProviderKey] ?? t.provider}:{" "}
                                    {t.status === "SUCCEEDED" ? "✓" : t.status}
                                  </span>
                                ))}
                              </div>

                              {run.deliveries.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {run.deliveries.map((d) => (
                                    <span
                                      key={d.id}
                                      title={d.error ?? undefined}
                                      className={`rounded border px-2 py-0.5 text-[11px] ${statusBadgeClass(d.status)}`}
                                    >
                                      {d.recipient} • {d.status}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            {run.report && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewRunId(previewRunId === run.id ? null : run.id)
                                  }
                                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                                >
                                  {previewRunId === run.id ? "Close Preview" : "Preview"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCreateShareLink(run.id)}
                                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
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
                                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSendReport(run.id)}
                                  className="rounded-lg bg-[#0d1821] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                                >
                                  Send Email
                                </button>
                              </div>
                              <iframe
                                title="Report HTML Preview"
                                src={`/api/v1/reports/${run.id}/html?organizationId=${encodeURIComponent(activeOrgId)}`}
                                className="h-[680px] w-full rounded-xl border border-slate-200 bg-[#f6f4ef]"
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === "schedules" && (
              <div className="space-y-5">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <h2 className="text-base font-semibold text-slate-900">
                    Create Monthly Schedule
                  </h2>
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
                      className="rounded-lg bg-[#0d1821] px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Create Schedule
                    </button>
                  </form>
                  <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={schedAllowPartial}
                      onChange={(e) => setSchedAllowPartial(e.target.checked)}
                    />
                    Allow automatic delivery if one provider fails (partial report with warnings)
                  </label>
                </section>

                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <div className="border-b border-slate-100 px-6 py-4">
                    <h3 className="text-base font-semibold text-slate-900">Configured Schedules</h3>
                  </div>
                  {schedules.length === 0 ? (
                    <p className="px-6 py-8 text-center text-sm text-slate-500">
                      No schedules configured yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {schedules.map((s) => (
                        <div
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-medium text-slate-900">
                                {s.name} — {s.website.name}
                              </p>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  s.enabled
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : "border-slate-200 bg-slate-100 text-slate-600"
                                }`}
                              >
                                {s.enabled ? "Active" : "Paused"}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-500">
                              {s.frequency} ({s.timezone}) • {s.recipients.join(", ")} • Next run:{" "}
                              {s.nextRunAt ? s.nextRunAt.slice(0, 10) : "—"}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleSchedule(s)}
                              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                            >
                              {s.enabled ? "Pause" : "Resume"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRunScheduleNow(s)}
                              className="rounded-lg bg-[#0d1821] px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                            >
                              Run Now
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === "settings" && (
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <h2 className="text-base font-semibold text-slate-900">Platform Settings</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Google OAuth credentials can live directly in{" "}
                  <code className="rounded bg-slate-100 px-1">.env</code> (recommended) or be
                  overridden encrypted in PostgreSQL below.
                </p>

                {settingsStatus && (
                  <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-4 text-xs text-slate-700">
                    <p>
                      <strong>Google Sign-In Callback URI:</strong>{" "}
                      <code className="rounded bg-white px-2 py-0.5 font-mono">
                        {settingsStatus.oauthRedirectUri}
                      </code>
                    </p>
                    <p>
                      Google OAuth:{" "}
                      <strong>
                        {settingsStatus.googleOAuthConfigured ? "Configured ✓" : "Not configured"}
                      </strong>{" "}
                      • Google Ads Developer Token:{" "}
                      <strong>
                        {settingsStatus.googleAdsDeveloperTokenConfigured
                          ? "Configured ✓"
                          : "Optional"}
                      </strong>
                    </p>
                  </div>
                )}

                <form onSubmit={handleSavePlatformSettings} className="mt-5 max-w-xl space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Google OAuth Client ID (optional override)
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
                    <label className="block text-xs font-medium text-slate-700">
                      Google OAuth Client Secret (optional override)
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
                    <label className="block text-xs font-medium text-slate-700">
                      Google Ads Developer Token (optional)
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
