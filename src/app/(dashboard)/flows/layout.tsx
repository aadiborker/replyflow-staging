"use client";

import { ModuleGate } from "@/components/account/module-gate";

export default function FlowsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ModuleGate module="flows">{children}</ModuleGate>;
}
