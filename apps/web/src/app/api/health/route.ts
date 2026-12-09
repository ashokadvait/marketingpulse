import { NextResponse } from "next/server";
import { prisma } from "@marketingpulse/database";
import { createRedisConnection } from "@marketingpulse/queue";
import { getServerEnv } from "@marketingpulse/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: { database: "ok" | "error"; redis: "ok" | "error" } = {
    database: "error",
    redis: "error",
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
    redis = createRedisConnection(env.REDIS_URL);
    const pong = await redis.ping();
    if (pong === "PONG") {
      checks.redis = "ok";
    }
  } catch {
    checks.redis = "error";
  } finally {
    if (redis) {
      redis.disconnect();
    }
  }

  const healthy = checks.database === "ok" && checks.redis === "ok";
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
