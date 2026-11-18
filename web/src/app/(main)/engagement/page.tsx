"use client";

import { EngagementPanel } from "./_components/engagement-panel";
import { GatesPanel } from "./_components/gates-panel";

export default function EngagementPage() {
  return (
    <div className="flex flex-1 flex-col gap-4 pb-6">
      <GatesPanel />
      <EngagementPanel />
    </div>
  );
}
