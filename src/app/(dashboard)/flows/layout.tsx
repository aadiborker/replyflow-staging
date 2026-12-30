"use client";

import { ModuleGate } from "@/components/account/module-gate";
import { PlanGate } from "@/components/billing/plan-gate";

export default function FlowsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <PlanGate feature="visualFlows"><ModuleGate module="flows">{children}</ModuleGate></PlanGate>;
}
