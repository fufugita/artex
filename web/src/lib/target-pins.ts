import type { TargetExemption, TargetPin, TaskScopeRow } from "@/lib/types";

// Target pins (GET /api/tasks/{id}/target-pins): the hosts the target gate lets a run reach. A human approval stores
// the approver in decided_by; a pin the gate wrote itself because a manual scope row covers the host has decided_by
// "scope" and names that row in decided_from (intercept/target_scope_pin.go).
export const SCOPE_DECIDED = "scope";

// The scope row kinds that name hosts. Only these, and only rows added by hand, let the gate pin what they cover
// (ScopeHostMatches): company, icp and keyword rows authorize nothing; agent and auto rows are recorded only.
export const HOST_KINDS = new Set<string>(["root_domain", "subdomain", "ip", "cidr"]);

export const KIND_LABEL: Record<string, string> = {
  company: "company",
  root_domain: "domain",
  subdomain: "host",
  ip: "ip",
  cidr: "range",
  icp: "icp",
  keyword: "keyword",
};

export const PIN_STATUS: Record<TargetPin["status"], { chip: string; glyph: string; label: string }> = {
  active: { chip: "done", glyph: "◆", label: "Pinned" },
  superseded: { chip: "queued", glyph: "↻", label: "Replaced" },
  revoked: { chip: "fail", glyph: "✗", label: "Revoked" },
};

// A pin with the run it belongs to.
export interface RunPin extends TargetPin {
  runId: string;
}

export function authorizesGate(row: TaskScopeRow): boolean {
  return row.source === "manual" && HOST_KINDS.has(row.kind);
}

export function scopeRowValue(row: TaskScopeRow): string {
  return [row.domain, row.net, row.value, row.company_name].find(Boolean) ?? "";
}

export function pinUnix(ts?: string): number {
  const ms = ts ? Date.parse(ts) : Number.NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

// The scope row a scope pin names: "naevis scope root_domain acme.com (source: manual)" → root_domain, acme.com
function scopeNote(pin: TargetPin): { kind: string; value: string } {
  const row = pin.decided_from.replace(/^naevis scope\s*/i, "").replace(/\s*\(source:[^)]*\)\s*$/, "");
  const [kind = "", ...rest] = row.split(" ");
  return { kind, value: rest.join(" ") };
}

// "naevis scope root_domain acme.com (source: manual)" → "domain acme.com", named like the scope tags
export function scopeRowOf(pin: TargetPin): string {
  const { kind, value } = scopeNote(pin);
  if (value && KIND_LABEL[kind]) return `${KIND_LABEL[kind]} ${value}`;
  return [kind, value].filter(Boolean).join(" ");
}

// Scope rows of several runs, once each: a run lists the rows it inherits from its source runs too.
export function uniqueRows(rows: TaskScopeRow[]): TaskScopeRow[] {
  const seen = new Map<number, TaskScopeRow>();
  for (const row of rows) if (!seen.has(row.id)) seen.set(row.id, row);
  return [...seen.values()];
}

// Whether the manual row a scope pin names is still there: then revoking it only lasts until the next call.
export function stillCovered(pin: TargetPin, rows: TaskScopeRow[]): boolean {
  if (pin.decided_by !== SCOPE_DECIDED) return false;
  const { kind, value } = scopeNote(pin);
  return rows.some((row) => authorizesGate(row) && row.kind === kind && scopeRowValue(row) === value);
}

export function hostLabel(pin: TargetPin): string {
  return pin.port ? `${pin.host}:${pin.port}` : pin.host;
}

export function hostTitle(pin: TargetPin): string {
  const parts = [pin.port ? `${pin.host} port ${pin.port}` : `${pin.host}, every port`];
  if (pin.name_only_effective) parts.push("pinned by name: its addresses are not compared");
  else if (pin.pinned_ips?.length) parts.push(`pinned to ${pin.pinned_ips.join(", ")}`);
  return parts.join(" · ");
}

// What revoking a pin does: a scope pin comes back on the next call while its manual row still covers the host.
export function revokeOutcome(pin: TargetPin, rows: TaskScopeRow[]): string {
  if (stillCovered(pin, rows)) {
    return `The manual scope row ${scopeRowOf(pin)} still covers this host, so the gate pins it again on the next call. To stop that, remove the row on the run's Overview tab.`;
  }
  return "The next call to this host waits for your approval again, unless a manual scope row covers it.";
}

// Active first, newest first.
export function sortPins<T extends TargetPin>(pins: T[]): T[] {
  return [...pins].sort(
    (a, b) =>
      Number(b.status === "active") - Number(a.status === "active") || pinUnix(b.created_at) - pinUnix(a.created_at),
  );
}

// "llm-gateway.internal:443, search.internal:8080" for a title; the list is short (gateways, a few stored hosts).
export function exemptList(list: TargetExemption[]): string {
  return list.map((e) => (e.note ? `${e.host}:${e.port} (${e.note})` : `${e.host}:${e.port}`)).join(", ");
}
