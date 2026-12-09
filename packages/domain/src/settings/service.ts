import type { SecretCipher } from "@marketingpulse/config";
import type { PrismaClient } from "@marketingpulse/database";

export const PLATFORM_SETTING_KEYS = {
  GOOGLE_OAUTH_CLIENT_ID: "google.oauth.client_id",
  GOOGLE_OAUTH_CLIENT_SECRET: "google.oauth.client_secret",
  GOOGLE_ADS_DEVELOPER_TOKEN: "google.ads.developer_token",
} as const;

export type PlatformSettingKey = (typeof PLATFORM_SETTING_KEYS)[keyof typeof PLATFORM_SETTING_KEYS];

export class PlatformSettingService {
  constructor(
    private readonly db: Pick<PrismaClient, "platformSetting">,
    private readonly cipher: SecretCipher,
  ) {}

  async setSecret(
    key: string,
    plaintextValue: string,
    options?: { description?: string; updatedBy?: string },
  ): Promise<void> {
    const encryptedValue = this.cipher.encrypt(plaintextValue);
    await this.db.platformSetting.upsert({
      where: { key },
      create: {
        key,
        encryptedValue,
        description: options?.description ?? null,
        updatedBy: options?.updatedBy ?? null,
      },
      update: {
        encryptedValue,
        ...(options?.description !== undefined ? { description: options.description } : {}),
        ...(options?.updatedBy !== undefined ? { updatedBy: options.updatedBy } : {}),
      },
    });
  }

  async getSecret(key: string): Promise<string | null> {
    const record = await this.db.platformSetting.findUnique({ where: { key } });
    if (!record) return null;
    return this.cipher.decrypt(record.encryptedValue);
  }

  async hasSecret(key: string): Promise<boolean> {
    const record = await this.db.platformSetting.findUnique({
      where: { key },
      select: { key: true },
    });
    return record !== null;
  }
}
