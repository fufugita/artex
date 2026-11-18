"use client";

import * as React from "react";

import type { Activity, InterceptPending, Task } from "@/lib/types";
import { cn } from "@/lib/utils";

type SeatState = "plan" | "run" | "wait" | "gate" | "fail" | "queued";

const GLYPH: Record<SeatState, string> = { plan: "æ", run: "▸", wait: "●", gate: "■", fail: "✗", queued: "æ" };
const WORD: Record<SeatState, string> = {
  plan: "Plan",
  run: "Run",
  wait: "Wait",
  gate: "Gate",
  fail: "Error",
  queued: "Idle",
};
const MEMBERS = ["karina", "giselle", "winter", "ningning"] as const;
const LIVE_MS = 90_000;
const MAX_SEATS = 4;

type Seat = {
  worker: string;
  member: (typeof MEMBERS)[number] | "planner";
  ring: string;
  ringP: string;
  name: string;
  role: string;
  state: SeatState;
  ref: string;
  op: string;
  share: number;
  events: number;
};

function seatName(worker: string): string {
  if (worker === "planner") return "Planner";
  if (worker === "mainagent") return "Main agent";
  const m = /#(\d+)/.exec(worker);
  return m ? `Worker ${m[1]}` : worker;
}

/** The main agent takes the first member seat. */
function mainFirst(worker: string): number {
  return worker === "mainagent" ? 0 : 1;
}

function ago(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "now";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

/**
 * Agent seats (æ-CONSOLE). One seat per agent that spoke in the recent activity window: the planner sits in the æ
 * seat, the others take the member colours in order (identity only). The chip is the seat's state — ▸ running a
 * tool, ● waiting on the model, ■ an approval from it is waiting on you, ✗ its last step failed, æ idle. The meter is
 * the seat's share of the recent events.
 */
export function SeatsStrip({
  activity,
  tasks,
  pending,
}: {
  activity: Activity[];
  tasks: Task[];
  pending: InterceptPending[];
}) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const iv = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(iv);
  }, []);

  const { seats, total } = React.useMemo(() => {
    const byWorker = new Map<string, { last: Activity; count: number }>();
    let total = 0;
    for (const a of activity) {
      if (!a.worker || a.worker === "system" || a.kind === "usage") continue;
      total += 1;
      const cur = byWorker.get(a.worker);
      if (!cur) {
        byWorker.set(a.worker, { last: a, count: 1 });
      } else {
        cur.count += 1;
        if (a.seq > cur.last.seq) cur.last = a;
      }
    }
    const live = tasks.some((t) => t.status === "running");
    const others = [...byWorker.entries()]
      .filter(([w]) => w !== "planner")
      .sort((a, b) => b[1].last.seq - a[1].last.seq)
      .slice(0, MAX_SEATS)
      .sort(([a], [b]) => mainFirst(a) - mainFirst(b) || a.localeCompare(b, undefined, { numeric: true }));
    const order: [string, { last: Activity; count: number }][] = [];
    const planner = byWorker.get("planner");
    if (planner) order.push(["planner", planner]);
    order.push(...others);
    const offset = planner ? 0 : 1;

    const seats: Seat[] = order.map(([worker, { last, count }], i) => {
      const isPlanner = worker === "planner";
      const n = isPlanner ? 0 : i + offset;
      const age = now - Date.parse(last.ts);
      let state: SeatState;
      if (pending.some((p) => p.agent_name === worker)) state = "gate";
      else if (last.is_error) state = "fail";
      else if (!live || !(age < LIVE_MS)) state = "queued";
      else if (isPlanner) state = "plan";
      else state = last.kind === "tool_use" ? "run" : "wait";
      const ref = (last.intent_id ?? last.source_task_id ?? "").slice(0, 10);
      const op = (last.tool ?? last.summary ?? last.kind).split("\n")[0];
      return {
        worker,
        member: isPlanner ? "planner" : MEMBERS[(n - 1) % MEMBERS.length],
        ring: isPlanner ? "æ" : String(n).padStart(2, "0"),
        ringP: isPlanner ? "æ" : `${n}P`,
        name: seatName(worker),
        role: `${isPlanner ? "plan" : `S${String(n).padStart(2, "0")}`} · ${ago(age)}`,
        state,
        ref,
        op,
        events: count,
        share: total ? Math.max(4, Math.round((count / total) * 100)) : 0,
      };
    });
    return { seats, total };
  }, [activity, tasks, pending, now]);

  if (seats.length === 0) {
    return (
      <section className="nv-seats" aria-label="Agent seats">
        <p className="nv-seats__empty">æ · no agent has spoken in the recent activity · seats fill when a task runs</p>
      </section>
    );
  }

  return (
    <section className="nv-seats" aria-label="Agent seats">
      {seats.map((s) => (
        <article key={s.worker} className={cn("aec-seat", `aec-seat--${s.member}`, `is-${s.state}`)}>
          <span className="aec-seat__ring" data-n={s.ring} data-p={s.ringP} aria-hidden="true" />
          <span className="aec-seat__name">{s.name}</span>
          <span className="aec-seat__role">{s.role}</span>
          <span className="aec-seat__op">
            <span className={`aec-st aec-st--${s.state}`}>
              <span className="aec-st__g" aria-hidden="true">
                {GLYPH[s.state]}
              </span>
              {WORD[s.state]}
            </span>
            <span>
              {s.ref ? <b>{s.ref}</b> : null} {s.op}
            </span>
          </span>
          <span className="aec-seat__meter" title={`${s.events} of the last ${total} events`}>
            <i style={{ width: `${s.share}%` }} />
          </span>
        </article>
      ))}
    </section>
  );
}
