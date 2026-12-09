import { NextResponse, type NextRequest } from "next/server";
import { NotFoundError, ValidationError } from "@marketingpulse/domain";
import { handleApiError, requireAuthUser } from "@/lib/api";
import { getServices } from "@/lib/services";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      throw new ValidationError("organizationId query parameter is required");
    }

    const { reports } = getServices();
    const run = await reports.getReportRun(user.id, organizationId, id);
    if (!run.report) {
      throw new NotFoundError("Report HTML has not been generated yet");
    }

    return new NextResponse(run.report.htmlContent, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; frame-ancestors 'self'",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

