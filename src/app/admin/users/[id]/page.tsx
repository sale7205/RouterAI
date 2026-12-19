import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import UserActions from "@/components/admin/UserActions";
import SiteHeader from "@/components/marketing/SiteHeader";
import { prisma } from "@/lib/db";
import { formatUsd, formatUsdPrecise } from "@/lib/billing/money";
import { getModel } from "@/lib/models";
import { requireAdminPage } from "@/lib/server/admin";
import { effectivePlan, inPaymentGrace } from "@/lib/server/account/users";
import { usageByModel } from "@/lib/server/account/usage";
import { paddleEnvironment } from "@/lib/server/billing/paddle";

export const dynamic = "force-dynamic";
export const metadata = { title: "User · Admin · Router", robots: { index: false, follow: false } };

function when(date: Date | null | undefined): string {
  return date ? date.toISOString().replace("T", " ").slice(0, 16) + " UTC" : "—";
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2 text-sm last:border-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await requireAdminPage(`/admin/users/${id}`);
  if (!/^[a-z0-9]{10,40}$/i.test(id)) notFound();

  const user = await prisma.user.findUnique({
    where: { id },
    include: {
      subscription: true,
      oauthAccounts: { select: { provider: true, createdAt: true } },
      sessions: { orderBy: { lastSeenAt: "desc" }, take: 10 },
      ledger: { orderBy: { createdAt: "desc" }, take: 20 },
      _count: { select: { conversations: true, usageRecords: true } },
    },
  });
  if (!user) notFound();

  const periodStart = user.subscription?.currentPeriodStart ?? new Date(0);
  const [breakdown, auditTrail] = await Promise.all([
    usageByModel(user.id, periodStart),
    prisma.auditLog.findMany({
      where: { targetUserId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  const plan = effectivePlan(user.subscription);
  const stripeMode = process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") ? "test/" : "";
  const paddleHost = paddleEnvironment() === "sandbox" ? "sandbox-vendors.paddle.com" : "vendors.paddle.com";

  return (
    <div className="flex min-h-dvh flex-col bg-surface-0">
      <SiteHeader signedIn />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
        <Link href="/admin" className="focus-ring inline-flex items-center gap-1.5 rounded text-sm text-ink-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Admin
        </Link>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{user.email}</h1>
          {user.role === "ADMIN" && (
            <span className="rounded-full border border-accent/40 px-2 py-0.5 text-xs text-accent">admin</span>
          )}
          {user.disabledAt && (
            <span className="rounded-full border border-red-500/40 px-2 py-0.5 text-xs text-danger">disabled</span>
          )}
        </div>
        <p className="mt-1 font-mono text-xs text-ink-faint">{user.id}</p>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Account</h2>
            <dl className="mt-3">
              <Row label="Name">{user.name ?? "—"}</Row>
              <Row label="Joined">{when(user.createdAt)}</Row>
              <Row label="Last sign-in">{when(user.lastLoginAt)}</Row>
              <Row label="Email verified">{user.emailVerifiedAt ? when(user.emailVerifiedAt) : "No"}</Row>
              <Row label="Password set">{user.passwordHash ? "Yes" : "No (social sign-in only)"}</Row>
              <Row label="Linked sign-ins">
                {user.oauthAccounts.length ? user.oauthAccounts.map((a) => a.provider).join(", ") : "—"}
              </Row>
              <Row label="Saved chats">{user._count.conversations.toLocaleString()} (encrypted, not viewable)</Row>
              <Row label="Disabled">{user.disabledAt ? when(user.disabledAt) : "No"}</Row>
            </dl>
          </section>

          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Billing</h2>
            <dl className="mt-3">
              <Row label="Plan in effect">{plan.name}</Row>
              <Row label="Subscription">
                {user.subscription
                  ? `${user.subscription.planId} · ${user.subscription.status.toLowerCase().replace("_", " ")}${
                      inPaymentGrace(user.subscription) ? " (grace)" : ""
                    }`
                  : "—"}
              </Row>
              <Row label="Period">
                {user.subscription
                  ? `${user.subscription.currentPeriodStart.toISOString().slice(0, 10)} → ${user.subscription.currentPeriodEnd.toISOString().slice(0, 10)}`
                  : "—"}
              </Row>
              <Row label="Top-up balance">{formatUsdPrecise(user.balanceMicroUsd)}</Row>
              <Row label="Requests (all time)">{user._count.usageRecords.toLocaleString()}</Row>
              <Row label="Paddle customer">
                {user.paddleCustomerId ? (
                  <a
                    href={`https://${paddleHost}/customers-v2/${encodeURIComponent(user.paddleCustomerId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-ring rounded text-accent hover:underline"
                  >
                    Open in Paddle
                  </a>
                ) : (
                  "—"
                )}
              </Row>
              <Row label="Stripe customer">
                {user.stripeCustomerId ? (
                  <a
                    href={`https://dashboard.stripe.com/${stripeMode}customers/${encodeURIComponent(user.stripeCustomerId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-ring rounded text-accent hover:underline"
                  >
                    Open in Stripe
                  </a>
                ) : (
                  "—"
                )}
              </Row>
            </dl>
            <p className="mt-3 text-xs text-ink-muted">
              Card refunds are issued in the Paddle or Stripe dashboard; use the balance adjustment
              below for usage credit.
            </p>
          </section>
        </div>

        <section className="mt-6 rounded-2xl border border-line bg-surface-1 p-5">
          <h2 className="text-base font-semibold tracking-tight">Actions</h2>
          <div className="mt-4">
            <UserActions
              userId={user.id}
              disabled={Boolean(user.disabledAt)}
              verified={Boolean(user.emailVerifiedAt)}
              isSelf={user.id === admin.id}
            />
          </div>
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Usage this period</h2>
            {breakdown.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">No usage this period.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {breakdown.map((row) => (
                  <li key={row.modelId} className="flex justify-between gap-3 py-2">
                    <span>{getModel(row.modelId)?.label ?? row.modelId}</span>
                    <span className="tabular-nums text-ink-muted">
                      {row.requests} req · {formatUsdPrecise(row.spentMicroUsd)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Ledger</h2>
            {user.ledger.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">No balance changes.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {user.ledger.map((entry) => (
                  <li key={entry.id} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-xs">{entry.reason.toLowerCase()}</span>
                      {entry.note ? <span className="text-ink-muted"> · {entry.note}</span> : null}
                    </span>
                    <span className={`shrink-0 tabular-nums ${entry.amountMicroUsd < 0 ? "text-danger" : ""}`}>
                      {entry.amountMicroUsd < 0 ? "−" : "+"}
                      {formatUsd(Math.abs(entry.amountMicroUsd))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Active sessions</h2>
            {user.sessions.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">Not signed in anywhere.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {user.sessions.map((session) => (
                  <li key={session.id} className="py-2">
                    <p className="truncate text-xs text-ink-muted">{session.userAgent ?? "Unknown browser"}</p>
                    <p className="text-xs">
                      {session.ip ?? "unknown address"} · last seen {when(session.lastSeenAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Audit trail</h2>
            {auditTrail.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">Nothing recorded.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {auditTrail.map((entry) => (
                  <li key={entry.id} className="flex justify-between gap-3 py-2">
                    <span className="font-mono text-xs">{entry.action}</span>
                    <span className="shrink-0 text-xs text-ink-muted">{when(entry.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
