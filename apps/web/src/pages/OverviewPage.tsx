import { formatMinorUnits } from '@finmanager/shared';
import { ArrowDownLeft, ArrowUpRight, Sparkles } from 'lucide-react';
import { Skeleton, SkeletonCard } from '../components/ui/Skeleton';

export function OverviewPage() {
  return (
    <section aria-labelledby="overview-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="overview-heading" className="text-2xl font-semibold tracking-tight">
            Overview
          </h1>
          <p className="mt-1 text-sm text-muted">
            Your offline-first financial snapshot. Live data connects in Phase 2.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-card px-3 py-1 text-xs font-medium text-muted">
          <Sparkles className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
          App Shell Ready
        </span>
      </div>

      {/* KPI summary cards with tabular-nums preview + skeleton shimmer */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
          <p className="text-xs font-medium uppercase tracking-wider text-muted">Net Balance</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-foreground">
            {formatMinorUnits(0, 'INR')}
          </p>
          <Skeleton className="mt-3 h-3 w-28" />
        </div>

        <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted">Income</p>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-400">
              <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
              0%
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-income">
            {formatMinorUnits(0, 'INR')}
          </p>
          <Skeleton className="mt-3 h-3 w-24" />
        </div>

        <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted">Expenses</p>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-xs font-medium text-rose-400">
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              0%
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-expense">
            {formatMinorUnits(0, 'INR')}
          </p>
          <Skeleton className="mt-3 h-3 w-24" />
        </div>
      </div>

      {/* Skeleton placeholders for recent transactions & cashflow */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SkeletonCard lines={4} className="lg:col-span-2" />
        <SkeletonCard lines={4} />
      </div>
    </section>
  );
}
