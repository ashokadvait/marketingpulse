import { describe, expect, it } from "vitest";
import { createSecretCipher } from "../crypto";
import { parseServerEnv } from "../env";
import { redactSensitiveData } from "../logger";

const VALID_MASTER_KEY = "a".repeat(64);

describe("SecretCipher (AES-256-GCM)", () => {
  it("encrypts and decrypts secrets round-trip", () => {
    const cipher = createSecretCipher(VALID_MASTER_KEY);
    const plaintext = "1//0gExampleGoogleRefreshTokenSecret";
    const encrypted = cipher.encrypt(plaintext);

    expect(encrypted).not.toContain(plaintext);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(cipher.decrypt(encrypted)).toBe(plaintext);
  });

  it("uses unique random IVs for identical plaintexts", () => {
    const cipher = createSecretCipher(VALID_MASTER_KEY);
    const first = cipher.encrypt("same-secret");
    const second = cipher.encrypt("same-secret");

    expect(first).not.toBe(second);
    expect(cipher.decrypt(first)).toBe("same-secret");
    expect(cipher.decrypt(second)).toBe("same-secret");
  });

  it("rejects tampered ciphertext", () => {
    const cipher = createSecretCipher(VALID_MASTER_KEY);
    const encrypted = cipher.encrypt("sensitive-value");
    const tampered = encrypted.slice(0, -2) + (encrypted.endsWith("AA") ? "BB" : "AA");

    expect(() => cipher.decrypt(tampered)).toThrow();
  });
});

describe("parseServerEnv", () => {
  const validEnv = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://user:pass@localhost:5432/marketingpulse",
    REDIS_URL: "redis://localhost:6379",
    AUTH_SECRET: "this-is-a-secure-32-character-test-secret",
    ENCRYPTION_MASTER_KEY: VALID_MASTER_KEY,
  };

  it("parses valid minimal environment without any GCP keys", () => {
    const env = parseServerEnv(validEnv);
    expect(env.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(env.GOOGLE_CLIENT_SECRET).toBeUndefined();
    expect(env.EMAIL_PROVIDER).toBe("console");
  });

  it("rejects invalid ENCRYPTION_MASTER_KEY", () => {
    expect(() =>
      parseServerEnv({
        ...validEnv,
        ENCRYPTION_MASTER_KEY: "too-short",
      }),
    ).toThrow(/ENCRYPTION_MASTER_KEY/);
  });

  it("rejects short AUTH_SECRET", () => {
    expect(() =>
      parseServerEnv({
        ...validEnv,
        AUTH_SECRET: "short",
      }),
    ).toThrow(/AUTH_SECRET/);
  });
});

describe("redactSensitiveData", () => {
  it("redacts sensitive keys recursively", () => {
    const redacted = redactSensitiveData({
      organizationId: "org_1",
      refreshToken: "secret-token",
      nested: {
        authorization: "Bearer xyz",
        safeField: "ok",
      },
    });

    expect(redacted).toEqual({
      organizationId: "org_1",
      refreshToken: "[REDACTED]",
      nested: {
        authorization: "[REDACTED]",
        safeField: "ok",
      },
    });
  });
});
