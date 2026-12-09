export type SendEmailInput = {
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
};

export type SendEmailResult = {
  providerMessageId: string;
};

export interface EmailProvider {
  readonly name: string;
  send(input: SendEmailInput): Promise<SendEmailResult>;
}

export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    const id = `console_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    console.log(
      JSON.stringify({
        level: "info",
        service: "email-console",
        providerMessageId: id,
        to: input.to,
        subject: input.subject,
        idempotencyKey: input.idempotencyKey,
      }),
    );
    return { providerMessageId: id };
  }
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";

  constructor(private readonly apiKey: string) {}

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: input.from,
        to: input.to,
        ...(input.cc?.length ? { cc: input.cc } : {}),
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Resend API error (${response.status}): ${body.slice(0, 300)}`);
    }

    const data = (await response.json()) as { id: string };
    return { providerMessageId: data.id };
  }
}

export function createEmailProvider(options: {
  provider: "resend" | "ses" | "console";
  resendApiKey?: string;
}): EmailProvider {
  if (options.provider === "resend" && options.resendApiKey) {
    return new ResendEmailProvider(options.resendApiKey);
  }
  return new ConsoleEmailProvider();
}

export type NormalizedWebhookEvent = {
  providerMessageId: string;
  status: "DELIVERED" | "BOUNCED" | "COMPLAINED";
  occurredAt: Date;
};

export function parseResendWebhookEvent(payload: unknown): NormalizedWebhookEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as { type?: string; created_at?: string; data?: { email_id?: string } };
  const messageId = p.data?.email_id;
  if (!messageId || !p.type) return null;

  const map: Record<string, "DELIVERED" | "BOUNCED" | "COMPLAINED"> = {
    "email.delivered": "DELIVERED",
    "email.bounced": "BOUNCED",
    "email.complained": "COMPLAINED",
  };

  const status = map[p.type];
  if (!status) return null;

  return {
    providerMessageId: messageId,
    status,
    occurredAt: p.created_at ? new Date(p.created_at) : new Date(),
  };
}

