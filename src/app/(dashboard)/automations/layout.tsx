"use client";

import { ModuleGate } from "@/components/account/module-gate";
import { PlanGate } from "@/components/billing/plan-gate";

export default function AutomationsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <PlanGate feature="automations"><ModuleGate module="automations">{children}</ModuleGate></PlanGate>;
}
