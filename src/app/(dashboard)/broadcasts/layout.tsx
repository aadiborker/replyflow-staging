"use client";

import { ModuleGate } from "@/components/account/module-gate";

export default function BroadcastsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ModuleGate module="broadcasts">{children}</ModuleGate>;
}
