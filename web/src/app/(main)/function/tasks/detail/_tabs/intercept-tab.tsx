"use client";

import { ApprovalRecords } from "@/components/approval-records";
import { TargetPinsCard } from "@/components/target-pins-card";

export function InterceptTab({ taskId }: { taskId: string }) {
  return (
    <div className="flex flex-col gap-6">
      <TargetPinsCard key={`pins-${taskId}`} taskId={taskId} />
      <ApprovalRecords key={taskId} taskId={taskId} />
    </div>
  );
}
