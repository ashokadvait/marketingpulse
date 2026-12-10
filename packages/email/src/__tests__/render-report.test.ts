import { describe, expect, it } from "vitest";
import { buildReportViewModel } from "@marketingpulse/domain";
import { buildRawMimeEmail, createEmailProvider, parseResendWebhookEvent } from "../provider";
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

describe("GmailApiEmailProvider & MIME encoding", () => {
  it("builds valid base64url multipart MIME email with UTF-8 subject", () => {
    const raw = buildRawMimeEmail({
      from: '"Advait Labs" <tools@advaitlabs.com>',
      to: ["ashok@advaitlabs.com"],
      subject: "Advait | Website Performance Report — November 2026",
      html: "<h1>Report</h1>",
      text: "Report",
      idempotencyKey: "run_1:ashok@advaitlabs.com",
    });

    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    expect(decoded).toContain('From: "Advait Labs" <tools@advaitlabs.com>');
    expect(decoded).toContain("To: ashok@advaitlabs.com");
    expect(decoded).toContain("Subject: =?UTF-8?B?");
    expect(decoded).toContain("Content-Type: multipart/alternative;");
    expect(decoded).toContain(Buffer.from("<h1>Report</h1>", "utf8").toString("base64"));
  });

  it("creates Gmail provider when gmailAccessToken is supplied and rejects when missing", () => {
    const provider = createEmailProvider({
      provider: "gmail",
      gmailAccessToken: "ya29.test-access-token",
      gmailFromEmail: "tools@advaitlabs.com",
    });
    expect(provider.name).toBe("gmail");

    expect(() => createEmailProvider({ provider: "gmail" })).toThrow(/gmail/i);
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
