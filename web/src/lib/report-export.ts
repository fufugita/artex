// Report export: the penetration test report of one run or of a whole engagement,
// as a Markdown download or as a print view (/report-print) the browser saves as PDF.
// The report itself is ARTEX's per-run Markdown (GET /api/report?task=<id>).

import { api } from "@/lib/api";
import { type Engagement, runLabel } from "@/lib/engagements";
import type { Task } from "@/lib/types";

export interface RunReport {
  task: Task;
  label: string;
  markdown: string;
  error?: string;
}

// The runs an engagement report covers: the run the engagement opens first, then the
// others newest first (engagement.tasks is newest first).
export function reportRuns(engagement: Engagement): Task[] {
  const primary = engagement.primary;
  if (!primary) return engagement.tasks;
  return [primary, ...engagement.tasks.filter((t) => t.id !== primary.id)];
}

export function loadRunReports(tasks: Task[], slug: string): Promise<RunReport[]> {
  return Promise.all(
    tasks.map(async (task): Promise<RunReport> => {
      const label = runLabel(task, slug);
      try {
        return { task, label, markdown: await api.report(task.id) };
      } catch (e) {
        return { task, label, markdown: "", error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );
}

// demoteHeadings moves every ATX heading one level down (h1 -> h2 ... h5 -> h6),
// leaving fenced code alone, so a run's report can sit under a "Run: <label>" heading.
export function demoteHeadings(md: string): string {
  let fence = "";
  return md
    .split("\n")
    .map((line) => {
      const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (f) {
        if (!fence) fence = f[1];
        else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = "";
        return line;
      }
      if (fence) return line;
      const h = /^( {0,3})(#{1,5})(?=\s|$)/.exec(line);
      return h ? `${h[1]}#${line.slice(h[1].length)}` : line;
    })
    .join("\n");
}

export function generatedStamp(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

// combineReports builds the document both exports share. One run: its report as is.
// Several: a title, then each run's report under its own heading.
export function combineReports(title: string, reports: RunReport[], generated: Date): string {
  if (reports.length === 1 && !reports[0].error) return reports[0].markdown;
  const lines = [
    `# ${title}`,
    "",
    `Penetration test report · ${reports.length} runs · generated ${generatedStamp(generated)}`,
    "",
  ];
  for (const r of reports) {
    lines.push(`# Run: ${r.label}`, "");
    lines.push(
      r.error ? `_The report of this run could not be loaded (${r.error})._` : demoteHeadings(r.markdown).trim(),
    );
    lines.push("");
  }
  return lines.join("\n");
}

export function reportFilename(base: string, date: Date, ext: string): string {
  const name =
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "engagement";
  return `${name}-report-${date.toISOString().slice(0, 10)}.${ext}`;
}

export function downloadText(filename: string, text: string, type = "text/markdown;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// The print view of an engagement (engagement) or of one run (task). print=true opens
// the browser's print dialog once the report has rendered ("Save as PDF").
export function reportPrintHref(q: { engagement?: string; task?: string; print?: boolean }): string {
  const p = new URLSearchParams();
  if (q.engagement) p.set("e", q.engagement);
  if (q.task) p.set("task", q.task);
  if (q.print) p.set("print", "1");
  return `/report-print/?${p.toString()}`;
}
