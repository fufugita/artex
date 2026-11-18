import { kitStatus, type StatusDomain, statusMeta, type Tone, toneClasses, toneDot } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * Status chip. Renders the app's tone badge; under the æ-CONSOLE theme (synk preset, dark era) the same element is
 * restyled by public/aec/css/savage-after-dark.css into the kit chip — glyph + word + fill mode, and severity as the
 * three-bar meter. The glyph and bars are hidden outside that theme, so other presets look as before.
 */
export function StatusBadge({
  domain,
  value,
  dot = false,
  className,
}: {
  domain: StatusDomain;
  value: string;
  dot?: boolean;
  className?: string;
}) {
  const meta = statusMeta(domain, value);
  const kit = kitStatus(domain, value);
  return (
    <span
      data-status-chip={kit.chip}
      data-level={kit.chip === "sev" ? value : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 font-medium text-xs",
        toneClasses[meta.tone],
        className,
      )}
    >
      {dot && <span data-status-dot="" className={cn("size-1.5 rounded-full", toneDot[meta.tone])} />}
      {kit.chip === "sev" ? (
        <i data-sev-bars="" aria-hidden="true">
          <span />
          <span />
          <span />
        </i>
      ) : (
        <span data-status-glyph="" aria-hidden="true">
          {kit.glyph}
        </span>
      )}
      {meta.label}
    </span>
  );
}

export function ToneDot({ tone }: { tone: Tone }) {
  return <span className={cn("size-2 rounded-full", toneDot[tone])} />;
}
