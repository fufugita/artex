"use client";

import * as React from "react";

import { useConsoleEra } from "@/hooks/use-console-era";
import { CONSOLE_ERAS, setConsoleEra } from "@/lib/console-era";

type SynkHeaderProps = {
  synkPercent: number;
  gateCount: number;
  crumbs: string;
};

/**
 * æ-CONSOLE topbar: brand mark, SYNK line (four seat waves in/out of phase),
 * breadcrumb and the gate counter. Markup/classes come from the design kit
 * (css/aespa-core.css + css/console.css), loaded globally in layout.tsx.
 * The SYNK line collapses to a single white line at 100% and fans out as
 * seats diverge — amplitude scales with (100 - synkPercent).
 * The brand mark cycles the dark-ground eras; the whole app follows the era
 * on <html> (public/aec/css/savage-after-dark.css).
 */
export function SynkHeader({ synkPercent, gateCount, crumbs }: SynkHeaderProps) {
  const phase = React.useMemo(() => buildSynkPath(synkPercent), [synkPercent]);
  const era = useConsoleEra();

  const cycleEra = () => {
    setConsoleEra(CONSOLE_ERAS[(CONSOLE_ERAS.indexOf(era) + 1) % CONSOLE_ERAS.length]);
  };

  return (
    <div className="ae-era" data-era={era} data-mode="dark">
      <header className="aec-top">
        <button className="aec-brand" type="button" title={`era: ${era} (click to cycle)`} onClick={cycleEra}>
          æ
        </button>
        <span className="aec-world">{era === "savage" ? "savage after dark" : era}</span>
        <span className="aec-crumbs">
          naevis <span aria-hidden="true">/</span> <b>{crumbs}</b> <span aria-hidden="true">/</span> live
        </span>
        <div
          className="aec-synk"
          role="img"
          aria-label={`SYNK ${synkPercent} percent: seats ${synkPercent >= 99 ? "in phase" : "diverging"}`}
        >
          <svg viewBox="0 0 220 22" aria-hidden="true">
            {(["s-karina", "s-giselle", "s-winter", "s-ningning"] as const).map((cls, i) => (
              <path key={cls} className={cls} d={synkPath(phase[i])} />
            ))}
            <path className="m" d="M176 11 L220 11" />
          </svg>
          <span className="aec-synk__v">SYNK {synkPercent}%</span>
        </div>
        <div className="aec-tray">
          <a className="aec-gatecount" href="/engagement" title="Review the gates">
            ■ {gateCount} GATE
          </a>
          <button
            className="aec-key"
            type="button"
            title="Open the command palette (⌘J)"
            onClick={() => window.dispatchEvent(new CustomEvent("naevis:open-palette"))}
          >
            ⌘K
          </button>
        </div>
      </header>
    </div>
  );
}

/** Build four phase offsets from the sync percentage (100 = all in phase). */
function buildSynkPath(percent: number): number[] {
  const divergence = Math.max(0, Math.min(100, 100 - percent)) / 100;
  return [0, divergence * 2.4, divergence * -3.1, divergence * 4.2];
}

/** One seat's wave: flat line at full sync, drifting sine below it. */
function synkPath(phase: number): string {
  const pts: string[] = [];
  for (let x = 0; x <= 176; x += 4) {
    const y = 11 + Math.sin((x / 176) * Math.PI * 2 + phase * 2) * (1.6 + Math.abs(phase) * 1.9);
    pts.push(`${x === 0 ? "M" : "L"}${x} ${y.toFixed(1)}`);
  }
  return pts.join(" ");
}
