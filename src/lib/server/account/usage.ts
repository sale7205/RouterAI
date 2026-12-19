import { prisma } from "@/lib/db";
import { getPlan, type Plan } from "@/lib/billing/plans";
import {
  MODEL_RATES,
  RETAIL_MARGIN,
  modelTier,
  priceRequest,
} from "@/lib/billing/rate-card";
import { HttpError } from "@/lib/server/http";
import type { Subscription } from "@/generated/prisma";
import { effectivePlan } from "./users";

export interface Quota {
  plan: Plan;
  periodStart: Date;
  periodEnd: Date;
  /** Retail usage included in the plan this period. */
  allowanceMicroUsd: number;
  /** Retail usage already spent this period. */
  spentMicroUsd: number;
  /** Allowance left before top-up balance is touched. */
  allowanceRemainingMicroUsd: number;
  /** Purchased balance, which does not expire. */
  balanceMicroUsd: number;
  /** What the user can still spend in total. */
  remainingMicroUsd: number;
  requestsToday: number;
  dailyRequestLimit: number;
}

function startOfUtcDay(now = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export async function getQuota(
  user: { id: string; balanceMicroUsd: number },
  subscription: Subscription,
): Promise<Quota> {
  const plan = effectivePlan(subscription);

  const [period, requestsToday] = await Promise.all([
    prisma.usagePeriod.findUnique({
      where: {
        userId_periodStart: {
          userId: user.id,
          periodStart: subscription.currentPeriodStart,
        },
      },
    }),
    prisma.usageRecord.count({
      where: { userId: user.id, createdAt: { gte: startOfUtcDay() } },
    }),
  ]);

  const spentMicroUsd = period?.spentMicroUsd ?? 0;
  const allowanceRemaining = Math.max(0, plan.allowanceMicroUsd - spentMicroUsd);

  return {
    plan,
    periodStart: subscription.currentPeriodStart,
    periodEnd: subscription.currentPeriodEnd,
    allowanceMicroUsd: plan.allowanceMicroUsd,
    spentMicroUsd,
    allowanceRemainingMicroUsd: allowanceRemaining,
    balanceMicroUsd: user.balanceMicroUsd,
    remainingMicroUsd: allowanceRemaining + user.balanceMicroUsd,
    requestsToday,
    dailyRequestLimit: plan.dailyRequestLimit,
  };
}

/**
 * A request is only started if there is enough left to pay for a reasonable
 * reply. Without a reserve, an account with a tenth of a cent left could open
 * an Opus request and run up a bill we could not collect.
 */
function reserveFor(modelId: string): number {
  const rate = MODEL_RATES[modelId];
  if (!rate) return 20_000; // $0.02 for anything unpriced
  const { chargedMicroUsd } = priceRequest(modelId, 1_000, 1_000);
  return Math.max(2_000, chargedMicroUsd);
}

export type QuotaDenial =
  | { code: "model_not_in_plan"; message: string; upgrade: true }
  | { code: "daily_limit"; message: string; upgrade: boolean }
  | { code: "out_of_credit"; message: string; upgrade: boolean };

/** Returns null when the request may proceed, or the reason it may not. */
export function checkQuota(quota: Quota, modelId: string): QuotaDenial | null {
  const tier = modelTier(modelId);
  if (!quota.plan.tiers.includes(tier)) {
    return {
      code: "model_not_in_plan",
      message: `The ${quota.plan.name} plan does not include ${tier} models. Upgrade to use this model.`,
      upgrade: true,
    };
  }

  if (quota.requestsToday >= quota.dailyRequestLimit) {
    return {
      code: "daily_limit",
      message: `You have used all ${quota.dailyRequestLimit} messages for today on the ${quota.plan.name} plan.`,
      upgrade: quota.plan.id !== "max",
    };
  }

  const reserve = reserveFor(modelId);
  if (quota.remainingMicroUsd < reserve) {
    return {
      code: "out_of_credit",
      message: quota.plan.canTopUp
        ? "You have used this month's included usage. Add a top-up or upgrade to keep going."
        : "You have used this month's included usage. Upgrade to keep going.",
      upgrade: true,
    };
  }

  return null;
}

export function assertQuota(quota: Quota, modelId: string): void {
  const denial = checkQuota(quota, modelId);
  if (denial) throw new HttpError(denial.message, 402, denial.code);
}

/** Retail micro-USD per output token, which is what bounds a reply's cost. */
function outputMicrosPerToken(modelId: string): number {
  const rate = MODEL_RATES[modelId];
  // rate.outputUsdPerMillion USD per 1M tokens is exactly that many micro-USD
  // per token, before margin.
  return Math.max(0.0001, (rate?.outputUsdPerMillion ?? 75) * RETAIL_MARGIN);
}

function inputMicrosPerToken(modelId: string): number {
  const rate = MODEL_RATES[modelId];
  return Math.max(0.0001, (rate?.inputUsdPerMillion ?? 15) * RETAIL_MARGIN);
}

/** A reply shorter than this is not worth starting. */
const MIN_USEFUL_OUTPUT_TOKENS = 256;

export interface RequestBudget {
  /** Cap to send upstream as the reply's token limit. */
  maxOutputTokens: number;
  estimatedInputMicroUsd: number;
}

/**
 * Decides what a request is allowed to cost *before* it is sent.
 *
 * Checking only that the balance is above some fixed reserve is not enough: the
 * reply length is the expensive part, so an account with a few cents left could
 * open a request that runs up dollars. The remaining balance is converted into
 * a hard output-token cap, which is passed to the provider, so the most a user
 * can overspend is the error in our own token estimate rather than an open bill.
 */
export function budgetForRequest(
  quota: Quota,
  modelId: string,
  estimatedInputTokens: number,
  ceilingTokens: number,
): RequestBudget | QuotaDenial {
  const denial = checkQuota(quota, modelId);
  if (denial) return denial;

  const estimatedInputMicroUsd = Math.ceil(
    estimatedInputTokens * inputMicrosPerToken(modelId),
  );
  const afterInput = quota.remainingMicroUsd - estimatedInputMicroUsd;

  const affordableOutput = Math.floor(afterInput / outputMicrosPerToken(modelId));
  if (affordableOutput < MIN_USEFUL_OUTPUT_TOKENS) {
    return {
      code: "out_of_credit",
      message: quota.plan.canTopUp
        ? "There is not enough included usage left for this conversation. Add a top-up, upgrade, or start a shorter chat."
        : "There is not enough included usage left for this conversation. Upgrade to keep going.",
      upgrade: true,
    };
  }

  return {
    maxOutputTokens: Math.max(
      MIN_USEFUL_OUTPUT_TOKENS,
      Math.min(ceilingTokens, affordableOutput),
    ),
    estimatedInputMicroUsd,
  };
}

export function isDenial(
  value: RequestBudget | QuotaDenial,
): value is QuotaDenial {
  return "code" in value;
}

/** Rough count for providers that report no usage; deliberately not generous. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export interface UsageInput {
  userId: string;
  modelId: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
  periodStart: Date;
  periodEnd: Date;
  allowanceMicroUsd: number;
}

/**
 * Prices a finished request and books it: the period counter moves, the
 * request is recorded, and anything beyond the plan allowance is taken from
 * purchased balance. One transaction, so a crash cannot bill without recording
 * or record without billing.
 */
export async function recordUsage(input: UsageInput) {
  const { costMicroUsd, chargedMicroUsd } = priceRequest(
    input.modelId,
    input.inputTokens,
    input.outputTokens,
  );

  return prisma.$transaction(async (tx) => {
    const period = await tx.usagePeriod.upsert({
      where: {
        userId_periodStart: {
          userId: input.userId,
          periodStart: input.periodStart,
        },
      },
      create: {
        userId: input.userId,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        spentMicroUsd: chargedMicroUsd,
        costMicroUsd,
        requests: 1,
      },
      update: {
        spentMicroUsd: { increment: chargedMicroUsd },
        costMicroUsd: { increment: costMicroUsd },
        requests: { increment: 1 },
      },
    });

    // The part of this charge that fell outside the plan allowance.
    const spentBefore = period.spentMicroUsd - chargedMicroUsd;
    const overage = Math.max(
      0,
      period.spentMicroUsd - Math.max(input.allowanceMicroUsd, spentBefore),
    );

    if (overage > 0) {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: input.userId },
        select: { balanceMicroUsd: true },
      });
      // Never push the balance negative: the pre-flight reserve keeps the
      // shortfall to at most one request, which is cheaper than explaining a
      // negative balance to a customer.
      const debit = Math.min(overage, user.balanceMicroUsd);
      if (debit > 0) {
        await tx.user.update({
          where: { id: input.userId },
          data: { balanceMicroUsd: { decrement: debit } },
        });
        await tx.ledgerEntry.create({
          data: {
            userId: input.userId,
            amountMicroUsd: -debit,
            reason: "USAGE_OVERAGE",
            note: `${input.modelId} beyond plan allowance`,
          },
        });
      }
    }

    const record = await tx.usageRecord.create({
      data: {
        userId: input.userId,
        modelId: input.modelId,
        provider: input.provider,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        estimated: input.estimated,
        costMicroUsd,
        chargedMicroUsd,
      },
    });

    return { record, costMicroUsd, chargedMicroUsd, overage };
  });
}

/** Adds purchased balance and records why. Used by the Stripe webhook. */
export async function creditBalance(params: {
  userId: string;
  amountMicroUsd: number;
  reason: "TOPUP_PURCHASE" | "MANUAL_GRANT" | "REFUND";
  note?: string;
  stripeObjectId?: string;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: params.userId },
      data: { balanceMicroUsd: { increment: params.amountMicroUsd } },
    });
    return tx.ledgerEntry.create({
      data: {
        userId: params.userId,
        amountMicroUsd: params.amountMicroUsd,
        reason: params.reason,
        note: params.note,
        stripeObjectId: params.stripeObjectId,
      },
    });
  });
}

/** Per-model breakdown for the account page. */
export async function usageByModel(userId: string, since: Date) {
  const rows = await prisma.usageRecord.groupBy({
    by: ["modelId"],
    where: { userId, createdAt: { gte: since } },
    _sum: { chargedMicroUsd: true, inputTokens: true, outputTokens: true },
    _count: { _all: true },
  });

  return rows
    .map((row) => ({
      modelId: row.modelId,
      requests: row._count._all,
      inputTokens: row._sum.inputTokens ?? 0,
      outputTokens: row._sum.outputTokens ?? 0,
      spentMicroUsd: row._sum.chargedMicroUsd ?? 0,
    }))
    .sort((a, b) => b.spentMicroUsd - a.spentMicroUsd);
}

export { getPlan };
