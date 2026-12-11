"use client";

import * as React from "react";

import Link from "next/link";

import { toast } from "sonner";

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
import { useTargetPins } from "@/hooks/use-target-pins";
import { api } from "@/lib/api";
import { ago, type Engagement, runLabel } from "@/lib/engagements";
import {
  exemptList,
  HOST_KINDS,
  hostLabel,
  hostTitle,
  KIND_LABEL,
  PIN_STATUS,
  pinUnix,
  type RunPin,
  revokeOutcome,
  SCOPE_DECIDED,
  scopeRowOf,
  scopeRowValue,
  stillCovered,
  uniqueRows,
} from "@/lib/target-pins";
import type { TaskScopeRow } from "@/lib/types";

type PinFilter = "active" | "scope" | "human" | "past" | "all";

const ROW_LIMIT = 12;

export interface TargetSummary {
  active: number;
  byScope: number;
}

function matches(pin: RunPin, filter: PinFilter): boolean {
  const active = pin.status === "active";
  if (filter === "active") return active;
  if (filter === "scope") return active && pin.decided_by === SCOPE_DECIDED;
  if (filter === "human") return active && pin.decided_by !== SCOPE_DECIDED;
  if (filter === "past") return !active;
  return true;
}

/**
 * Targets: the hosts the target gate lets this engagement's runs reach. A manual scope row of a run authorizes the
 * hosts it covers, so the gate pins them itself (decided_by "scope"); any other host waits for a human approval.
 * Built on GET /api/target-pins?task_id=… (one call for all runs; one call per run on a backend without it).
 * `refreshKey`: a change reloads the pins at once (the view bumps it after a gate decision, which pins the host).
 */
export function TargetsPanel({
  engagement,
  onSummary,
  refreshKey = 0,
}: {
  engagement: Engagement;
  onSummary?: (summary: TargetSummary) => void;
  refreshKey?: number;
}) {
  const runs = engagement.tasks;
  const runKey = runs.map((t) => t.id).join(",");
  const runById = new Map(runs.map((t) => [String(t.id), t]));
  const { pins, rows: allRows, exempt, loaded, reload } = useTargetPins(runKey);
  const rows = React.useMemo(() => uniqueRows(allRows), [allRows]);
  React.useEffect(() => {
    if (refreshKey > 0) void reload();
  }, [refreshKey, reload]);

  const active = pins.filter((p) => p.status === "active");
  const byScope = active.filter((p) => p.decided_by === SCOPE_DECIDED).length;
  React.useEffect(() => {
    onSummary?.({ active: active.length, byScope });
  }, [active.length, byScope, onSummary]);

  // manual rows authorize; agent and recon rows are recorded only (one tag per kind and value)
  const authorizing = React.useMemo(() => {
    const seen = new Map<string, TaskScopeRow>();
    for (const row of rows) {
      if (row.source !== "manual" || !HOST_KINDS.has(row.kind)) continue;
      const key = `${row.kind} ${scopeRowValue(row)}`;
      if (!seen.has(key)) seen.set(key, row);
    }
    return [...seen.values()];
  }, [rows]);
  const recorded = rows.filter((row) => row.source !== "manual").length;

  const [filter, setFilter] = React.useState<PinFilter>("active");
  const count = (f: PinFilter) => pins.filter((p) => matches(p, f)).length;
  const shown = pins.filter((p) => matches(p, filter));
  // a run can hold dozens of pins: show the newest few, the rest on request
  const [expanded, setExpanded] = React.useState(false);
  const visible = expanded ? shown : shown.slice(0, ROW_LIMIT);

  // ---- revoke
  const [revoking, setRevoking] = React.useState<RunPin | null>(null);
  const [busy, setBusy] = React.useState(false);
  const revoke = async (pin: RunPin) => {
    setBusy(true);
    try {
      await api.revokeTaskTargetPin(pin.runId, pin.id);
      toast.success(`Revoked ${hostLabel(pin)}`);
    } catch (e) {
      toast.error(`Revoke failed: ${(e as Error).message}`);
    }
    setBusy(false);
    setRevoking(null);
    await reload();
  };
  const covered = revoking ? stillCovered(revoking, rows) : false;

  const filters: [PinFilter, string][] = [
    ["active", "Active"],
    ["scope", "By scope"],
    ["human", "Approved"],
    ["past", "Past"],
    ["all", "All"],
  ];

  return (
    <section className="aec-panel nv-targets" aria-labelledby="nv-targets-h">
      <div className="aec-head">
        <div>
          <p className="aec-kicker">
            <b>TARGET GATE</b>
            <span>PINS</span>
          </p>
          <h2 className="aec-h" id="nv-targets-h">
            Targets
          </h2>
        </div>
        <span className="aec-count">
          <b>{active.length}</b> pinned · <b>{byScope}</b> by scope
        </span>
      </div>
      <div className="nv-sync nv-gate">
        <span className={authorizing.length ? "nv-sync__dot" : "nv-sync__dot is-off"} aria-hidden="true" />
        {authorizing.length ? (
          <span>
            <b>Manual scope</b> pins the hosts it covers without asking (block rules still win):
            <span className="nv-tags nv-gate__rows">
              {authorizing.map((row) => (
                <span key={row.id} className="nv-tag" title={row.reason || undefined}>
                  <i>{KIND_LABEL[row.kind] ?? row.kind}</i>
                  {scopeRowValue(row)}
                </span>
              ))}
            </span>
          </span>
        ) : (
          <span>
            <b>No manual scope rows</b>: every new host waits for your approval.
          </span>
        )}
        {exempt.length > 0 && (
          <span className="nv-gate__note" title={exemptList(exempt)}>
            {exempt.length} {exempt.length === 1 ? "host is" : "hosts are"} exempt from the gate (stored or derived,
            such as the LLM gateway) and never show up here.
          </span>
        )}
        {recorded > 0 && (
          <span className="nv-gate__note">
            {recorded} {recorded === 1 ? "row" : "rows"} from the agent or recon {recorded === 1 ? "is" : "are"}{" "}
            recorded only and {recorded === 1 ? "doesn't" : "don't"} authorize.
          </span>
        )}
      </div>
      <div className="nv-filters">
        {filters
          .filter(([f]) => f === "active" || f === "all" || count(f) > 0)
          .map(([f, label]) => (
            <button key={f} className="aec-chip" type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {label} <b>{count(f)}</b>
            </button>
          ))}
      </div>
      <div className="aec-tablewrap">
        <table className="aec-table aec-table--dense">
          <thead>
            <tr>
              <th scope="col">Host</th>
              <th scope="col">Decided</th>
              <th scope="col">Run</th>
              <th scope="col">Status</th>
              <th scope="col" className="r">
                Pinned
              </th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((pin) => {
              const st = PIN_STATUS[pin.status] ?? PIN_STATUS.active;
              const scoped = pin.decided_by === SCOPE_DECIDED;
              const run = runById.get(pin.runId);
              return (
                <tr key={`${pin.runId}-${pin.id}`} className={pin.status === "active" ? undefined : "nv-past"}>
                  <td className="m nv-host" title={hostTitle(pin)}>
                    <span>{pin.host}</span>
                    {pin.port ? (
                      <span className="nv-host__p">:{pin.port}</span>
                    ) : (
                      <span className="nv-host__p"> · any port</span>
                    )}
                    {pin.name_only_effective && !scoped && <span className="nv-led nv-led--out">name only</span>}
                  </td>
                  <td className="nv-decided" title={pin.decided_from || undefined}>
                    {scoped ? (
                      <>
                        <span className="nv-led nv-led--in">scope</span>
                        <span className="nv-decided__w">{scopeRowOf(pin)}</span>
                      </>
                    ) : (
                      <span className="nv-decided__w">approved by {pin.decided_by || "someone"}</span>
                    )}
                  </td>
                  <td className="m nv-asset">
                    <Link href={`/function/tasks/detail?id=${encodeURIComponent(pin.runId)}&tab=intercept`}>
                      {run ? runLabel(run, engagement.slug) : "run"} · {pin.runId}
                    </Link>
                  </td>
                  <td title={pin.revoked_reason ? `revoked by ${pin.revoked_reason.replace(/_/g, " ")}` : undefined}>
                    <span className={`aec-st aec-st--${st.chip}`}>
                      <span className="aec-st__g" aria-hidden="true">
                        {st.glyph}
                      </span>
                      {st.label}
                    </span>
                  </td>
                  <td className="m r" title={pin.created_at}>
                    {ago(pinUnix(pin.created_at))}
                  </td>
                  <td className="r">
                    {pin.status === "active" && (
                      <button
                        className="nv-push"
                        type="button"
                        disabled={busy}
                        aria-label={`Revoke the pin on ${hostLabel(pin)}`}
                        onClick={() => setRevoking(pin)}
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="nv-none">
                  {loaded ? emptyLine(filter, pins.length) : "Reading the pins…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {shown.length > ROW_LIMIT && (
        <div className="nv-more">
          <button className="aec-chip" type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show fewer" : `Show all ${shown.length}`}
          </button>
        </div>
      )}

      <AlertDialog open={revoking !== null} onOpenChange={(open) => !open && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke the pin on {revoking ? hostLabel(revoking) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              {covered ? (
                <>
                  The manual scope row {revoking ? scopeRowOf(revoking) : ""} still covers this host, so the gate pins
                  it again on the next call. To stop that, remove the row on the run&apos;s{" "}
                  <Link href={`/function/tasks/detail?id=${encodeURIComponent(revoking?.runId ?? "")}&tab=overview`}>
                    Overview
                  </Link>{" "}
                  tab.
                </>
              ) : (
                (revoking && revokeOutcome(revoking, rows)) || ""
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => revoking && void revoke(revoking)}>
              {covered ? "Revoke anyway" : "Revoke"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function emptyLine(filter: PinFilter, total: number): string {
  if (total === 0) return "No host pinned yet: the gate pins a host once it is approved or covered by manual scope.";
  if (filter === "active") return "No active pins.";
  return "No pins match.";
}
