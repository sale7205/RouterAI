import { PROVIDERS, PROVIDER_IDS } from "@/lib/models";
import type { ProviderId, ProviderKeyStatus } from "@/lib/types";
import { gatewayEnabled } from "./gateway";
import { getAppMode, type AppMode } from "./mode";

/**
 * Provider API keys always live on the server in environment variables (`.env` /
 * `.env.local`) and are never sent to the browser. The client only ever sees
 * booleans indicating whether each provider is ready to use.
 */
export function envKey(
  provider: ProviderId,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const value = env[PROVIDERS[provider].envVar];
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function serverKeyStatus(
  env: NodeJS.ProcessEnv = process.env,
): ProviderKeyStatus {
  return PROVIDER_IDS.reduce((acc, id) => {
    acc[id] = Boolean(envKey(id, env));
    return acc;
  }, {} as ProviderKeyStatus);
}

/** Providers with a direct API key configured in the server environment. */
export function configuredProviders(
  env: NodeJS.ProcessEnv = process.env,
): ProviderId[] {
  return PROVIDER_IDS.filter((id) => Boolean(envKey(id, env)));
}

export interface ProviderAccessSummary {
  mode: AppMode;
  accessMode: "gateway" | "direct";
  gatewayConfigured: boolean;
  /** True for each provider that can currently serve requests (direct key OR gateway). */
  available: ProviderKeyStatus;
  /** True only for providers that have their own direct `*_API_KEY` set in `.env`. */
  directKeys: ProviderKeyStatus;
  /** List of providers ready to chat right now. */
  readyProviders: ProviderId[];
}

export function providerAccessSummary(
  env: NodeJS.ProcessEnv = process.env,
): ProviderAccessSummary {
  const mode = getAppMode(env);
  const gatewayConfigured = gatewayEnabled(env);
  const directKeys = serverKeyStatus(env);
  const available = PROVIDER_IDS.reduce((acc, id) => {
    acc[id] = gatewayConfigured || directKeys[id];
    return acc;
  }, {} as ProviderKeyStatus);

  return {
    mode,
    accessMode: gatewayConfigured ? "gateway" : "direct",
    gatewayConfigured,
    available,
    directKeys,
    readyProviders: PROVIDER_IDS.filter((id) => available[id]),
  };
}
