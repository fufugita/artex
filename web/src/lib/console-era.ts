/**
 * æ-CONSOLE eras the synk preset renders the whole app in. Only eras with a dark ground: the app's components are
 * built for a dark page under this preset (see public/aec/css/savage-after-dark.css, scope D). Savage is shown in
 * its after-dark mode. The theme boot script (scripts/theme-boot.tsx) repeats this list.
 */
export const CONSOLE_ERAS = [
  "savage",
  "ice",
  "nextlevel",
  "girls",
  "drama",
  "armageddon",
  "dirtywork",
  "richman",
  "lemonade",
] as const;

export type ConsoleEra = (typeof CONSOLE_ERAS)[number];

export const ERA_STORAGE_KEY = "naevis_era";

export function isConsoleEra(value: unknown): value is ConsoleEra {
  return typeof value === "string" && (CONSOLE_ERAS as readonly string[]).includes(value);
}

/** Switch the console era on <html> and remember it for this browser. */
export function setConsoleEra(era: ConsoleEra) {
  const root = document.documentElement;
  root.setAttribute("data-era", era);
  root.setAttribute("data-mode", "dark");
  try {
    window.localStorage.setItem(ERA_STORAGE_KEY, era);
  } catch {
    /* localStorage unavailable — era not persisted */
  }
}
