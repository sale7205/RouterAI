interface UsageMeterProps {
  allowanceUsd: number;
  spentUsd: number;
  balanceUsd: number;
  remainingUsd: number;
  requestsToday: number;
  dailyRequestLimit: number;
}

function money(value: number): string {
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export default function UsageMeter({
  allowanceUsd,
  spentUsd,
  balanceUsd,
  remainingUsd,
  requestsToday,
  dailyRequestLimit,
}: UsageMeterProps) {
  const pct =
    allowanceUsd > 0 ? Math.min(100, (spentUsd / allowanceUsd) * 100) : 100;
  const nearlyOut = remainingUsd <= allowanceUsd * 0.1;

  return (
    <div className="mt-6">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-ink-muted">
          <span className="font-medium text-ink">{money(spentUsd)}</span> of{" "}
          {money(allowanceUsd)} included usage
        </span>
        <span className={nearlyOut ? "text-warn" : "text-ink-muted"}>
          {money(remainingUsd)} left
        </span>
      </div>

      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3"
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Monthly usage"
      >
        <div
          className={nearlyOut ? "h-full bg-amber-500" : "h-full bg-accent"}
          style={{ width: `${pct}%` }}
        />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs uppercase tracking-wider text-ink-faint">Top-up balance</dt>
          <dd className="mt-0.5 tabular-nums">{money(balanceUsd)}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-ink-faint">Messages today</dt>
          <dd className="mt-0.5 tabular-nums">
            {requestsToday.toLocaleString()} / {dailyRequestLimit.toLocaleString()}
          </dd>
        </div>
      </dl>
    </div>
  );
}
