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

function stripHeaderCrLf(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeRfc2047Subject(subject: string): string {
  const clean = stripHeaderCrLf(subject);
  const b64 = Buffer.from(clean, "utf8").toString("base64");
  return `=?UTF-8?B?${b64}?=`;
}

export function buildRawMimeEmail(input: SendEmailInput): string {
  const boundary = `mp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const headers = [
    `From: ${stripHeaderCrLf(input.from)}`,
    `To: ${input.to.map(stripHeaderCrLf).join(", ")}`,
    ...(input.cc?.length ? [`Cc: ${input.cc.map(stripHeaderCrLf).join(", ")}`] : []),
    `Subject: ${encodeRfc2047Subject(input.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];

  const textPart = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(input.text, "utf8").toString("base64"),
  ].join("\r\n");

  const htmlPart = [
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(input.html, "utf8").toString("base64"),
  ].join("\r\n");

  const mime = [...headers, "", textPart, "", htmlPart, "", `--${boundary}--`, ""].join("\r\n");
  return Buffer.from(mime, "utf8").toString("base64url");
}

export class GmailApiEmailProvider implements EmailProvider {
  readonly name = "gmail";

  constructor(
    private readonly accessToken: string,
    private readonly defaultFromEmail?: string | null,
  ) {}

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    const fromHeader = this.defaultFromEmail
      ? stripHeaderCrLf(this.defaultFromEmail)
      : stripHeaderCrLf(input.from);

    const raw = buildRawMimeEmail({
      ...input,
      from: fromHeader,
    });

    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Gmail API error (${response.status}): ${body.slice(0, 350)}`);
    }

    const data = (await response.json()) as { id: string };
    return { providerMessageId: data.id };
  }
}

export function createEmailProvider(options: {
  provider: "gmail" | "resend" | "ses" | "console";
  resendApiKey?: string;
  gmailAccessToken?: string;
  gmailFromEmail?: string | null;
}): EmailProvider {
  if (options.provider === "gmail") {
    if (!options.gmailAccessToken) {
      throw new Error(
        "EMAIL_PROVIDER is set to 'gmail' but no connected Google account with Gmail send permission was found.",
      );
    }
    return new GmailApiEmailProvider(options.gmailAccessToken, options.gmailFromEmail);
  }
  if (options.provider === "resend") {
    if (!options.resendApiKey) {
      throw new Error("EMAIL_PROVIDER is set to 'resend' but RESEND_API_KEY is missing");
    }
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
