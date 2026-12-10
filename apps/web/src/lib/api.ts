import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ConnectorError } from "@marketingpulse/connectors";
import { DomainError, UnauthorizedError } from "@marketingpulse/domain";
import { auth } from "./auth";

export async function requireAuthUser() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) {
    throw new UnauthorizedError("Authentication required");
  }
  return session.user;
}

export function ok<T>(data: T, status = 200, requestId = randomUUID()) {
  return NextResponse.json(
    {
      success: true,
      data,
      requestId,
    },
    { status },
  );
}

export function handleApiError(err: unknown, requestId = randomUUID()) {
  if (err instanceof DomainError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
        requestId,
      },
      { status: err.statusCode },
    );
  }

  if (err instanceof ConnectorError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: err.reauthRequired ? "REAUTH_REQUIRED" : "PROVIDER_ERROR",
          message: err.message,
        },
        requestId,
      },
      {
        status:
          err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 502,
      },
    );
  }

  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: err.flatten(),
        },
        requestId,
      },
      { status: 400 },
    );
  }

  if (err instanceof SyntaxError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "INVALID_JSON",
          message: "Malformed JSON request body",
        },
        requestId,
      },
      { status: 400 },
    );
  }

  return NextResponse.json(
    {
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred",
      },
      requestId,
    },
    { status: 500 },
  );
}
