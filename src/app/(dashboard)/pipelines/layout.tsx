"use client";

import { ModuleGate } from "@/components/account/module-gate";

export default function PipelinesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ModuleGate module="pipelines">{children}</ModuleGate>;
}
