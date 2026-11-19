"use client";

import * as React from "react";

import { DownloadIcon, FileSpreadsheetIcon, FileTextIcon, PrinterIcon } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import type { Engagement } from "@/lib/engagements";
import {
  combineReports,
  downloadText,
  loadRunReports,
  reportFilename,
  reportPrintHref,
  reportRuns,
} from "@/lib/report-export";

// "Export report" on the engagement view: the penetration test report of the
// engagement's runs as PDF (print view, Save as PDF) or Markdown, and its findings as CSV.
export function ReportExportMenu({ engagement, findingIds }: { engagement: Engagement; findingIds: string[] }) {
  const [busy, setBusy] = React.useState(false);
  const runs = reportRuns(engagement);

  async function markdown() {
    setBusy(true);
    try {
      const generated = new Date();
      const reports = await loadRunReports(runs, engagement.slug);
      const failed = reports.find((r) => r.error);
      if (failed && reports.every((r) => r.error)) throw new Error(failed.error);
      downloadText(
        reportFilename(engagement.slug, generated, "md"),
        combineReports(engagement.name, reports, generated),
      );
    } catch (e) {
      toast.error(`Report export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function csv() {
    setBusy(true);
    try {
      await api.exportFindings({ format: "csv", scope: "selected", ids: findingIds });
    } catch (e) {
      toast.error(`Findings export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  if (runs.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="ae-btn ae-btn--signal ae-btn--sm nv-export" disabled={busy} aria-busy={busy}>
          <DownloadIcon aria-hidden="true" className="size-4" />
          {busy ? "Exporting…" : "Export report"}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel>
          {runs.length === 1 ? "Report of this run" : `Report of all ${runs.length} runs`}
        </DropdownMenuLabel>
        <DropdownMenuItem
          onSelect={() =>
            window.open(reportPrintHref({ engagement: engagement.slug, print: true }), "_blank", "noopener")
          }
        >
          <PrinterIcon /> PDF
          <span className="ml-auto text-muted-foreground text-xs">print · save as PDF</span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void markdown()}>
          <FileTextIcon /> Markdown
          <span className="ml-auto text-muted-foreground text-xs">.md</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={findingIds.length === 0} onSelect={() => void csv()}>
          <FileSpreadsheetIcon /> Findings
          <span className="ml-auto text-muted-foreground text-xs">.csv · {findingIds.length}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
