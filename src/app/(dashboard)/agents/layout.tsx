"use client";

import { ModuleGate } from "@/components/account/module-gate";
import { PlanGate } from "@/components/billing/plan-gate";

export default function AgentsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <PlanGate feature="aiAgent"><ModuleGate module="ai_agents">{children}</ModuleGate></PlanGate>;
}
