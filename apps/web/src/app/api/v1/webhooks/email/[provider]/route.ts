import type { NextRequest } from "next/server";
import { prisma } from "@marketingpulse/database";
import { parseResendWebhookEvent } from "@marketingpulse/email";
import { handleApiError, ok } from "@/lib/api";

type RouteContext = {
  params: Promise<{ provider: string }>;
};

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const { provider } = await context.params;
    const payload = await req.json();

    if (provider === "resend") {
      const event = parseResendWebhookEvent(payload);
      if (event) {
        await prisma.emailDelivery.updateMany({
          where: { providerMessageId: event.providerMessageId },
          data: {
            status: event.status,
            ...(event.status === "DELIVERED" ? { deliveredAt: event.occurredAt } : {}),
          },
        });
      }
    }

    return ok({ received: true });
  } catch (err) {
    return handleApiError(err);
  }
}

