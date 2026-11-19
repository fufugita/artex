"use client";

import * as React from "react";

import { api } from "@/lib/api";
import { type Engagement, groupEngagements } from "@/lib/engagements";
import { getLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";
import { setVisibleInterval } from "@/lib/polling";

const STORAGE_KEY = "naevis_engagement";

interface EngagementContextValue {
  engagements: Engagement[];
  current: Engagement | null;
  select: (slug: string) => void;
  loaded: boolean;
  refresh: () => Promise<void>;
}

const EngagementContext = React.createContext<EngagementContextValue | null>(null);

/** Groups the runs into engagements (naevis:<name>) and keeps the one the operator picked, across pages and tabs. */
export function EngagementProvider({ children }: { children: React.ReactNode }) {
  const [engagements, setEngagements] = React.useState<Engagement[]>([]);
  const [selected, setSelected] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);

  const refresh = React.useCallback(async () => {
    try {
      const { tasks } = await api.tasks();
      setEngagements(groupEngagements(tasks));
    } finally {
      setLoaded(true);
    }
  }, []);

  React.useEffect(() => {
    setSelected(getLocalStorageValue(STORAGE_KEY) ?? "");
    void refresh().catch(() => undefined);
    const stop = setVisibleInterval(refresh, 15000);
    // Another tab picking an engagement moves this one too.
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && event.newValue) setSelected(event.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => {
      stop();
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  const select = React.useCallback((slug: string) => {
    setSelected(slug);
    setLocalStorageValue(STORAGE_KEY, slug);
  }, []);

  const current = React.useMemo(
    () => engagements.find((e) => e.slug === selected) ?? engagements[0] ?? null,
    [engagements, selected],
  );

  const value = React.useMemo(
    () => ({ engagements, current, select, loaded, refresh }),
    [engagements, current, select, loaded, refresh],
  );
  return <EngagementContext.Provider value={value}>{children}</EngagementContext.Provider>;
}

export function useEngagement(): EngagementContextValue {
  const value = React.useContext(EngagementContext);
  if (!value) throw new Error("useEngagement must be used inside EngagementProvider");
  return value;
}
