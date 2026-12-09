import { notFound } from "next/navigation";
import type { ReportViewModel } from "@marketingpulse/domain";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ token: string }>;
};

export default async function HostedReportPage({ params }: PageProps) {
  const { token } = await params;
  const { reports } = getServices();
  const report = await reports.resolveShareLink(token);

  if (!report) {
    notFound();
  }

  const vm = report.viewModelJson as unknown as ReportViewModel;

  return (
    <main className="min-h-screen bg-[#f5f2eb] px-4 py-10">
      <article className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-[#e6e1d6] bg-white shadow-sm">
        <header
          className="px-8 py-8 text-white"
          style={{ backgroundColor: vm.header.primaryColor }}
        >
          <p className="text-xs font-bold tracking-[0.18em] text-slate-300 uppercase">
            {vm.header.brandName}
          </p>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight">{vm.header.title}</h1>
          <p className="mt-2 text-sm text-slate-300">
            {vm.header.websiteName} &nbsp;|&nbsp;{" "}
            <a
              href={`https://${vm.header.websiteDomain}`}
              target="_blank"
              rel="noreferrer"
              className="text-sky-400 underline"
            >
              {vm.header.websiteDomain}
            </a>
          </p>
          <p className="mt-2 text-sm font-bold text-white">{vm.header.periodLabel}</p>
          {vm.header.comparisonSubtitle && (
            <p className="mt-1 text-xs text-slate-400">{vm.header.comparisonSubtitle}</p>
          )}
        </header>

        <div className="space-y-8 px-8 py-8">
          <div className="space-y-2 text-sm leading-relaxed text-slate-700">
            <p>{vm.greeting}</p>
            <p>{vm.summaryText}</p>
          </div>

          <div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {vm.kpiCards.map((card) => (
                <div
                  key={card.label}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-4 text-center"
                >
                  <p className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                    {card.label}
                  </p>
                  <p className="mt-2 text-2xl font-extrabold text-slate-900">{card.value}</p>
                  <p
                    className={`mt-1 text-xs font-semibold ${
                      card.deltaDirection === "up"
                        ? "text-emerald-700"
                        : card.deltaDirection === "down"
                          ? "text-red-700"
                          : "text-slate-400"
                    }`}
                  >
                    {card.deltaLabel ?? "—"}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-center text-xs text-slate-500">{vm.header.momCaption}</p>
          </div>

          {vm.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <p className="font-semibold">Data Warnings</p>
              <ul className="mt-1 list-disc pl-4">
                {vm.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {vm.gsc.state !== "NOT_CONFIGURED" && (
            <section>
              <div className="border-b-2 border-slate-900 pb-1.5 text-xs font-bold tracking-[0.12em] text-slate-900 uppercase">
                01 &nbsp; Google Search Console
              </div>
              <h2 className="mt-3 text-base font-bold text-slate-900">Clicks and Impressions</h2>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#f5f1e8] text-slate-800">
                      <th className="px-3 py-2 text-left font-semibold">Month</th>
                      <th className="px-3 py-2 text-right font-semibold">Clicks</th>
                      <th className="px-3 py-2 text-right font-semibold">Impr.</th>
                      <th className="px-3 py-2 text-right font-semibold">CTR</th>
                      <th className="px-3 py-2 text-right font-semibold">Pos.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vm.gsc.monthlyRows.map((row) => (
                      <tr key={row.month}>
                        <td className="px-3 py-2 font-medium text-slate-900">{row.month}</td>
                        <td className="px-3 py-2 text-right">{row.clicks}</td>
                        <td className="px-3 py-2 text-right">{row.impressions}</td>
                        <td className="px-3 py-2 text-right">{row.ctr}</td>
                        <td className="px-3 py-2 text-right">{row.position}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {vm.ga4.state !== "NOT_CONFIGURED" && (
            <section>
              <div className="border-b-2 border-slate-900 pb-1.5 text-xs font-bold tracking-[0.12em] text-slate-900 uppercase">
                02 &nbsp; Google Analytics 4
              </div>
              <h2 className="mt-3 text-base font-bold text-slate-900">Sessions and Conversions</h2>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#f5f1e8] text-slate-800">
                      <th className="px-3 py-2 text-left font-semibold">Month</th>
                      <th className="px-3 py-2 text-right font-semibold">Sessions</th>
                      <th className="px-3 py-2 text-right font-semibold">Users</th>
                      <th className="px-3 py-2 text-right font-semibold">Eng. Rate</th>
                      <th className="px-3 py-2 text-right font-semibold">Key Events</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vm.ga4.monthlyRows.map((row) => (
                      <tr key={row.month}>
                        <td className="px-3 py-2 font-medium text-slate-900">{row.month}</td>
                        <td className="px-3 py-2 text-right">{row.sessions}</td>
                        <td className="px-3 py-2 text-right">{row.users}</td>
                        <td className="px-3 py-2 text-right">{row.engagementRate}</td>
                        <td className="px-3 py-2 text-right">{row.keyEvents}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {vm.googleAds.state !== "NOT_CONFIGURED" && (
            <section>
              <div className="border-b-2 border-slate-900 pb-1.5 text-xs font-bold tracking-[0.12em] text-slate-900 uppercase">
                03 &nbsp; Google Ads
              </div>
              <h2 className="mt-3 text-base font-bold text-slate-900">
                Paid Performance ({vm.googleAds.currency})
              </h2>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#f5f1e8] text-slate-800">
                      <th className="px-3 py-2 text-left font-semibold">Month</th>
                      <th className="px-3 py-2 text-right font-semibold">Spend</th>
                      <th className="px-3 py-2 text-right font-semibold">Clicks</th>
                      <th className="px-3 py-2 text-right font-semibold">CPC</th>
                      <th className="px-3 py-2 text-right font-semibold">Conv.</th>
                      <th className="px-3 py-2 text-right font-semibold">ROAS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vm.googleAds.monthlyRows.map((row) => (
                      <tr key={row.month}>
                        <td className="px-3 py-2 font-medium text-slate-900">{row.month}</td>
                        <td className="px-3 py-2 text-right">{row.spend}</td>
                        <td className="px-3 py-2 text-right">{row.clicks}</td>
                        <td className="px-3 py-2 text-right">{row.cpc}</td>
                        <td className="px-3 py-2 text-right">{row.conversions}</td>
                        <td className="px-3 py-2 text-right">{row.roas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {vm.googleBusiness.state !== "NOT_CONFIGURED" && (
            <section>
              <div className="border-b-2 border-slate-900 pb-1.5 text-xs font-bold tracking-[0.12em] text-slate-900 uppercase">
                04 &nbsp; Google Business Profile
              </div>
              <h2 className="mt-3 text-base font-bold text-slate-900">
                Local Discovery &amp; Actions
              </h2>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#f5f1e8] text-slate-800">
                      <th className="px-3 py-2 text-left font-semibold">Month</th>
                      <th className="px-3 py-2 text-right font-semibold">Website Clicks</th>
                      <th className="px-3 py-2 text-right font-semibold">Call Clicks</th>
                      <th className="px-3 py-2 text-right font-semibold">Directions</th>
                      <th className="px-3 py-2 text-right font-semibold">Impressions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vm.googleBusiness.monthlyRows.map((row) => (
                      <tr key={row.month}>
                        <td className="px-3 py-2 font-medium text-slate-900">{row.month}</td>
                        <td className="px-3 py-2 text-right">{row.websiteClicks}</td>
                        <td className="px-3 py-2 text-right">{row.callClicks}</td>
                        <td className="px-3 py-2 text-right">{row.directions}</td>
                        <td className="px-3 py-2 text-right">{row.impressions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <footer className="border-t border-slate-200 pt-4 text-xs text-slate-500">
            <p className="font-semibold text-slate-700">Data Notes &amp; Methodology</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              {vm.dataNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
            <p className="mt-3 text-slate-400">
              Generated {vm.generatedAt.slice(0, 10)} • Calculation v{vm.calculationVersion}
            </p>
          </footer>
        </div>
      </article>
    </main>
  );
}
