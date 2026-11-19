import type { Task } from "@/lib/types";

// An engagement is the set of runs (tasks) that `naevis task-start` created for one vault: every task named
// `naevis:<slug>`. Anything after the slug (`naevis:acme:recon`, `naevis:acme retest`) stays in the same engagement.
// Tasks without the prefix are grouped as "Unassigned runs".
export const UNASSIGNED_ENGAGEMENT = "__unassigned";

export type EngagementStatus = "running" | "queued" | "paused" | "done" | "failed" | "idle";

export interface EngagementFindingCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
  total: number;
}

export interface Engagement {
  slug: string;
  name: string;
  tasks: Task[]; // newest first
  primary: Task | null; // the run the engagement links open: the live one, else the newest
  status: EngagementStatus;
  findings: EngagementFindingCounts;
  lastActivity: number; // unix seconds
}

const PREFIX = /^naevis:\s*([^\s:/|·]+)/i;

export function engagementSlug(task: Pick<Task, "name">): string | null {
  const match = (task.name ?? "").match(PREFIX);
  return match ? match[1].toLowerCase() : null;
}

function isLive(task: Task): boolean {
  return (task.status === "running" && !task.paused) || task.status === "queued" || Boolean(task.queued);
}

function statusOf(tasks: Task[]): EngagementStatus {
  if (tasks.some((t) => t.status === "running" && !t.paused)) return "running";
  if (tasks.some((t) => t.status === "queued" || t.queued)) return "queued";
  if (tasks.some((t) => t.status === "paused" || t.paused)) return "paused";
  if (tasks.some((t) => t.status === "failed" || t.status === "timeout")) return "failed";
  if (tasks.length > 0 && tasks.every((t) => t.status === "done")) return "done";
  return "idle";
}

// The task status vocabulary (StatusBadge domain "task") for an engagement's status.
export function engagementTaskStatus(status: EngagementStatus): string {
  return status === "idle" ? "created" : status;
}

export function groupEngagements(tasks: Task[]): Engagement[] {
  const bySlug = new Map<string, Task[]>();
  for (const task of tasks) {
    const slug = engagementSlug(task) ?? UNASSIGNED_ENGAGEMENT;
    bySlug.set(slug, [...(bySlug.get(slug) ?? []), task]);
  }
  const engagements: Engagement[] = [];
  for (const [slug, list] of bySlug) {
    const sorted = [...list].sort((a, b) => (b.created_unix ?? 0) - (a.created_unix ?? 0));
    const findings: EngagementFindingCounts = { critical: 0, high: 0, medium: 0, low: 0, total: 0 };
    for (const task of sorted) {
      findings.critical += task.findings?.critical ?? 0;
      findings.high += task.findings?.high ?? 0;
      findings.medium += task.findings?.medium ?? 0;
      findings.low += task.findings?.low ?? 0;
    }
    findings.total = findings.critical + findings.high + findings.medium + findings.low;
    engagements.push({
      slug,
      name: slug === UNASSIGNED_ENGAGEMENT ? "Unassigned runs" : slug,
      tasks: sorted,
      primary: sorted.find(isLive) ?? sorted[0] ?? null,
      status: statusOf(sorted),
      findings,
      lastActivity: Math.max(0, ...sorted.map((t) => t.last_activity_unix || t.created_unix || 0)),
    });
  }
  const rank = (e: Engagement) => {
    if (e.slug === UNASSIGNED_ENGAGEMENT) return 3;
    if (e.status === "running" || e.status === "queued") return 0;
    return e.status === "paused" ? 1 : 2;
  };
  return engagements.sort(
    (a, b) => rank(a) - rank(b) || b.lastActivity - a.lastActivity || a.slug.localeCompare(b.slug),
  );
}

// A run's name inside its engagement: "naevis:acme recon" → "recon", "naevis:acme" → "main run".
export function runLabel(task: Pick<Task, "name" | "description">, slug: string): string {
  const name = [task.name, task.description].find(Boolean) ?? "";
  if (slug === UNASSIGNED_ENGAGEMENT) return name || "untitled run";
  const rest = name
    .replace(/^naevis:\s*/i, "")
    .slice(slug.length)
    .replace(/^[\s:/|·]+/, "");
  return rest || "main run";
}

// Short relative time for unix seconds ("now", "4m", "3h", "2d").
export function ago(unix?: number): string {
  if (!unix) return "—";
  const s = Math.max(0, Math.floor(Date.now() / 1000) - unix);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
