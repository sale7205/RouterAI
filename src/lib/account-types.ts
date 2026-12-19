import type { ProviderId, ProviderKeyStatus } from "./types";

/** The account facts the chat UI needs. Shared by the page and the client. */
export interface ChatAccount {
  mode: "self-hosted" | "saas";
  userId: string;
  email: string;
  /** False until the address is confirmed; chat is blocked while required. */
  emailVerified: boolean;
  verificationRequired: boolean;
  name: string | null;
  planId: string;
  planName: string;
  tiers: string[];
  canTopUp: boolean;
  remainingUsd: number;
  allowanceUsd: number;
  spentUsd: number;
  requestsToday: number;
  dailyRequestLimit: number;
}

/** Server-computed summary of which `.env` API keys (or gateway) are active. */
export interface ClientProviderAccess {
  mode: "self-hosted" | "saas";
  accessMode: "gateway" | "direct";
  gatewayConfigured: boolean;
  available: ProviderKeyStatus;
  directKeys: ProviderKeyStatus;
  readyProviders: ProviderId[];
}

/** Local account object used in zero-database Self-Hosted `.env` mode. */
export const SELF_HOSTED_ACCOUNT: ChatAccount = {
  mode: "self-hosted",
  userId: "local",
  email: "Local workspace",
  emailVerified: true,
  verificationRequired: false,
  name: "Self-Hosted",
  planId: "self-hosted",
  planName: "Self-Hosted (.env)",
  tiers: ["economy", "standard", "premium"],
  canTopUp: false,
  remainingUsd: Number.POSITIVE_INFINITY,
  allowanceUsd: 0,
  spentUsd: 0,
  requestsToday: 0,
  dailyRequestLimit: Number.POSITIVE_INFINITY,
};

export function formatMoney(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}
