import { NextResponse } from "next/server";
import { prisma } from "@marketingpulse/database";
import { createRedisConnection } from "@marketingpulse/queue";
import { getServerEnv } from "@marketingpulse/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: { database: "ok" | "error"; redis: "ok" | "inline" | "error" } = {
    database: "error",
    redis: "inline",
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = "ok";
  } catch {
    checks.database = "error";
  }

  let redis: ReturnType<typeof createRedisConnection> | null = null;
  try {
    const env = getServerEnv();
    if (env.REDIS_URL && env.RUN_JOBS_INLINE !== "true") {
      checks.redis = "error";
      redis = createRedisConnection(env.REDIS_URL);
      const pong = await redis.ping();
      if (pong === "PONG") {
        checks.redis = "ok";
      }
    }
  } catch {
    checks.redis = "error";
  } finally {
    if (redis) {
      redis.disconnect();
    }
  }

  const healthy = checks.database === "ok" && checks.redis !== "error";
  return NextResponse.json(
    {
      success: healthy,
      data: {
        status: healthy ? "healthy" : "degraded",
        checks,
        timestamp: new Date().toISOString(),
      },
    },
    { status: healthy ? 200 : 503 },
  );
}
