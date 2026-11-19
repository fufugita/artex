"use client";

import * as React from "react";

import { ShieldCheckIcon } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTargetPins } from "@/hooks/use-target-pins";
import { api } from "@/lib/api";
import { ago } from "@/lib/engagements";
import {
  exemptList,
  hostLabel,
  hostTitle,
  PIN_STATUS,
  pinUnix,
  type RunPin,
  revokeOutcome,
  SCOPE_DECIDED,
  scopeRowOf,
  stillCovered,
} from "@/lib/target-pins";
import { cn } from "@/lib/utils";

const ROW_LIMIT = 10;

const STATUS_TONE: Record<RunPin["status"], string> = {
  active: "border-emerald-500/40 text-emerald-600 dark:text-emerald-400",
  superseded: "text-muted-foreground",
  revoked: "border-destructive/40 text-destructive",
};

/**
 * The run's pinned targets: hosts the target gate lets it reach without asking again, approved by a person or
 * covered by a manual scope row (decided_by "scope"). Shown on the run's Intercept tab above its approval records.
 */
export function TargetPinsCard({ taskId }: { taskId: string }) {
  const { pins, rows, exempt, loaded, reload } = useTargetPins(taskId);
  const [showPast, setShowPast] = React.useState(false);
  const [revoking, setRevoking] = React.useState<RunPin | null>(null);
  const [busy, setBusy] = React.useState(false);

  const active = pins.filter((p) => p.status === "active");
  const past = pins.length - active.length;
  const byScope = active.filter((p) => p.decided_by === SCOPE_DECIDED).length;
  const shown = showPast ? pins : active;
  // a run can hold dozens of pins: show the newest few, the rest on request
  const [expanded, setExpanded] = React.useState(false);
  const visible = expanded ? shown : shown.slice(0, ROW_LIMIT);

  const revoke = async (pin: RunPin) => {
    setBusy(true);
    try {
      await api.revokeTaskTargetPin(pin.runId, pin.id);
      toast.success(`Revoked ${hostLabel(pin)}`);
    } catch (e) {
      toast.error(`Revoke failed: ${(e as Error).message}`);
    }
    setBusy(false);
    setRevoking(null);
    await reload();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheckIcon className="size-4 text-emerald-500" /> Pinned targets
          <span className="font-normal text-muted-foreground text-xs">
            ({active.length} active, {byScope} by scope)
          </span>
        </CardTitle>
        <CardDescription>
          Hosts the target gate lets this run reach without asking again: approved by a person, or covered by a manual
          scope row on the Overview tab.
          {exempt.length > 0 && (
            <span title={exemptList(exempt)}>
              {" "}
              {exempt.length} {exempt.length === 1 ? "host is" : "hosts are"} exempt from the gate and not listed.
            </span>
          )}
        </CardDescription>
        {past > 0 && (
          <CardAction>
            <Button size="sm" variant="ghost" onClick={() => setShowPast((v) => !v)}>
              {showPast ? "Hide past pins" : `Show ${past} past`}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {shown.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Host</TableHead>
                <TableHead>Decided</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Pinned</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((pin) => {
                const scoped = pin.decided_by === SCOPE_DECIDED;
                return (
                  <TableRow key={pin.id} className={cn(pin.status !== "active" && "text-muted-foreground")}>
                    <TableCell className="font-mono text-xs" title={hostTitle(pin)}>
                      {pin.host}
                      <span className="text-muted-foreground">{pin.port ? `:${pin.port}` : " · any port"}</span>
                      {pin.name_only_effective && !scoped && (
                        <Badge variant="outline" className="ml-2">
                          name only
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="max-w-72 truncate text-xs" title={pin.decided_from || undefined}>
                      {scoped ? (
                        <>
                          <Badge
                            variant="outline"
                            className="mr-2 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                          >
                            Scope
                          </Badge>
                          {scopeRowOf(pin)}
                        </>
                      ) : (
                        `approved by ${pin.decided_by || "someone"}`
                      )}
                    </TableCell>
                    <TableCell
                      title={pin.revoked_reason ? `revoked by ${pin.revoked_reason.replace(/_/g, " ")}` : undefined}
                    >
                      <Badge variant="outline" className={STATUS_TONE[pin.status]}>
                        {PIN_STATUS[pin.status]?.label ?? pin.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground text-xs tabular-nums" title={pin.created_at}>
                      {ago(pinUnix(pin.created_at))}
                    </TableCell>
                    <TableCell className="text-right">
                      {pin.status === "active" && (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRevoking(pin)}>
                          Revoke
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {shown.length > ROW_LIMIT && (
          <Button className="mt-2" size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show fewer" : `Show all ${shown.length}`}
          </Button>
        )}
        {shown.length === 0 && (
          <p className="text-muted-foreground text-sm">{loaded ? "No host pinned yet." : "Reading the pins…"}</p>
        )}
      </CardContent>

      <AlertDialog open={revoking !== null} onOpenChange={(open) => !open && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke the pin on {revoking ? hostLabel(revoking) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>{revoking ? revokeOutcome(revoking, rows) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => revoking && void revoke(revoking)}>
              {revoking && stillCovered(revoking, rows) ? "Revoke anyway" : "Revoke"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
