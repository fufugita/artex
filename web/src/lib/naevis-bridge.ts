import type { Finding } from "@/lib/types";

// The `naevis serve` bridge serves ONE engagement vault: the one it was started in. Its findings are the
// operator's ledger; ARTEX findings reach it through POST /finding ("Push to naevis").
//
// Port 9877, not 9876: Burp Suite's MCP bridge binds 9876 on any host running it, and a console pointed
// there talks to Burp's proxy tool list instead of the ledger (readLedger returns a parse error, and
// POST /finding lands nowhere). 9877 is free of collisions in this fleet; override per host with
// NEXT_PUBLIC_NAEVIS_BRIDGE when the bridge runs elsewhere (e.g. over the tailnet from nixos).
export const NAEVIS_BRIDGE = process.env.NEXT_PUBLIC_NAEVIS_BRIDGE || "http://127.0.0.1:9877";

export interface LedgerFinding {
  id: string;
  title: string;
  severity: string;
  target: string;
  status: string;
  source?: string;
  verified?: boolean;
  // The ARTEX finding a row came from (its finding_id, digits). The naevis-bridge notify channel and
  // task sync write it; rows pushed by hand before the channel (F001-F017) have none.
  artex_id?: string;
}

export interface LedgerState {
  manifest: { name?: string; status?: string; targets?: string[] };
  scope: { targets: string[]; exclusions: string[] };
  findings: LedgerFinding[];
}

export async function readLedger(): Promise<LedgerState> {
  const r = await fetch(`${NAEVIS_BRIDGE}/`);
  if (!r.ok) throw new Error(`bridge ${r.status}`);
  const state = (await r.json()) as LedgerState;
  return {
    manifest: state.manifest ?? { name: "", status: "" },
    scope: { targets: state.scope?.targets ?? [], exclusions: state.scope?.exclusions ?? [] },
    findings: Array.isArray(state.findings) ? state.findings : [],
  };
}

export async function readSpend(): Promise<number | null> {
  const r = await fetch(`${NAEVIS_BRIDGE}/spend`);
  if (!r.ok) return null;
  const d = (await r.json()) as { spend_usd?: number };
  return typeof d.spend_usd === "number" ? d.spend_usd : null;
}

// The same title and target "Push to naevis" sends, so a pushed finding matches its ledger row.
export function findingTitle(f: Pick<Finding, "name" | "vulnclass">): string {
  return f.name || f.vulnclass;
}

export function findingTarget(f: Pick<Finding, "assets">): string {
  return f.assets?.[0]?.label || "unknown";
}

export async function pushFinding(f: Finding): Promise<string> {
  const r = await fetch(`${NAEVIS_BRIDGE}/finding`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      title: findingTitle(f),
      severity: f.severity,
      target: findingTarget(f),
      evidence: f.evidence,
    }),
  });
  const d = (await r.json().catch(() => ({}))) as { ok?: boolean; id?: string; error?: string };
  if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d.id ?? "";
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function ledgerKey(title: string, target: string): string {
  return `${norm(title)}|${norm(target)}`;
}

// The vault the bridge serves belongs to the engagement whose slug its manifest name carries, as the whole name or
// as one of its words ("eagro", "naevis:eagro", "eagro staging", "eagro-2026q4" all serve "eagro"; "eagro2" does not).
export function ledgerServes(state: LedgerState | null, slug: string): boolean {
  if (!state || !slug) return false;
  const name = norm(state.manifest.name ?? "").replace(/^naevis:\s*/, "");
  const words = (re: RegExp) => name.split(re).filter(Boolean);
  if (name === slug || words(/[\s:/|·]+/).includes(slug)) return true;
  return /^[a-z0-9]+$/.test(slug) && words(/[^a-z0-9]+/).includes(slug);
}

export interface LedgerMatch {
  byFinding: Map<string, LedgerFinding>; // ARTEX finding id → its ledger row
  ledgerOnly: LedgerFinding[]; // ledger rows no ARTEX finding accounts for
}

// Pairs ARTEX findings with ledger rows: first on the ARTEX id a row carries (artex_id = the finding's
// finding_id). Rows without an id (pushed by hand before the channel) are paired on title + target, then
// on a title only one of them carries. A row with an id belongs to that finding alone, even when the
// finding is not in this list.
export function matchLedger(findings: Finding[], ledger: LedgerFinding[]): LedgerMatch {
  const byArtexId = new Map<string, LedgerFinding>();
  const byKey = new Map<string, LedgerFinding>();
  const byTitle = new Map<string, LedgerFinding[]>();
  for (const row of ledger) {
    if (row.artex_id) {
      byArtexId.set(String(row.artex_id), row);
      continue;
    }
    byKey.set(ledgerKey(row.title, row.target), row);
    const t = norm(row.title);
    byTitle.set(t, [...(byTitle.get(t) ?? []), row]);
  }
  const used = new Set<LedgerFinding>();
  const byFinding = new Map<string, LedgerFinding>();
  for (const f of findings) {
    const row = f.finding_id ? byArtexId.get(String(f.finding_id)) : undefined;
    if (row && !used.has(row)) {
      byFinding.set(f.id, row);
      used.add(row);
    }
  }
  for (const f of findings) {
    if (byFinding.has(f.id)) continue;
    const exact = byKey.get(ledgerKey(findingTitle(f), findingTarget(f)));
    if (exact && !used.has(exact)) {
      byFinding.set(f.id, exact);
      used.add(exact);
    }
  }
  for (const f of findings) {
    if (byFinding.has(f.id)) continue;
    const rows = (byTitle.get(norm(findingTitle(f))) ?? []).filter((r) => !used.has(r));
    if (rows.length === 1) {
      byFinding.set(f.id, rows[0]);
      used.add(rows[0]);
    }
  }
  return { byFinding, ledgerOnly: ledger.filter((r) => !used.has(r)) };
}
