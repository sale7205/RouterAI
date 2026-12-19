import Link from "next/link";
import AdminSearch from "@/components/admin/AdminSearch";
import SiteHeader from "@/components/marketing/SiteHeader";
import { prisma } from "@/lib/db";
import { getPlan } from "@/lib/billing/plans";
import { formatUsd } from "@/lib/billing/money";
import { requireAdminPage } from "@/lib/server/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Router", robots: { index: false, follow: false } };

const DAY = 24 * 60 * 60 * 1000;

function startOfUtcMonth(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface-1 p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-ink-faint">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAdminPage("/admin");
  const { q } = await searchParams;
  const query = (q ?? "").trim().slice(0, 254);

  const monthStart = startOfUtcMonth();
  const weekAgo = new Date(Date.now() - 7 * DAY);

  const [
    totalUsers,
    newUsers,
    verifiedUsers,
    paidSubscriptions,
    pastDue,
    monthUsage,
    recentSignups,
    recentAudit,
    results,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
    prisma.user.count({ where: { emailVerifiedAt: { not: null } } }),
    prisma.subscription.groupBy({
      by: ["planId"],
      where: { planId: { not: "free" }, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } },
      _count: { _all: true },
    }),
    prisma.subscription.count({ where: { status: "PAST_DUE" } }),
    prisma.usageRecord.aggregate({
      where: { createdAt: { gte: monthStart } },
      _sum: { costMicroUsd: true, chargedMicroUsd: true },
      _count: { _all: true },
    }),
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { id: true, email: true, createdAt: true, emailVerifiedAt: true, subscription: { select: { planId: true } } },
    }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 15 }),
    query
      ? prisma.user.findMany({
          where: {
            OR: [
              { email: { contains: query.toLowerCase(), mode: "insensitive" } },
              { id: query },
              { stripeCustomerId: query },
              { paddleCustomerId: query },
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 25,
          select: {
            id: true,
            email: true,
            createdAt: true,
            disabledAt: true,
            emailVerifiedAt: true,
            subscription: { select: { planId: true, status: true } },
          },
        })
      : Promise.resolve(null),
  ]);

  const mrrMicroUsd = paidSubscriptions.reduce(
    (sum, row) => sum + getPlan(row.planId).priceMicroUsd * row._count._all,
    0,
  );
  const payingCount = paidSubscriptions.reduce((sum, row) => sum + row._count._all, 0);
  const cost = monthUsage._sum.costMicroUsd ?? 0;
  const charged = monthUsage._sum.chargedMicroUsd ?? 0;

  return (
    <div className="flex min-h-dvh flex-col bg-surface-0">
      <SiteHeader signedIn />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Every action on this console is recorded in the audit log.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Users" value={totalUsers.toLocaleString()} hint={`${newUsers} new this week`} />
          <Stat
            label="Verified"
            value={totalUsers ? `${Math.round((verifiedUsers / totalUsers) * 100)}%` : "—"}
            hint={`${verifiedUsers.toLocaleString()} confirmed emails`}
          />
          <Stat
            label="MRR"
            value={formatUsd(mrrMicroUsd)}
            hint={`${payingCount} paying · ${pastDue} past due`}
          />
          <Stat
            label="Model spend this month"
            value={formatUsd(cost)}
            hint={`billed ${formatUsd(charged)} · ${monthUsage._count._all.toLocaleString()} requests`}
          />
        </div>

        <section className="mt-8">
          <AdminSearch initial={query} />
          {results && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface-1 text-left text-xs uppercase tracking-wider text-ink-faint">
                    <th className="px-4 py-2 font-semibold">Email</th>
                    <th className="px-4 py-2 font-semibold">Plan</th>
                    <th className="px-4 py-2 font-semibold">Status</th>
                    <th className="px-4 py-2 font-semibold">Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {results.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-ink-muted">
                        No users match “{query}”.
                      </td>
                    </tr>
                  )}
                  {results.map((user) => (
                    <tr key={user.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5">
                        <Link href={`/admin/users/${user.id}`} className="focus-ring rounded text-accent hover:underline">
                          {user.email}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-ink-muted">{getPlan(user.subscription?.planId).name}</td>
                      <td className="px-4 py-2.5 text-ink-muted">
                        {user.disabledAt
                          ? "Disabled"
                          : !user.emailVerifiedAt
                            ? "Unverified"
                            : (user.subscription?.status ?? "—").toLowerCase().replace("_", " ")}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-ink-muted">
                        {user.createdAt.toISOString().slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Recent sign-ups</h2>
            <ul className="mt-3 divide-y divide-line text-sm">
              {recentSignups.map((user) => (
                <li key={user.id} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`/admin/users/${user.id}`} className="focus-ring truncate rounded hover:text-accent">
                    {user.email}
                  </Link>
                  <span className="shrink-0 text-xs text-ink-muted">
                    {getPlan(user.subscription?.planId).name}
                    {user.emailVerifiedAt ? "" : " · unverified"} · {user.createdAt.toISOString().slice(0, 10)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-line bg-surface-1 p-5">
            <h2 className="text-base font-semibold tracking-tight">Audit log</h2>
            {recentAudit.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">Nothing recorded yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {recentAudit.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-mono text-xs">{entry.action}</span>
                    <span className="shrink-0 text-xs text-ink-muted">
                      {entry.targetUserId ? (
                        <Link href={`/admin/users/${entry.targetUserId}`} className="focus-ring rounded hover:text-accent">
                          view user
                        </Link>
                      ) : null}{" "}
                      {entry.createdAt.toISOString().replace("T", " ").slice(0, 16)}
                    </span>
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
