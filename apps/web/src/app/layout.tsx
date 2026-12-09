import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MarketingPulse — Automated Marketing Reporting",
  description:
    "Multi-tenant marketing reporting SaaS for GA4, Search Console, Google Ads, and Google Business Profile.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f5f2eb] text-slate-900 antialiased">{children}</body>
    </html>
  );
}
