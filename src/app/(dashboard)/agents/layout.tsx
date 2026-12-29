"use client";

import { ModuleGate } from "@/components/account/module-gate";

export default function AgentsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ModuleGate module="ai_agents">{children}</ModuleGate>;
}
