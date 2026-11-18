"use client";

import * as React from "react";

import { useConsoleEra } from "@/hooks/use-console-era";

type EngagementFinding = {
  id: string;
  title: string;
  severity: string;
  target: string;
  status: string;
  source?: string;
  verified?: boolean;
};

type EngagementState = {
  manifest: { name: string; status: string; targets?: string[] };
  scope: { targets: string[]; exclusions: string[] };
  findings: EngagementFinding[];
};

/**
 * naevis engagement readout. Reads the engagement workspace through the
 * `naevis serve` bridge API (default http://127.0.0.1:9876 — same origin
 * when tunneled; configurable via NEXT_PUBLIC_NAEVIS_BRIDGE env).
 * Renders in æ-CONSOLE kit markup (aec-* classes from console.css).
 */
export function EngagementPanel() {
  const era = useConsoleEra();
  const [state, setState] = React.useState<EngagementState | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [spend, setSpend] = React.useState<number | null>(null);

  React.useEffect(() => {
    const base = (typeof process !== "undefined" && process.env.NEXT_PUBLIC_NAEVIS_BRIDGE) || "http://127.0.0.1:9876";
    fetch(`${base}/`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`bridge ${r.status}`))))
      .then(setState)
      .catch((e) => setError(e.message));
    fetch(`${base}/spend`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`spend ${r.status}`))))
      .then((d) => setSpend(d.spend_usd ?? null))
      .catch(() => setSpend(null));
  }, []);

  if (error) {
    return (
      <div className="ae-era" data-era={era} data-mode="dark">
        <section className="aec-panel">
          <div className="aec-head">
            <div>
              <p className="aec-kicker">NAEVIS ENGAGEMENT</p>
              <h2 className="aec-h">Engagement</h2>
            </div>
          </div>
          <p className="aec-lede">bridge API unreachable ({error}). Run `naevis serve` in the engagement dir.</p>
        </section>
      </div>
    );
  }
  if (!state) {
    return (
      <div className="ae-era" data-era={era} data-mode="dark">
        <section className="aec-panel">
          <p className="aec-lede">reading engagement state…</p>
        </section>
      </div>
    );
  }
  const verified = state.findings.filter((f) => f.verified).length;
  return (
    <div className="ae-era" data-era={era} data-mode="dark">
      <section className="aec-panel">
        <div className="aec-head">
          <div>
            <p className="aec-kicker">NAEVIS ENGAGEMENT</p>
            <h2 className="aec-h">{state.manifest.name}</h2>
          </div>
          <span className="aec-count">
            <b>
              {verified}/{state.findings.length}
            </b>{" "}
            verified
            {spend !== null ? ` · $${spend} spent` : ""}
          </span>
        </div>
        <dl className="aec-meta">
          <dt>Targets</dt>
          <dd>{(state.scope.targets || []).join(", ") || "—"}</dd>
          <dt>Exclusions</dt>
          <dd>{(state.scope.exclusions || []).join(", ") || "none"}</dd>
          <dt>Status</dt>
          <dd>{state.manifest.status}</dd>
        </dl>
        <div className="aec-tablewrap">
          <table className="aec-table">
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Finding</th>
                <th scope="col">Target</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {state.findings.map((f) => (
                <tr key={f.id}>
                  <td>
                    <span className={`aec-sev aec-sev--${f.severity}`}>
                      <i aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </i>
                      {f.severity}
                    </span>
                  </td>
                  <td>{f.title}</td>
                  <td className="m">{f.target}</td>
                  <td>{f.verified ? "✓ VERIFIED" : f.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
