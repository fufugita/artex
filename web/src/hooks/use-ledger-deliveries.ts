"use client";

import * as React from "react";

import { api } from "@/lib/api";
import { setVisibleInterval } from "@/lib/polling";
import type { NotificationChannel } from "@/lib/types";

// The notify channel that feeds the naevis ledger: a webhook to the bridge's /notify endpoint, which writes each
// new ARTEX finding into the engagement's ledger (deduplicated per ARTEX finding id). The API masks a webhook's
// URL as a secret, so the channel is recognised by its name.
export function isLedgerChannel(channel: NotificationChannel): boolean {
  return channel.kind === "webhook" && /naevis/i.test(channel.name);
}

export interface LedgerDelivery {
  state: string; // pending | sending | sent | failed | skipped
  at: string; // when it was sent, else when it was queued
}

export interface LedgerDeliveries {
  channel: NotificationChannel | null;
  // newest finding_created delivery per ARTEX finding id (the findings-table row id, Finding.finding_id)
  byFinding: Map<string, LedgerDelivery>;
  failed: number; // failed deliveries of the channel, all time
  loaded: boolean;
}

const EMPTY: LedgerDeliveries = { channel: null, byFinding: new Map(), failed: 0, loaded: false };
const PAGE = 200; // the API's largest page; deliveries come newest first

/** Which findings the ledger channel has delivered, polled. Nothing when no such channel is enabled. */
export function useLedgerDeliveries(every = 30000): LedgerDeliveries {
  const [state, setState] = React.useState<LedgerDeliveries>(EMPTY);

  const load = React.useCallback(async () => {
    try {
      const channel = (await api.notifyChannels()).find((c) => c.enabled && isLedgerChannel(c)) ?? null;
      if (!channel) {
        setState({ ...EMPTY, loaded: true });
        return;
      }
      const [recent, failed] = await Promise.all([
        api.notifyDeliveries({ channelId: channel.id, eventKind: "finding_created", pageSize: PAGE }),
        api.notifyDeliveries({ channelId: channel.id, state: "failed", pageSize: 1 }),
      ]);
      const byFinding = new Map<string, LedgerDelivery>();
      for (const d of recent.deliveries) {
        const id = String(d.finding_id);
        if (!byFinding.has(id)) byFinding.set(id, { state: d.state, at: d.sent_at ?? d.created_at });
      }
      setState({ channel, byFinding, failed: failed.total, loaded: true });
    } catch {
      // notifications are off or unreadable: the view falls back to comparing with naevis serve only
      setState({ ...EMPTY, loaded: true });
    }
  }, []);

  React.useEffect(() => {
    void load();
    return setVisibleInterval(load, every);
  }, [load, every]);

  return state;
}
