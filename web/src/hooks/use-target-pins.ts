"use client";

import * as React from "react";

import { api } from "@/lib/api";
import { setVisibleInterval } from "@/lib/polling";
import { type RunPin, sortPins } from "@/lib/target-pins";
import type { TargetExemption, TaskScopeRow } from "@/lib/types";

// The pins of some runs. Several runs: one call (GET /target-pins?task_id=1,2,3). One run, a backend
// without that endpoint, or an answer that names a run outside the list: one call per run.
async function loadPins(ids: readonly string[]): Promise<RunPin[]> {
  if (ids.length > 1) {
    try {
      const want = new Set(ids);
      const all = await api.targetPins(ids);
      if (all.every((pin) => pin.task_id !== null && want.has(String(pin.task_id))))
        return all.map((pin) => ({ ...pin, runId: String(pin.task_id) }));
    } catch {
      // the per-run calls below
    }
  }
  const perRun = await Promise.all(
    ids.map((runId) =>
      api
        .taskTargetPins(runId)
        .then((list) => list.map((pin): RunPin => ({ ...pin, runId })))
        .catch(() => [] as RunPin[]),
    ),
  );
  return perRun.flat();
}

/**
 * The target pins and scope rows of some runs, polled (the pins in one call, one scope call per run), and the hosts
 * the gate never asks about (one global call).
 * `runKey` is the run ids joined with commas, so the same runs keep the same loader.
 */
export function useTargetPins(runKey: string, every = 30000) {
  const [pins, setPins] = React.useState<RunPin[]>([]);
  const [rows, setRows] = React.useState<TaskScopeRow[]>([]);
  const [exempt, setExempt] = React.useState<TargetExemption[]>([]);
  const [loaded, setLoaded] = React.useState(false);

  const load = React.useCallback(async () => {
    const ids = runKey ? runKey.split(",") : [];
    const exemptions = api
      .targetGateExemptions()
      .then((r) => [...r.exemptions, ...r.derived])
      .catch(() => [] as TargetExemption[]);
    const scopes = Promise.all(
      ids.map((runId) =>
        api
          .taskScope(runId)
          .then((r) => r.scope ?? [])
          .catch(() => [] as TaskScopeRow[]),
      ),
    );
    const runPins = await loadPins(ids);
    setPins(sortPins(runPins));
    setRows((await scopes).flat());
    setExempt(await exemptions);
    setLoaded(true);
  }, [runKey]);

  React.useEffect(() => {
    void load();
    return setVisibleInterval(load, every);
  }, [load, every]);

  return { pins, rows, exempt, loaded, reload: load };
}
