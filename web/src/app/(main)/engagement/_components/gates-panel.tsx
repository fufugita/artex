"use client";

import * as React from "react";

import { toast } from "sonner";

import { useConsoleEra } from "@/hooks/use-console-era";
import { api } from "@/lib/api";
import type { InterceptPending } from "@/lib/types";

/**
 * Gates — the Dramatic Beat (design law 17-19).
 * Renders pending approval requests in æ-CONSOLE kit markup. Approve is
 * deliberate: reject is the first action; Enter never approves.
 * With `taskIds`, only the gates those runs asked for (one engagement's).
 */
export function GatesPanel({
  taskIds,
  onCount,
  onDecided,
  hideWhenEmpty = false,
}: {
  taskIds?: readonly string[];
  onCount?: (count: number) => void;
  // after a decision went through (an approval pins the host: the view reloads its pins)
  onDecided?: (decision: "allowed" | "denied") => void;
  hideWhenEmpty?: boolean;
} = {}) {
  const era = useConsoleEra();
  const [all, setAll] = React.useState<InterceptPending[]>([]);
  const scope = taskIds?.join(",");
  const pending = React.useMemo(() => {
    if (scope === undefined) return all;
    const only = new Set(scope.split(","));
    return all.filter((p) => only.has(String(p.task_id ?? "")));
  }, [all, scope]);
  React.useEffect(() => {
    onCount?.(pending.length);
  }, [pending.length, onCount]);
  const [loaded, setLoaded] = React.useState(false);
  const [busy, setBusy] = React.useState<number | null>(null);

  // with runs: the backend filters (task_id=a,b,c); the client filter above stays for a backend that does not
  const refresh = React.useCallback(() => {
    api
      .interceptPending(scope ? scope.split(",") : undefined)
      .then((r) => {
        setAll(r);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, [scope]);

  React.useEffect(() => {
    refresh();
    const iv = setInterval(refresh, 10000);
    return () => clearInterval(iv);
  }, [refresh]);

  const decide = async (id: number, decision: "allowed" | "denied") => {
    setBusy(id);
    try {
      await api.interceptDecide(id, decision);
      toast.success(decision === "allowed" ? "Approved" : "Denied");
      refresh();
      onDecided?.(decision);
    } catch (e) {
      toast.error(`Decision failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  if (hideWhenEmpty && pending.length === 0) return null;
  if (!loaded) {
    return (
      <div className="ae-era" data-era={era} data-mode="dark">
        <section className="aec-panel">
          <p className="aec-lede">reading the gates…</p>
        </section>
      </div>
    );
  }
  if (pending.length === 0) {
    return (
      <div className="ae-era" data-era={era} data-mode="dark">
        <section className="aec-panel">
          <div className="aec-head">
            <div>
              <p className="aec-kicker">■ GATES · YOUR CALL</p>
              <h2 className="aec-h">Approvals</h2>
            </div>
            <span className="aec-count">0 waiting</span>
          </div>
          <p className="aec-lede">Nothing needs you. The run is autonomous within scope.</p>
        </section>
      </div>
    );
  }
  return (
    <div className="ae-era" data-era={era} data-mode="dark">
      {pending.map((p, i) => (
        <section className="aec-gate aec-gate--big" key={p.id} aria-labelledby={`gate-${p.id}`}>
          <span className="aec-gate__deco" aria-hidden="true" />
          <div className="aec-gate__body">
            <p className="aec-kicker">
              <b>
                ■ GATE {i + 1}/{pending.length}
              </b>
              <span>SYNK DIVE · YOUR CALL</span>
              <span>{p.reason || "approval requested"}</span>
            </p>
            <h2 className="aec-gate__t" id={`gate-${p.id}`}>
              {p.tool_name || `Approval ${p.id}`}
            </h2>
            {p.tool_input ? <code className="aec-plate">{JSON.stringify(p.tool_input).slice(0, 400)}</code> : null}
            <span className="aec-gate__meta">
              {p.task_id ? `task ${p.task_id} · ` : ""}
              {p.agent_name ? `${p.agent_name} · ` : ""}
              asked {p.created_at || "recently"}
              {p.risk ? ` · risk ${p.risk.level} (${p.risk.score})` : ""}
            </span>
          </div>
          <div className="aec-gate__acts">
            <button className="aec-gbtn" type="button" disabled={busy === p.id} onClick={() => decide(p.id, "denied")}>
              Reject <kbd>R</kbd>
            </button>
            <button
              className="aec-gbtn aec-gbtn--go"
              type="button"
              disabled={busy === p.id}
              onClick={() => decide(p.id, "allowed")}
            >
              Approve <kbd>A</kbd>
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
