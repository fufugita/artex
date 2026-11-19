"use client";

import { useRouter } from "next/navigation";

import { ChevronsUpDownIcon, LayoutDashboardIcon } from "lucide-react";

import { StatusBadge } from "@/components/status-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useEngagement } from "@/hooks/use-engagement";
import { ago, engagementTaskStatus } from "@/lib/engagements";
import { cn } from "@/lib/utils";

/**
 * The engagement switcher. "hero" heads the engagement page; "sidebar" sits under the sidebar's Engagement label.
 * Picking an engagement re-points the Engagement pages (overview, findings, runs, assets, report).
 */
export function EngagementPicker({
  variant = "hero",
  className,
}: {
  variant?: "hero" | "sidebar";
  className?: string;
}) {
  const { engagements, current, select, loaded } = useEngagement();
  const router = useRouter();
  let name = loaded ? "No runs yet" : "Loading…";
  if (current) name = current.name;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-engagement-picker={variant}
          aria-label={`Engagement: ${name}. Switch engagement`}
          className={cn(
            "flex min-w-0 items-center gap-3 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
            variant === "hero"
              ? "min-h-12 max-w-full rounded-xl border bg-card px-4 py-1.5 shadow-xs hover:bg-accent/40 sm:max-w-96"
              : "h-10 w-full rounded-md border border-sidebar-border px-2.5 hover:bg-sidebar-accent group-data-[collapsible=icon]:hidden",
            className,
          )}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {variant === "hero" && (
              <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Engagement</span>
            )}
            <span data-engagement-name="" className="truncate font-semibold">
              {name}
            </span>
          </span>
          {current && variant === "hero" && <StatusBadge domain="task" value={engagementTaskStatus(current.status)} />}
          {current && variant === "sidebar" && (
            <span
              data-engagement-status={current.status}
              className="size-2 shrink-0 rounded-full bg-current opacity-80"
            >
              <span className="sr-only">{current.status}</span>
            </span>
          )}
          <ChevronsUpDownIcon className="size-4 shrink-0 opacity-70" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={variant === "hero" ? "end" : "start"} className="w-80 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel>Engagements</DropdownMenuLabel>
        {engagements.length === 0 ? (
          <p className="px-2 py-1.5 text-muted-foreground text-sm">{loaded ? "No runs yet." : "Loading…"}</p>
        ) : (
          <DropdownMenuRadioGroup value={current ? current.slug : ""} onValueChange={select}>
            {engagements.map((e) => (
              <DropdownMenuRadioItem key={e.slug} value={e.slug} className="items-start py-2">
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-medium">{e.name}</span>
                    <StatusBadge domain="task" value={engagementTaskStatus(e.status)} />
                  </span>
                  <span className="font-mono text-muted-foreground text-xs">
                    {e.findings.total} findings · {e.tasks.length} {e.tasks.length === 1 ? "run" : "runs"} · last{" "}
                    {ago(e.lastActivity)}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/dashboard")}>
          <LayoutDashboardIcon aria-hidden="true" />
          All engagements
        </DropdownMenuItem>
        <p className="px-2 pt-1 pb-1.5 text-muted-foreground text-xs">
          New engagement: <code className="font-mono">naevis task-start</code> in its vault names its run{" "}
          <code className="font-mono">naevis:&lt;name&gt;</code>.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
