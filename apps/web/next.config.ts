import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@marketingpulse/config",
    "@marketingpulse/connectors",
    "@marketingpulse/database",
    "@marketingpulse/domain",
    "@marketingpulse/email",
    "@marketingpulse/queue",
    "@marketingpulse/shared",
  ],
};

export default nextConfig;
