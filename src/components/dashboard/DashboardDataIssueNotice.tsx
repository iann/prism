'use client';

import { useSyncExternalStore, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  getDashboardDataIssues,
  subscribeDashboardDataIssues,
} from '@/lib/dashboard/dataIssues';

export function DashboardDataIssueNotice() {
  const issues = useSyncExternalStore(
    subscribeDashboardDataIssues,
    getDashboardDataIssues,
    () => [],
  );
  const [retrying, setRetrying] = useState(false);
  if (!issues.length) return null;

  const primary = issues[0];
  if (!primary) return null;
  const retry = async () => {
    setRetrying(true);
    try {
      await Promise.all(issues.map((issue) => issue.retry()));
    } finally {
      setRetrying(false);
    }
  };

  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label="Dashboard data issue"
      className="fixed bottom-3 left-3 z-[80] flex max-w-[min(26rem,calc(100vw-1.5rem))] items-start gap-3 rounded-xl border border-amber-500/35 bg-background/95 p-3 text-foreground shadow-xl backdrop-blur-md sm:bottom-5 sm:left-5"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{primary.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{primary.description}</p>
        {issues.length > 1 && (
          <p className="mt-1 text-xs text-muted-foreground">+ {issues.length - 1} other dashboard {issues.length === 2 ? 'issue' : 'issues'}</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => void retry()}
        disabled={retrying}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
        Retry
      </button>
    </aside>
  );
}
