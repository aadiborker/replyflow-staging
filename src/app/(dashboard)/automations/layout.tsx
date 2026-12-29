"use client";

import { ModuleGate } from "@/components/account/module-gate";

export default function AutomationsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ModuleGate module="automations">{children}</ModuleGate>;
}
