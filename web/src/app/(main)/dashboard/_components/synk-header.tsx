"use client";

import * as React from "react";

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
 */
const ERAS = [
  "savage",
  "ice",
  "mamba",
  "nextlevel",
  "dct",
  "girls",
  "myworld",
  "drama",
  "armageddon",
  "whiplash",
  "dirtywork",
  "richman",
  "lemonade",
  "kisstell",
] as const;

export function SynkHeader({ synkPercent, gateCount, crumbs }: SynkHeaderProps) {
  const phase = React.useMemo(() => buildSynkPath(synkPercent), [synkPercent]);
  const [era, setEra] = React.useState<(typeof ERAS)[number]>("savage");

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem("naevis_era");
      if (saved && (ERAS as readonly string[]).includes(saved)) {
        setEra(saved as (typeof ERAS)[number]);
      }
    } catch {
      /* localStorage unavailable — keep default era */
    }
  }, []);

  const cycleEra = () => {
    const next = ERAS[(ERAS.indexOf(era) + 1) % ERAS.length];
    setEra(next);
    try {
      window.localStorage.setItem("naevis_era", next);
    } catch {
      /* localStorage unavailable — era not persisted */
    }
    document.documentElement.setAttribute("data-era", next);
  };

  return (
    <header className="aec-top">
      <button className="aec-brand" type="button" title={`era: ${era} (click to cycle)`} onClick={cycleEra}>
        æ
      </button>
      <span className="aec-world">{era}</span>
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
        <a className="aec-key" href="/system/settings" title="Console settings">
          ⌘K
        </a>
      </div>
    </header>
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
