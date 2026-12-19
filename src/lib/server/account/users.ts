import { prisma } from "@/lib/db";
import { DEFAULT_PLAN_ID, getPlan } from "@/lib/billing/plans";
import type { Prisma, Subscription, User } from "@/generated/prisma";
import { hashPassword } from "./password";

/** Emails are compared lowercased so Bob@x.com and bob@x.com are one account. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailProblem(email: string): string | null {
  const value = normaliseEmail(email);
  if (value.length < 3 || value.length > 254) return "Enter a valid email address.";
  // Deliberately permissive: the verification email is the real check.
  if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value)) {
    return "Enter a valid email address.";
  }
  return null;
}

/** A month from `from`, clamped so the 31st does not skip February. */
export function addMonth(from: Date): Date {
  const next = new Date(from);
  const day = next.getDate();
  next.setMonth(next.getMonth() + 1);
  if (next.getDate() < day) next.setDate(0);
  return next;
}

export async function findUserByEmail(email: string) {
  return prisma.user.findUnique({
    where: { email: normaliseEmail(email) },
    include: { subscription: true },
  });
}

export async function findUserById(id: string) {
  return prisma.user.findUnique({
    where: { id },
    include: { subscription: true },
  });
}

interface CreateUserInput {
  email: string;
  password?: string;
  name?: string | null;
  imageUrl?: string | null;
  emailVerified?: boolean;
}

/**
 * Creates a user together with the free subscription that every account needs
 * in order to have a quota at all. Both rows go in one transaction so a user
 * can never exist without a plan.
 */
export async function createUser(input: CreateUserInput) {
  const email = normaliseEmail(input.email);
  const passwordHash = input.password ? await hashPassword(input.password) : null;
  const now = new Date();

  return prisma.user.create({
    data: {
      email,
      passwordHash,
      name: input.name?.trim() || null,
      imageUrl: input.imageUrl || null,
      emailVerifiedAt: input.emailVerified ? now : null,
      subscription: {
        create: {
          planId: DEFAULT_PLAN_ID,
          status: "ACTIVE",
          currentPeriodStart: now,
          currentPeriodEnd: addMonth(now),
        },
      },
    },
    include: { subscription: true },
  });
}

/**
 * Guarantees a subscription row exists and that its period covers now.
 *
 * Free plans roll forward on read. Paid plans are normally advanced by Stripe
 * webhooks, but a missed webhook must not hand someone an unlimited month, so
 * an elapsed period is rolled forward here too.
 */
export async function ensureCurrentSubscription(
  user: User & { subscription: Subscription | null },
): Promise<Subscription> {
  const now = new Date();

  if (!user.subscription) {
    return prisma.subscription.create({
      data: {
        userId: user.id,
        planId: DEFAULT_PLAN_ID,
        status: "ACTIVE",
        currentPeriodStart: now,
        currentPeriodEnd: addMonth(now),
      },
    });
  }

  if (user.subscription.currentPeriodEnd.getTime() > now.getTime()) {
    return user.subscription;
  }

  let start = user.subscription.currentPeriodEnd;
  let end = addMonth(start);
  // Catch up in whole periods if the app was idle for months.
  while (end.getTime() <= now.getTime()) {
    start = end;
    end = addMonth(start);
  }

  // A subscription Stripe told us to cancel does not silently renew.
  const status =
    user.subscription.cancelAtPeriodEnd && user.subscription.planId !== DEFAULT_PLAN_ID
      ? ("CANCELED" as const)
      : user.subscription.status;
  const planId =
    status === "CANCELED" ? DEFAULT_PLAN_ID : user.subscription.planId;

  return prisma.subscription.update({
    where: { id: user.subscription.id },
    data: {
      currentPeriodStart: start,
      currentPeriodEnd: end,
      status,
      planId,
      cancelAtPeriodEnd: status === "CANCELED" ? false : user.subscription.cancelAtPeriodEnd,
    },
  });
}

/**
 * How long a subscriber keeps paid limits after a failed renewal, while Stripe
 * retries the card and the dunning email asks them to update it.
 */
export const PAST_DUE_GRACE_MS =
  Math.max(0, Number(process.env.PAST_DUE_GRACE_DAYS ?? 7)) * 24 * 60 * 60 * 1000;

export function inPaymentGrace(subscription: Subscription, now = Date.now()): boolean {
  return (
    subscription.status === "PAST_DUE" &&
    subscription.pastDueSince !== null &&
    now - subscription.pastDueSince.getTime() < PAST_DUE_GRACE_MS
  );
}

/** The plan a subscription actually grants right now. */
export function effectivePlan(subscription: Subscription | null) {
  if (!subscription) return getPlan(DEFAULT_PLAN_ID);
  const usable =
    subscription.status === "ACTIVE" ||
    subscription.status === "TRIALING" ||
    inPaymentGrace(subscription);
  return getPlan(usable ? subscription.planId : DEFAULT_PLAN_ID);
}

export async function setPassword(userId: string, password: string) {
  const passwordHash = await hashPassword(password);
  return prisma.user.update({ where: { id: userId }, data: { passwordHash } });
}

export async function recordLogin(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });
}

/**
 * Links an OAuth identity to an account, creating the account if the email is
 * new. An existing password account with the same *verified* email is linked
 * rather than duplicated.
 */
export async function upsertOAuthUser(params: {
  provider: string;
  providerAccountId: string;
  email: string;
  name?: string | null;
  imageUrl?: string | null;
}) {
  const existingLink = await prisma.oAuthAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider: params.provider,
        providerAccountId: params.providerAccountId,
      },
    },
    include: { user: { include: { subscription: true } } },
  });

  if (existingLink) return existingLink.user;

  const email = normaliseEmail(params.email);
  const existingUser = await prisma.user.findUnique({
    where: { email },
    include: { subscription: true },
  });

  if (existingUser) {
    if (existingUser.disabledAt) return existingUser;

    await prisma.$transaction(async (tx) => {
      await tx.oAuthAccount.create({
        data: {
          userId: existingUser.id,
          provider: params.provider,
          providerAccountId: params.providerAccountId,
        },
      });

      if (!existingUser.emailVerifiedAt) {
        // Account pre-hijacking defence. Nobody ever proved control of this
        // address, so the password on it may belong to an attacker who
        // registered the victim's email in advance, hoping the victim would
        // later sign in with Google and inherit an account the attacker can
        // still open. The provider has just proved the real owner, so the
        // unproven password and any sessions it created are thrown away.
        await tx.user.update({
          where: { id: existingUser.id },
          data: { emailVerifiedAt: new Date(), passwordHash: null },
        });
        await tx.session.deleteMany({ where: { userId: existingUser.id } });
      }
    });
    return existingUser;
  }

  const created = await createUser({
    email,
    name: params.name ?? null,
    imageUrl: params.imageUrl ?? null,
    emailVerified: true,
  });

  await prisma.oAuthAccount.create({
    data: {
      userId: created.id,
      provider: params.provider,
      providerAccountId: params.providerAccountId,
    },
  });

  return created;
}

export type UserWithSubscription = Prisma.UserGetPayload<{
  include: { subscription: true };
}>;
