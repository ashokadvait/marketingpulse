import type { NextConfig } from "next";

const prismaEngineGlob =
  "../../node_modules/.pnpm/@prisma+client*/node_modules/.prisma/client/libquery_engine-rhel-openssl-3.0.x.so.node";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "prisma"],
  transpilePackages: [
    "@marketingpulse/config",
    "@marketingpulse/connectors",
    "@marketingpulse/database",
    "@marketingpulse/domain",
    "@marketingpulse/email",
    "@marketingpulse/queue",
    "@marketingpulse/shared",
  ],
  outputFileTracingIncludes: {
    "/**/*": [prismaEngineGlob],
  },
};

export default nextConfig;
