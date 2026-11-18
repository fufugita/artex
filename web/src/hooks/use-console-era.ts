import * as React from "react";

import { type ConsoleEra, isConsoleEra } from "@/lib/console-era";

/** The era currently on <html>, kept in step when the brand mark cycles it. */
export function useConsoleEra(): ConsoleEra {
  const [era, setEra] = React.useState<ConsoleEra>("savage");
  React.useEffect(() => {
    const root = document.documentElement;
    const read = () => {
      const value = root.getAttribute("data-era");
      setEra(isConsoleEra(value) ? value : "savage");
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["data-era"] });
    return () => observer.disconnect();
  }, []);
  return era;
}
