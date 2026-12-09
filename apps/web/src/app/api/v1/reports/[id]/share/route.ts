import type { NextRequest } from "next/server";
import { z } from "zod";
import { handleApiError, ok, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const createShareSchema = z.object({
  organizationId: z.string().min(1),
  expiresInDays: z.number().int().min(1).max(365).default(30),
});

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id: reportRunId } = await context.params;
    const body = createShareSchema.parse(await req.json());

    const { reports, env } = getServices();
    const result = await reports.createShareLink(
      user.id,
      body.organizationId,
      reportRunId,
      body.expiresInDays,
    );

    return ok(
      {
        shareUrl: `${env.APP_URL.replace(/\/$/, "")}/r/${result.token}`,
        expiresAt: result.expiresAt,
      },
      201,
    );
  } catch (err) {
    return handleApiError(err);
  }
}

