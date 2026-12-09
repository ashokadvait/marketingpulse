import { createHash } from "node:crypto";
import type { ReportViewModel } from "@marketingpulse/domain";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderTable(headers: string[], rows: string[][]): string {
  const thCells = headers
    .map(
      (h, idx) =>
        `<th style="padding:10px 12px;text-align:${idx === 0 ? "left" : "right"};font-size:12px;font-weight:700;color:#1e293b;background-color:#f5f1e8;border-bottom:1px solid #e2ddd2;">${esc(h)}</th>`,
    )
    .join("");

  const trRows = rows
    .map(
      (cells) =>
        `<tr>${cells
          .map(
            (c, idx) =>
              `<td style="padding:10px 12px;text-align:${idx === 0 ? "left" : "right"};font-size:13px;color:#1e293b;border-bottom:1px solid #f1f5f9;">${esc(c)}</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:10px;">
    <thead><tr>${thCells}</tr></thead>
    <tbody>${trRows}</tbody>
  </table>`;
}

function renderSectionHeader(number: string, title: string, subtitle?: string): string {
  return `
    <div style="margin-top:28px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#0f172a;text-transform:uppercase;padding-bottom:6px;border-bottom:2px solid #0f172a;">
        ${esc(number)} &nbsp; ${esc(title)}
      </div>
      ${subtitle ? `<h3 style="margin:14px 0 6px 0;font-size:16px;font-weight:700;color:#0f172a;">${esc(subtitle)}</h3>` : ""}
    </div>
  `;
}

export type RenderedReport = {
  subject: string;
  html: string;
  text: string;
  contentHash: string;
};

export function renderReportEmail(vm: ReportViewModel): RenderedReport {
  const subject = `${vm.header.websiteName} | ${vm.header.title} | ${vm.header.periodLabel}`;

  const kpiCells = vm.kpiCards
    .map((card) => {
      const deltaColor =
        card.deltaDirection === "up"
          ? "#15803d"
          : card.deltaDirection === "down"
            ? "#b91c1c"
            : "#64748b";
      return `
        <td width="25%" valign="top" style="padding:4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:10px;background-color:#ffffff;">
            <tr>
              <td style="padding:14px 8px;text-align:center;">
                <div style="font-size:10px;font-weight:700;letter-spacing:0.06em;color:#475569;text-transform:uppercase;">${esc(card.label)}</div>
                <div style="margin-top:6px;font-size:22px;font-weight:800;color:#0f172a;">${esc(card.value)}</div>
                ${card.deltaLabel ? `<div style="margin-top:4px;font-size:12px;font-weight:600;color:${deltaColor};">${esc(card.deltaLabel)}</div>` : `<div style="margin-top:4px;font-size:11px;color:#94a3b8;">—</div>`}
              </td>
            </tr>
          </table>
        </td>
      `;
    })
    .join("");

  let sectionIndex = 1;
  const nextNum = () => String(sectionIndex++).padStart(2, "0");

  const sectionsHtml: string[] = [];

  // GSC Section
  if (vm.gsc.state !== "NOT_CONFIGURED") {
    const body =
      vm.gsc.state === "UNAVAILABLE"
        ? `<p style="font-size:13px;color:#b45309;margin-top:8px;">Google Search Console data was unavailable for this run.</p>`
        : renderTable(
            ["Month", "Clicks", "Impr.", "CTR", "Pos."],
            vm.gsc.monthlyRows.map((r) => [r.month, r.clicks, r.impressions, r.ctr, r.position]),
          ) +
          (vm.gsc.topQueries.length > 0
            ? `<h4 style="margin:18px 0 6px 0;font-size:13px;font-weight:700;color:#334155;">Top Search Queries</h4>` +
              renderTable(
                ["Query", "Clicks", "Impr.", "Pos."],
                vm.gsc.topQueries
                  .slice(0, 8)
                  .map((q) => [q.query, q.clicks, q.impressions, q.position]),
              )
            : "");
    sectionsHtml.push(
      renderSectionHeader(nextNum(), "GOOGLE SEARCH CONSOLE", "Clicks and Impressions") + body,
    );
  }

  // GA4 Section
  if (vm.ga4.state !== "NOT_CONFIGURED") {
    const body =
      vm.ga4.state === "UNAVAILABLE"
        ? `<p style="font-size:13px;color:#b45309;margin-top:8px;">Google Analytics 4 data was unavailable for this run.</p>`
        : renderTable(
            ["Month", "Sessions", "Users", "Engaged", "Eng. Rate", "Key Events"],
            vm.ga4.monthlyRows.map((r) => [
              r.month,
              r.sessions,
              r.users,
              r.engagedSessions,
              r.engagementRate,
              r.keyEvents,
            ]),
          ) +
          (vm.ga4.channels.length > 0
            ? `<h4 style="margin:18px 0 6px 0;font-size:13px;font-weight:700;color:#334155;">Traffic Channels</h4>` +
              renderTable(
                ["Channel", "Sessions", "Key Events"],
                vm.ga4.channels.map((c) => [c.channel, c.sessions, c.keyEvents]),
              )
            : "");
    sectionsHtml.push(
      renderSectionHeader(nextNum(), "GOOGLE ANALYTICS 4", "Sessions and Conversions") + body,
    );
  }

  // Google Ads Section
  if (vm.googleAds.state !== "NOT_CONFIGURED") {
    const body =
      vm.googleAds.state === "UNAVAILABLE"
        ? `<p style="font-size:13px;color:#b45309;margin-top:8px;">Google Ads data was unavailable for this run.</p>`
        : renderTable(
            ["Month", `Spend (${vm.googleAds.currency})`, "Clicks", "CPC", "Conv.", "ROAS"],
            vm.googleAds.monthlyRows.map((r) => [
              r.month,
              r.spend,
              r.clicks,
              r.cpc,
              r.conversions,
              r.roas,
            ]),
          );
    sectionsHtml.push(
      renderSectionHeader(nextNum(), "GOOGLE ADS", "Paid Campaign Performance") + body,
    );
  }

  // Google Business Profile Section
  if (vm.googleBusiness.state !== "NOT_CONFIGURED") {
    const body =
      vm.googleBusiness.state === "UNAVAILABLE"
        ? `<p style="font-size:13px;color:#b45309;margin-top:8px;">Google Business Profile data was unavailable for this run.</p>`
        : renderTable(
            ["Month", "Website Clicks", "Call Clicks", "Directions", "Impressions"],
            vm.googleBusiness.monthlyRows.map((r) => [
              r.month,
              r.websiteClicks,
              r.callClicks,
              r.directions,
              r.impressions,
            ]),
          );
    sectionsHtml.push(
      renderSectionHeader(nextNum(), "GOOGLE BUSINESS PROFILE", "Local Discovery and Actions") +
        body,
    );
  }

  // Manual Work Summary Section
  if (vm.workSummary) {
    const completedList = vm.workSummary.completed
      .map((item) => `<li style="margin-bottom:4px;">${esc(item)}</li>`)
      .join("");
    const nextList = vm.workSummary.nextActions
      .map((item) => `<li style="margin-bottom:4px;">${esc(item)}</li>`)
      .join("");
    sectionsHtml.push(
      renderSectionHeader(nextNum(), "WORK SUMMARY", "Completed Tasks & Next Actions") +
        (completedList
          ? `<p style="margin:10px 0 4px 0;font-size:13px;font-weight:700;color:#334155;">Completed</p><ul style="margin:0;padding-left:20px;font-size:13px;color:#334155;">${completedList}</ul>`
          : "") +
        (nextList
          ? `<p style="margin:12px 0 4px 0;font-size:13px;font-weight:700;color:#334155;">Next Actions</p><ul style="margin:0;padding-left:20px;font-size:13px;color:#334155;">${nextList}</ul>`
          : ""),
    );
  }

  const warningsHtml =
    vm.warnings.length > 0
      ? `<div style="margin-top:20px;padding:12px 14px;border-radius:8px;background-color:#fffbeb;border:1px solid #fde68a;font-size:12px;color:#92400e;">
          <strong>Data Warnings:</strong>
          <ul style="margin:6px 0 0 0;padding-left:18px;">${vm.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>
        </div>`
      : "";

  const notesHtml = `
    <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.6;">
      <strong style="color:#475569;">Data Notes &amp; Methodology</strong>
      <ul style="margin:6px 0 0 0;padding-left:16px;">
        ${vm.dataNotes.map((n) => `<li>${esc(n)}</li>`).join("")}
      </ul>
      ${
        vm.webReportUrl
          ? `<p style="margin-top:12px;"><a href="${esc(vm.webReportUrl)}" style="color:${esc(vm.header.accentColor)};font-weight:600;text-decoration:underline;">Open hosted web report</a></p>`
          : ""
      }
      <p style="margin-top:10px;color:#94a3b8;">Generated ${esc(vm.generatedAt.slice(0, 10))} • Calculation v${esc(vm.calculationVersion)}</p>
    </div>
  `;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f2eb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f2eb;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e6e1d6;">
          <tr>
            <td style="background-color:${esc(vm.header.primaryColor)};padding:32px 32px 28px 32px;color:#ffffff;">
              <div style="font-size:12px;font-weight:700;letter-spacing:0.18em;color:#cbd5e1;text-transform:uppercase;">${esc(vm.header.brandName)}</div>
              <h1 style="margin:12px 0 8px 0;font-size:26px;font-weight:800;line-height:1.2;color:#ffffff;">${esc(vm.header.title)}</h1>
              <div style="font-size:13px;color:#cbd5e1;">
                ${esc(vm.header.websiteName)} &nbsp;|&nbsp;
                <a href="https://${esc(vm.header.websiteDomain)}" style="color:#60a5fa;text-decoration:underline;">${esc(vm.header.websiteDomain)}</a>
              </div>
              <div style="margin-top:8px;font-size:14px;font-weight:700;color:#ffffff;">${esc(vm.header.periodLabel)}</div>
              ${vm.header.comparisonSubtitle ? `<div style="margin-top:4px;font-size:12px;color:#94a3b8;">${esc(vm.header.comparisonSubtitle)}</div>` : ""}
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px 32px 32px;">
              <p style="margin:0 0 12px 0;font-size:14px;color:#1e293b;">${esc(vm.greeting)}</p>
              <p style="margin:0 0 22px 0;font-size:14px;line-height:1.6;color:#334155;">${esc(vm.summaryText)}</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>${kpiCells}</tr>
              </table>
              <p style="margin:8px 0 0 0;text-align:center;font-size:11px;color:#64748b;">${esc(vm.header.momCaption)}</p>
              ${warningsHtml}
              ${sectionsHtml.join("")}
              ${notesHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `${vm.header.brandName} — ${vm.header.title}`,
    `${vm.header.websiteName} (${vm.header.websiteDomain}) | ${vm.header.periodLabel}`,
    vm.header.comparisonSubtitle,
    "",
    vm.greeting,
    vm.summaryText,
    "",
    "KPI Summary:",
    ...vm.kpiCards.map(
      (c) => `  - ${c.label}: ${c.value}${c.deltaLabel ? ` (${c.deltaLabel})` : ""}`,
    ),
    vm.header.momCaption,
    ...(vm.webReportUrl ? ["", `Hosted web report: ${vm.webReportUrl}`] : []),
  ];

  const text = textLines.filter((l) => l !== undefined).join("\n");
  const contentHash = createHash("sha256").update(html).digest("hex");

  return { subject, html, text, contentHash };
}
