"use client";

// Print view of a penetration test report: one engagement (?e=<slug>) or one run
// (?task=<id>). A light document styled by .nv-report (savage-after-dark.css §22),
// outside the console shell. ?print=1 opens the print dialog once it has rendered, so
// "Export report → PDF" is one click plus "Save as PDF".

import * as React from "react";

import { useSearchParams } from "next/navigation";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { api } from "@/lib/api";
import { type Engagement, groupEngagements, UNASSIGNED_ENGAGEMENT } from "@/lib/engagements";
import {
  combineReports,
  demoteHeadings,
  downloadText,
  generatedStamp,
  loadRunReports,
  type RunReport,
  reportFilename,
  reportRuns,
} from "@/lib/report-export";
import type { Task } from "@/lib/types";

const components: Components = {
  a: ({ node, ...p }) => <a target="_blank" rel="noreferrer" {...p} />,
};

interface ReportDoc {
  title: string;
  fileBase: string;
  reports: RunReport[];
  generated: Date;
}

async function loadDoc(slug: string, taskId: string): Promise<ReportDoc> {
  let engagement: Engagement | undefined;
  let tasks: Task[];
  if (slug) {
    const { tasks: all } = await api.tasks();
    engagement = groupEngagements(all).find((e) => e.slug === slug);
    if (!engagement) throw new Error(`There is no engagement "${slug}".`);
    tasks = reportRuns(engagement);
  } else if (taskId) {
    const task = await api.task(taskId);
    engagement = groupEngagements([task])[0];
    tasks = [task];
  } else {
    throw new Error("Open this page from an engagement or a run to export its report.");
  }
  const runSlug = engagement ? engagement.slug : UNASSIGNED_ENGAGEMENT;
  const reports = await loadRunReports(tasks, runSlug);
  const named = engagement !== undefined && runSlug !== UNASSIGNED_ENGAGEMENT;
  let title = engagement ? engagement.name : "Report";
  let fileBase = runSlug;
  if (taskId) {
    title = named && engagement ? `${engagement.name} · ${reports[0].label}` : reports[0].label;
    fileBase = named ? `${runSlug}-run-${taskId}` : `run-${taskId}`;
  }
  return { title, fileBase, reports, generated: new Date() };
}

function ReportPrint() {
  const params = useSearchParams();
  const slug = params.get("e") ?? "";
  const taskId = params.get("task") ?? "";
  const autoPrint = params.get("print") === "1";
  const [doc, setDoc] = React.useState<ReportDoc | null>(null);
  const [error, setError] = React.useState("");
  const printed = React.useRef(false);

  React.useEffect(() => {
    let active = true;
    setDoc(null);
    setError("");
    loadDoc(slug, taskId)
      .then((d) => {
        if (active) setDoc(d);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      active = false;
    };
  }, [slug, taskId]);

  React.useEffect(() => {
    if (doc) document.title = `${doc.title} — penetration test report`;
  }, [doc]);

  React.useEffect(() => {
    if (!doc || !autoPrint || printed.current) return;
    let cancelled = false;
    void document.fonts.ready.then(() => {
      window.setTimeout(() => {
        if (cancelled || printed.current) return;
        printed.current = true;
        window.print();
      }, 250);
    });
    return () => {
      cancelled = true;
    };
  }, [doc, autoPrint]);

  if (error) {
    return (
      <div className="nv-report">
        <p className="nv-report__state">{error}</p>
      </div>
    );
  }
  if (!doc) {
    return (
      <div className="nv-report">
        <p className="nv-report__state">Preparing the report…</p>
      </div>
    );
  }

  const multi = doc.reports.length > 1;
  const runs = doc.reports.map((r) => r.label).join(", ");
  const downloadMarkdown = () =>
    downloadText(
      reportFilename(doc.fileBase, doc.generated, "md"),
      combineReports(doc.title, doc.reports, doc.generated),
    );

  return (
    <div className="nv-report">
      <div className="nv-report__bar" role="toolbar" aria-label="Export this report">
        <span className="nv-report__barTitle">{doc.title}</span>
        <button type="button" className="nv-report__primary" onClick={() => window.print()}>
          Print / Save as PDF
        </button>
        <button type="button" onClick={downloadMarkdown}>
          Download Markdown
        </button>
        <button type="button" onClick={() => window.close()}>
          Close
        </button>
      </div>
      <article className="nv-report__doc">
        <header className="nv-report__cover">
          <p className="nv-report__kicker">Penetration test report</p>
          <h1 className="nv-report__title">{doc.title}</h1>
          <p className="nv-report__meta">
            Generated {generatedStamp(doc.generated)} · {multi ? `${doc.reports.length} runs: ${runs}` : `run: ${runs}`}
          </p>
        </header>
        {doc.reports.map((r) => {
          let body: React.ReactNode;
          if (r.error)
            body = <p className="nv-report__note">The report of this run could not be loaded ({r.error}).</p>;
          else if (!r.markdown.trim()) body = <p className="nv-report__note">This run has no report yet.</p>;
          else
            body = (
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
                {multi ? demoteHeadings(r.markdown) : r.markdown}
              </ReactMarkdown>
            );
          return (
            <section key={r.task.id} className="nv-report__run">
              {multi && <h1 className="nv-report__runhead">Run: {r.label}</h1>}
              {body}
            </section>
          );
        })}
      </article>
    </div>
  );
}

export default function ReportPrintPage() {
  return (
    <React.Suspense fallback={null}>
      <ReportPrint />
    </React.Suspense>
  );
}
