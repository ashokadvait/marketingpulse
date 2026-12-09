import { describe, expect, it } from "vitest";
import { buildReportViewModel } from "@marketingpulse/domain";
import { parseResendWebhookEvent } from "../provider";
import { renderReportEmail } from "../render-report";

describe("renderReportEmail", () => {
  it("renders branded email-safe HTML and escapes XSS safely", () => {
    const vm = buildReportViewModel({
      organizationName: "Advait Labs",
      websiteName: 'Advait <script>alert("xss")</script>',
      websiteDomain: "advaitlabs.com",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      snapshots: [],
      tasks: [{ provider: "GSC", status: "SUCCEEDED" }],
    });

    const rendered = renderReportEmail(vm);
    expect(rendered.subject).toContain("November 2026");
    expect(rendered.html).toContain("ADVAIT LABS");
    expect(rendered.html).toContain("Website Performance Report");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.text).toContain("ADVAIT LABS");
    expect(rendered.contentHash).toHaveLength(64);
  });
});

describe("parseResendWebhookEvent", () => {
  it("maps Resend delivery webhook payloads", () => {
    const evt = parseResendWebhookEvent({
      type: "email.delivered",
      created_at: "2026-12-08T10:00:00.000Z",
      data: { email_id: "re_12345" },
    });
    expect(evt).toEqual({
      providerMessageId: "re_12345",
      status: "DELIVERED",
      occurredAt: new Date("2026-12-08T10:00:00.000Z"),
    });
  });
});

