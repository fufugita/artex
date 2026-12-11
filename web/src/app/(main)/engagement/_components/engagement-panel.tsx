"use client";

import * as React from "react";

import Link from "next/link";

import { toast } from "sonner";

import { StatusBadge } from "@/components/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useConsoleEra } from "@/hooks/use-console-era";
import { useEngagement } from "@/hooks/use-engagement";
import { type LedgerDelivery, useLedgerDeliveries } from "@/hooks/use-ledger-deliveries";
import { api } from "@/lib/api";
import { ago, type Engagement, runLabel, UNASSIGNED_ENGAGEMENT } from "@/lib/engagements";
import {
  findingTarget,
  findingTitle,
  type LedgerFinding,
  type LedgerState,
  ledgerServes,
  matchLedger,
  pushFinding,
  readLedger,
  readSpend,
} from "@/lib/naevis-bridge";
import { setVisibleInterval } from "@/lib/polling";
import type { Finding, Severity, VerificationStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

import { EngagementPicker } from "../../_components/engagement-picker";
import { GatesPanel } from "./gates-panel";
import { ReportExportMenu } from "./report-export-menu";
import { type TargetSummary, TargetsPanel } from "./targets-panel";

const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
const SEV_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const FINDINGS_PAGE = 100; // the findings API's page cap
const FINDINGS_MAX = 500; // pages read per refresh: at most 5

// The findings of all of an engagement's runs: one list (task_id=1,2,3), page by page up to FINDINGS_MAX.
// A finding from a run outside the list means the backend ignored the list (an older build answers with
// every finding), so the view reads one page per run instead, as it did before.
async function loadRunFindings(ids: readonly string[]): Promise<{ items: Finding[]; total: number }> {
  if (ids.length === 0) return { items: [], total: 0 };
  const want = new Set(ids);
  try {
    const items: Finding[] = [];
    let total = 0;
    for (let page = 1; page <= FINDINGS_MAX / FINDINGS_PAGE; page++) {
      const r = await api.findingsPage({ page, pageSize: FINDINGS_PAGE, task: ids.join(","), sort: "severity" });
      if (r.items.some((f) => !want.has(String(f.task_id ?? "")))) throw new Error("multi-run filter not applied");
      total = r.total;
      items.push(...r.items);
      if (items.length >= total || r.items.length < FINDINGS_PAGE) break;
    }
    return { items, total };
  } catch {
    const pages = await Promise.all(
      ids.map((task) =>
        api.findingsPage({ page: 1, pageSize: FINDINGS_PAGE, task, sort: "severity" }).catch(() => null),
      ),
    );
    return {
      items: pages.flatMap((p) => p?.items ?? []),
      total: pages.reduce((sum, p) => sum + (p?.total ?? 0), 0),
    };
  }
}

type LedgerFilter = "all" | "in" | "out" | "only";

const VERIFY: Record<string, { chip: string; glyph: string; label: string }> = {
  verified: { chip: "done", glyph: "✓", label: "Verified" },
  unverified: { chip: "wait", glyph: "●", label: "Unverified" },
  blocked: { chip: "held", glyph: "■", label: "Blocked" },
  false_positive: { chip: "fail", glyph: "✗", label: "False positive" },
  not_assessed: { chip: "queued", glyph: "æ", label: "Not assessed" },
};

function verifyChip(status?: VerificationStatus) {
  const v = VERIFY[status ?? "not_assessed"] ?? VERIFY.not_assessed;
  return (
    <span className={`aec-st aec-st--${v.chip}`}>
      <span className="aec-st__g" aria-hidden="true">
        {v.glyph}
      </span>
      {v.label}
    </span>
  );
}

function tsUnix(ts: string): number {
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

function fmtTokens(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(n);
}

function runTokens(e: Engagement): number {
  return e.tasks.reduce((sum, t) => sum + (t.tokens?.input_tokens ?? 0) + (t.tokens?.output_tokens ?? 0), 0);
}

function LedgerCell({
  compared,
  row,
  delivery,
  channel,
  canPush,
  busy,
  pushingThis,
  label,
  onPush,
}: {
  compared: boolean;
  row: LedgerFinding | undefined;
  delivery: LedgerDelivery | undefined;
  channel: string;
  canPush: boolean;
  busy: boolean;
  pushingThis: boolean;
  label: string;
  onPush: () => void;
}) {
  if (row) {
    return (
      <span className="nv-led nv-led--in" title={row.status}>
        <span aria-hidden="true">✓</span>
        {row.id}
      </span>
    );
  }
  if (delivery?.state === "sent") {
    return (
      <span className="nv-led nv-led--in" title={`${channel} sent it to the ledger ${ago(tsUnix(delivery.at))} ago`}>
        <span aria-hidden="true">✓</span>sent
      </span>
    );
  }
  if (delivery?.state === "pending" || delivery?.state === "sending") {
    return (
      <span className="nv-led nv-led--out" title={`${channel} is sending it to the ledger`}>
        <span aria-hidden="true">…</span>sending
      </span>
    );
  }
  const failed = delivery?.state === "failed";
  if (!canPush) {
    if (failed) {
      return (
        <span className="nv-led nv-led--fail" title={`${channel} could not deliver it; retry in Notifications`}>
          <span aria-hidden="true">✗</span>failed
        </span>
      );
    }
    return <span className="nv-led nv-led--none">{compared ? "not sent" : "—"}</span>;
  }
  return (
    <span className="nv-led-cell">
      <span className={failed ? "nv-led nv-led--fail" : "nv-led nv-led--out"}>
        <span aria-hidden="true">{failed ? "✗" : "○"}</span>
        {failed ? "Send failed" : "Not pushed"}
      </span>
      <button className="nv-push" type="button" disabled={busy} aria-label={label} onClick={onPush}>
        {pushingThis ? "…" : "Push"}
      </button>
    </span>
  );
}

/**
 * One engagement at a time: its runs, gates, scope, and one findings list where the ARTEX findings and the
 * naevis ledger (the vault `naevis serve` runs in) sit side by side. Rendered in æ-CONSOLE kit markup.
 */
export function EngagementPanel() {
  const era = useConsoleEra();
  const { current, select, loaded } = useEngagement();

  // ?e=<name> opens that engagement (links from elsewhere, bookmarks)
  React.useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("e");
    if (wanted) select(wanted.toLowerCase());
  }, [select]);

  if (!current) {
    return (
      <div className="ae-era nv-eng" data-era={era} data-mode="dark">
        <section className="aec-panel nv-empty">
          <div className="aec-head">
            <div>
              <p className="aec-kicker">
                <b>ENGAGEMENT</b>
              </p>
              <h2 className="aec-h">{loaded ? "No runs yet" : "Reading the runs…"}</h2>
            </div>
          </div>
          {loaded && (
            <p className="aec-lede">
              Run <code>naevis task-start</code> in an engagement vault: its runs are named{" "}
              <code>naevis:&lt;name&gt;</code> and show up here, one engagement at a time.
            </p>
          )}
        </section>
      </div>
    );
  }
  return <EngagementView key={current.slug} engagement={current} era={era} />;
}

function EngagementView({ engagement, era }: { engagement: Engagement; era: string }) {
  const runIds = React.useMemo(() => engagement.tasks.map((t) => String(t.id)), [engagement.tasks]);
  const runKey = runIds.join(",");

  // ---- ARTEX findings of this engagement's runs
  const [findings, setFindings] = React.useState<Finding[]>([]);
  const [findingTotal, setFindingTotal] = React.useState(0);
  const [findingsLoaded, setFindingsLoaded] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    const ids = runKey ? runKey.split(",") : [];
    const load = async () => {
      const { items, total } = await loadRunFindings(ids);
      if (!live) return;
      items.sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9) || tsUnix(b.ts) - tsUnix(a.ts));
      setFindings(items);
      setFindingTotal(total);
      setFindingsLoaded(true);
    };
    void load();
    const stop = setVisibleInterval(load, 20000);
    return () => {
      live = false;
      stop();
    };
  }, [runKey]);

  // ---- the naevis ledger (whatever vault `naevis serve` runs in)
  const [ledger, setLedger] = React.useState<LedgerState | null>(null);
  const [ledgerError, setLedgerError] = React.useState<string | null>(null);
  const [spend, setSpend] = React.useState<number | null>(null);
  const [checkedAt, setCheckedAt] = React.useState(0);
  const loadLedger = React.useCallback(async () => {
    try {
      setLedger(await readLedger());
      setLedgerError(null);
    } catch (e) {
      setLedger(null);
      setLedgerError((e as Error).message);
    }
    setCheckedAt(Math.floor(Date.now() / 1000));
    readSpend()
      .then(setSpend)
      .catch(() => setSpend(null));
  }, []);
  React.useEffect(() => {
    void loadLedger();
    return setVisibleInterval(loadLedger, 30000);
  }, [loadLedger]);

  const serves = engagement.slug !== UNASSIGNED_ENGAGEMENT && ledgerServes(ledger, engagement.slug);
  const match = React.useMemo(
    () => (serves && ledger ? matchLedger(findings, ledger.findings) : null),
    [serves, ledger, findings],
  );
  // ---- what the naevis-bridge notify channel delivered (ARTEX's own record of what reached the ledger)
  const deliveries = useLedgerDeliveries();
  const channelName = deliveries.channel ? deliveries.channel.name : "";
  const deliveryOf = React.useCallback(
    (f: Finding) => deliveries.byFinding.get(String(f.finding_id ?? f.id)),
    [deliveries.byFinding],
  );
  const inLedger = React.useCallback(
    (f: Finding) => Boolean(match?.byFinding.has(f.id)) || deliveryOf(f)?.state === "sent",
    [match, deliveryOf],
  );
  // the findings this view lists, as the handles the findings export takes
  const findingIds = React.useMemo(
    () => findings.map((f) => f.finding_id).filter((id): id is string => Boolean(id)),
    [findings],
  );
  // compared: something tells whether a finding is in the ledger (naevis serve on this vault, or the channel)
  const compared = match !== null || (deliveries.channel !== null && engagement.slug !== UNASSIGNED_ENGAGEMENT);
  const inLedgerCount = compared ? findings.filter(inLedger).length : 0;
  const sentHere = findings.filter((f) => deliveryOf(f)?.state === "sent").length;
  // Push is for what neither path delivered; a finding the channel is still sending is left alone
  const unpushed = React.useMemo(
    () =>
      match
        ? findings.filter((f) => {
            const state = deliveryOf(f)?.state;
            return !match.byFinding.has(f.id) && state !== "sent" && state !== "pending" && state !== "sending";
          })
        : [],
    [match, findings, deliveryOf],
  );

  // ---- pushing
  const [pushing, setPushing] = React.useState<ReadonlySet<string>>(new Set());
  const [confirmAll, setConfirmAll] = React.useState(false);
  const push = async (list: Finding[]) => {
    if (!serves || list.length === 0) return;
    setPushing(new Set(list.map((f) => f.id)));
    let ok = 0;
    let firstError = "";
    for (const f of list) {
      try {
        await pushFinding(f);
        ok++;
      } catch (e) {
        firstError ||= (e as Error).message;
      }
    }
    setPushing(new Set());
    if (ok > 0) toast.success(`Pushed ${ok} to the ${engagement.name} ledger`);
    if (firstError) toast.error(`naevis push failed: ${firstError}`);
    await loadLedger();
  };

  // ---- gates (GatesPanel polls; it reports the count for the KPI) and pins (TargetsPanel reports them)
  const [gateCount, setGateCount] = React.useState(0);
  const [pinned, setPinned] = React.useState<TargetSummary | null>(null);
  // a gate decision on this view pins (or not) a host: the Targets panel reloads right away
  const [pinsTick, setPinsTick] = React.useState(0);
  const bumpPins = React.useCallback(() => setPinsTick((n) => n + 1), []);

  // ---- assets of the newest live run
  const primaryId = engagement.primary ? String(engagement.primary.id) : "";
  const [assets, setAssets] = React.useState<Record<string, number> | null>(null);
  React.useEffect(() => {
    if (!primaryId) return;
    let live = true;
    api
      .assetCounts(primaryId)
      .then((r) => live && setAssets(r))
      .catch(() => live && setAssets(null));
    return () => {
      live = false;
    };
  }, [primaryId]);

  // ---- filters
  const [sev, setSev] = React.useState<"all" | Severity>("all");
  const [led, setLed] = React.useState<LedgerFilter>("all");
  const sevCount = (s: Severity) => findings.filter((f) => f.severity === s).length;
  const rows = findings.filter((f) => {
    if (sev !== "all" && f.severity !== sev) return false;
    if (!compared || led === "all") return led !== "only";
    if (led === "in") return inLedger(f);
    return led === "out" && !inLedger(f);
  });
  const ledgerOnly: LedgerFinding[] =
    match && (led === "all" || led === "only")
      ? match.ledgerOnly.filter((r) => sev === "all" || r.severity?.toLowerCase() === sev)
      : [];

  const verified = findings.filter((f) => f.verification_status === "verified").length;
  const live = engagement.tasks.filter((t) => t.status === "running" && !t.paused).length;
  const total = findingsLoaded ? findings.length : engagement.findings.total;
  const bar = (n: number) => (total ? `${(n / total) * 100}%` : "0%");

  let ledgerLine: React.ReactNode;
  if (engagement.slug === UNASSIGNED_ENGAGEMENT) {
    ledgerLine = <span>These runs carry no naevis: name, so they belong to no vault.</span>;
  } else if (!ledger) {
    ledgerLine = (
      <span>
        <b>naevis serve</b> is offline{ledgerError ? ` (${ledgerError})` : ""}. Start it in the {engagement.name} vault
        to compare with the ledger.
      </span>
    );
  } else if (!serves) {
    ledgerLine = (
      <span>
        <b>naevis serve</b> is on the <b>{ledger.manifest.name || "unnamed"}</b> vault, not {engagement.name}. Start it
        in the {engagement.name} vault to compare and push.
      </span>
    );
  } else {
    ledgerLine = (
      <span>
        <b>naevis serve</b> · {ledger.manifest.name} vault · <b>{inLedgerCount}</b> of {findings.length} in the ledger ·
        checked {ago(checkedAt) === "now" ? "just now" : `${ago(checkedAt)} ago`}
      </span>
    );
  }

  const tokens = runTokens(engagement);
  let ledgerKpi = "naevis serve offline";
  if (match) ledgerKpi = `${unpushed.length} to push · ${match.ledgerOnly.length} ledger only`;
  else if (compared) ledgerKpi = `sent by ${channelName}${deliveries.failed ? ` · ${deliveries.failed} failed` : ""}`;
  else if (ledger) ledgerKpi = `serving ${ledger.manifest.name || "another vault"}`;

  return (
    <div className="ae-era nv-eng" data-era={era} data-mode="dark">
      <header className="nv-head">
        <div className="nv-head__t">
          <p className="aec-kicker">
            <b>ENGAGEMENT</b>
            <span>{engagement.slug === UNASSIGNED_ENGAGEMENT ? "NO VAULT" : `NAEVIS:${engagement.slug}`}</span>
            <span>
              {engagement.tasks.length} {engagement.tasks.length === 1 ? "RUN" : "RUNS"}
            </span>
          </p>
          <h1 className="aec-title nv-title">{engagement.name}</h1>
        </div>
        <div className="nv-head__side">
          <EngagementPicker />
          {engagement.primary && (
            <Link className="ae-btn ae-btn--line ae-btn--sm" href={`/function/tasks/detail?id=${primaryId}`}>
              Open run
            </Link>
          )}
          {engagement.slug !== UNASSIGNED_ENGAGEMENT && (
            <ReportExportMenu engagement={engagement} findingIds={findingIds} />
          )}
        </div>
      </header>

      <div className="nv-kpis">
        <section className="aec-panel nv-kpi" aria-label="Findings">
          <p className="nv-kpi__k">
            <span>Findings</span>
            <span>ARTEX</span>
          </p>
          <p className="nv-kpi__v">{total}</p>
          <span className="nv-bars" aria-hidden="true">
            <i className="c" style={{ width: bar(sevCount("critical")) }} />
            <i className="h" style={{ width: bar(sevCount("high")) }} />
            <i className="m" style={{ width: bar(sevCount("medium")) }} />
            <i className="l" style={{ width: bar(sevCount("low")) }} />
          </span>
          <p className="nv-kpi__s">
            {SEVERITIES.filter((s) => sevCount(s) > 0)
              .map((s) => `${sevCount(s)} ${s === "medium" ? "med" : s}`)
              .join(" · ") || "none yet"}
          </p>
        </section>
        <section className="aec-panel nv-kpi" aria-label="Verified">
          <p className="nv-kpi__k">
            <span>Verified</span>
          </p>
          <p className="nv-kpi__v">
            {verified}
            <small>/{total}</small>
          </p>
          <p className="nv-kpi__s">{total - verified} not verified yet</p>
        </section>
        <section className="aec-panel nv-kpi" aria-label="In the naevis ledger">
          <p className="nv-kpi__k">
            <span>In ledger</span>
            <span>NAEVIS</span>
          </p>
          <p className="nv-kpi__v">
            {compared ? inLedgerCount : "—"}
            {compared && <small>/{findings.length}</small>}
          </p>
          <p className="nv-kpi__s">{ledgerKpi}</p>
        </section>
        <section className={cn("aec-panel nv-kpi", gateCount > 0 && "nv-kpi--gate")} aria-label="Gates">
          <p className="nv-kpi__k">
            <span>Gates</span>
          </p>
          <p className="nv-kpi__v">{gateCount}</p>
          <p className="nv-kpi__s">
            {gateCount ? "waiting on you" : "nothing waiting"}
            {pinned?.byScope ? ` · ${pinned.byScope} pinned by scope` : ""}
          </p>
        </section>
        <section className="aec-panel nv-kpi" aria-label="Runs">
          <p className="nv-kpi__k">
            <span>Runs</span>
          </p>
          <p className="nv-kpi__v">
            {live}
            <small>live</small>
          </p>
          <p className="nv-kpi__s">
            {fmtTokens(tokens)} tok{serves && spend !== null ? ` · $${spend}` : ""}
          </p>
        </section>
      </div>

      <GatesPanel taskIds={runIds} onCount={setGateCount} onDecided={bumpPins} hideWhenEmpty />

      <section className="aec-panel nv-finds" aria-labelledby="nv-finds-h">
        <div className="aec-head">
          <div>
            <p className="aec-kicker">
              <b>ARTEX</b>
              <span>+ NAEVIS LEDGER</span>
            </p>
            <h2 className="aec-h" id="nv-finds-h">
              Findings
            </h2>
          </div>
          <span className="aec-count">
            <b>{findings.length}</b>
            {findingTotal > findings.length ? ` of ${findingTotal}` : ""} found
            {match ? (
              <>
                {" "}
                · <b>{match.ledgerOnly.length}</b> ledger only
              </>
            ) : null}
          </span>
        </div>
        <div className="nv-sync">
          <span className={cn("nv-sync__dot", !serves && "is-off")} aria-hidden="true" />
          {ledgerLine}
          {deliveries.channel && engagement.slug !== UNASSIGNED_ENGAGEMENT && (
            <span className="nv-sync__auto">
              <b>{channelName}</b> sends each new finding to the ledger as it is found: <b>{sentHere}</b> of{" "}
              {findings.length} sent
              {deliveries.failed > 0 && (
                <>
                  {" "}
                  · <b>{deliveries.failed}</b> {deliveries.failed === 1 ? "delivery" : "deliveries"} failed,{" "}
                  <Link href="/system/notify">retry in Notifications</Link>
                </>
              )}
              .
            </span>
          )}
          <span className="nv-sync__end">
            <button className="ae-btn ae-btn--line ae-btn--sm" type="button" onClick={() => void loadLedger()}>
              Pull ledger
            </button>
            {serves && unpushed.length > 0 && (
              <button
                className="ae-btn ae-btn--signal ae-btn--sm"
                type="button"
                disabled={pushing.size > 0}
                onClick={() => setConfirmAll(true)}
              >
                Push {unpushed.length} to ledger
              </button>
            )}
            {serves && unpushed.length === 0 && findings.length > 0 && (
              <span className="nv-allin">✓ all in the ledger</span>
            )}
          </span>
        </div>
        <div className="nv-filters">
          <button className="aec-chip" type="button" aria-pressed={sev === "all"} onClick={() => setSev("all")}>
            All <b>{findings.length}</b>
          </button>
          {SEVERITIES.filter((s) => sevCount(s) > 0).map((s) => (
            <button key={s} className="aec-chip" type="button" aria-pressed={sev === s} onClick={() => setSev(s)}>
              {s === "medium" ? "Med" : s[0].toUpperCase() + s.slice(1)} <b>{sevCount(s)}</b>
            </button>
          ))}
          {compared && (
            <fieldset className="aec-seg nv-seg">
              <legend className="sr-only">Ledger</legend>
              {(
                [
                  ["all", "All"],
                  ["in", "In ledger"],
                  ["out", match ? "Not pushed" : "Not sent"],
                  ...(match ? ([["only", "Ledger only"]] as const) : []),
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={led === value} onClick={() => setLed(value)}>
                  {label}
                </button>
              ))}
            </fieldset>
          )}
        </div>
        <div className="aec-tablewrap">
          <table className="aec-table aec-table--dense">
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Finding</th>
                <th scope="col">Ledger</th>
                <th scope="col">Verified</th>
                <th scope="col">Asset</th>
                <th scope="col" className="r">
                  Found
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const row = match?.byFinding.get(f.id);
                const title = findingTitle(f);
                return (
                  <tr key={f.id}>
                    <td>
                      <StatusBadge domain="severity" value={f.severity} />
                    </td>
                    <td className="nv-name">
                      {f.finding_id ? (
                        <Link
                          href={`/function/findings/detail?id=${encodeURIComponent(f.finding_id)}${f.task_id ? `&context_task=${encodeURIComponent(f.task_id)}` : ""}`}
                        >
                          {title}
                        </Link>
                      ) : (
                        title
                      )}
                    </td>
                    <td>
                      <LedgerCell
                        compared={compared}
                        row={row}
                        delivery={deliveryOf(f)}
                        channel={channelName}
                        canPush={match !== null}
                        busy={pushing.size > 0}
                        pushingThis={pushing.has(f.id)}
                        label={`Push ${title} to the ${engagement.name} ledger`}
                        onPush={() => void push([f])}
                      />
                    </td>
                    <td>{verifyChip(f.verification_status)}</td>
                    <td className="m nv-asset" title={findingTarget(f)}>
                      {findingTarget(f)}
                    </td>
                    <td className="m r">{ago(tsUnix(f.ts))}</td>
                  </tr>
                );
              })}
              {ledgerOnly.map((r, i) => (
                <tr key={`ledger-${r.id}`} className={i === 0 ? "nv-only nv-only--first" : "nv-only"}>
                  <td>
                    {SEV_RANK[r.severity?.toLowerCase()] !== undefined ? (
                      <StatusBadge domain="severity" value={r.severity.toLowerCase()} />
                    ) : (
                      <span className="aec-count">{r.severity || "—"}</span>
                    )}
                  </td>
                  <td className="nv-name">{r.title}</td>
                  <td>
                    <span className="nv-led nv-led--only" title={r.status}>
                      <span aria-hidden="true">◇</span>
                      {r.id} · {r.verified ? "verified" : "ledger only"}
                    </span>
                  </td>
                  <td>
                    <span className="aec-count">not in ARTEX</span>
                  </td>
                  <td className="m nv-asset" title={r.target}>
                    {r.target}
                  </td>
                  <td className="m r">—</td>
                </tr>
              ))}
              {rows.length === 0 && ledgerOnly.length === 0 && (
                <tr>
                  <td colSpan={6} className="nv-none">
                    {findingsLoaded ? "No findings match." : "Reading the findings…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="nv-pair">
        <section className="aec-panel" aria-labelledby="nv-scope-h">
          <div className="aec-head">
            <div>
              <h2 className="aec-h" id="nv-scope-h">
                Scope
              </h2>
            </div>
            <span className="aec-count">{serves ? ".naevis/scope.json" : "from the run"}</span>
          </div>
          <div className="nv-pad">
            <dl className="aec-meta">
              {serves && ledger ? (
                <>
                  <dt>Targets</dt>
                  <dd>
                    <span className="nv-tags">
                      {ledger.scope.targets.length
                        ? ledger.scope.targets.map((t) => (
                            <span key={t} className="nv-tag">
                              {t}
                            </span>
                          ))
                        : "—"}
                    </span>
                  </dd>
                  <dt>Excluded</dt>
                  <dd>
                    <span className="nv-tags">
                      {ledger.scope.exclusions.length
                        ? ledger.scope.exclusions.map((t) => (
                            <span key={t} className="nv-tag nv-tag--x">
                              {t}
                            </span>
                          ))
                        : "none"}
                    </span>
                  </dd>
                </>
              ) : (
                <>
                  <dt>Goal</dt>
                  <dd className="nv-goal">{engagement.primary?.goal || engagement.primary?.description || "—"}</dd>
                </>
              )}
              {assets && (
                <>
                  <dt>Assets</dt>
                  <dd>
                    {Object.entries(assets)
                      .filter(([, n]) => n > 0)
                      .map(([kind, n]) => `${n} ${kind}`)
                      .join(" · ") || "none yet"}
                  </dd>
                </>
              )}
            </dl>
          </div>
        </section>

        <section className="aec-panel" aria-labelledby="nv-runs-h">
          <div className="aec-head">
            <div>
              <h2 className="aec-h" id="nv-runs-h">
                Runs
              </h2>
            </div>
            <span className="aec-count">
              <b>{live}</b> live · <b>{engagement.tasks.length}</b> in all
            </span>
          </div>
          <ul className="nv-runs">
            {engagement.tasks.map((t) => {
              const goals = t.goals_total ? Math.round(((t.goals_met ?? 0) / t.goals_total) * 100) : 0;
              return (
                <li key={t.id} className="nv-run">
                  <Link className="nv-run__n" href={`/function/tasks/detail?id=${encodeURIComponent(t.id)}`}>
                    {runLabel(t, engagement.slug)} · run {t.id}
                  </Link>
                  <StatusBadge domain="task" value={t.paused ? "paused" : t.status} />
                  <span className="nv-meter" aria-hidden="true">
                    <i style={{ width: `${goals}%` }} />
                  </span>
                  <span className="nv-run__m">
                    goals {t.goals_met ?? 0}/{t.goals_total ?? 0} ·{" "}
                    {fmtTokens((t.tokens?.input_tokens ?? 0) + (t.tokens?.output_tokens ?? 0))} tok · last{" "}
                    {ago(t.last_activity_unix || t.created_unix)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {engagement.slug !== UNASSIGNED_ENGAGEMENT && (
        <TargetsPanel engagement={engagement} onSummary={setPinned} refreshKey={pinsTick} />
      )}

      <AlertDialog open={confirmAll} onOpenChange={setConfirmAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Push {unpushed.length} {unpushed.length === 1 ? "finding" : "findings"} to the ledger?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They go into the {ledger?.manifest.name || engagement.name} vault that naevis serve is running in, each
              with its title, severity, target and evidence.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void push(unpushed)}>Push {unpushed.length}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
