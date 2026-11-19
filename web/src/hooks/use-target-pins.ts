"use client";

import * as React from "react";

import { api } from "@/lib/api";
import { setVisibleInterval } from "@/lib/polling";
import { type RunPin, sortPins } from "@/lib/target-pins";
import type { TargetExemption, TargetPin, TaskScopeRow } from "@/lib/types";

/**
 * The target pins and scope rows of some runs, polled (one pins call and one scope call per run), and the hosts the
 * gate never asks about (one global call).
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
    const results = await Promise.all(
      ids.map(async (runId) => {
        const [runPins, scope] = await Promise.all([
          api.taskTargetPins(runId).catch(() => [] as TargetPin[]),
          api
            .taskScope(runId)
            .then((r) => r.scope ?? [])
            .catch(() => [] as TaskScopeRow[]),
        ]);
        return { pins: runPins.map((pin) => ({ ...pin, runId })), scope };
      }),
    );
    setPins(sortPins(results.flatMap((r) => r.pins)));
    setRows(results.flatMap((r) => r.scope));
    setExempt(await exemptions);
    setLoaded(true);
  }, [runKey]);

  React.useEffect(() => {
    void load();
    return setVisibleInterval(load, every);
  }, [load, every]);

  return { pins, rows, exempt, loaded, reload: load };
}
