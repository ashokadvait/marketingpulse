import type { ProviderType } from "@marketingpulse/shared";
import { Ga4Connector } from "./ga4";
import { GoogleAdsConnector } from "./google-ads";
import { GoogleBusinessConnector } from "./google-business";
import { GscConnector } from "./gsc";
import type { MarketingConnector } from "./types";

export * from "./types";
export * from "./http";
export * from "./google-oauth";
export { Ga4Connector } from "./ga4";
export { GscConnector } from "./gsc";
export { GoogleAdsConnector } from "./google-ads";
export { GoogleBusinessConnector } from "./google-business";

const registry: Record<ProviderType, MarketingConnector> = {
  GA4: new Ga4Connector(),
  GSC: new GscConnector(),
  GOOGLE_ADS: new GoogleAdsConnector(),
  GOOGLE_BUSINESS: new GoogleBusinessConnector(),
};

export function getConnector(provider: ProviderType): MarketingConnector {
  return registry[provider];
}

