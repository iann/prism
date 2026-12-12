export interface DashboardDataIssue {
  id: string;
  key: string;
  title: string;
  description: string;
  retry: () => void | Promise<void>;
}

const issues = new Map<string, DashboardDataIssue>();
const listeners = new Set<() => void>();
let snapshot: DashboardDataIssue[] = [];

function publish() {
  snapshot = Array.from(issues.values());
  listeners.forEach((listener) => listener());
}

export function reportDashboardDataIssue(issue: DashboardDataIssue) {
  issues.set(issue.id, issue);
  publish();
}

export function clearDashboardDataIssue(id: string) {
  if (!issues.delete(id)) return;
  publish();
}

export function subscribeDashboardDataIssues(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDashboardDataIssues() {
  return snapshot;
}
