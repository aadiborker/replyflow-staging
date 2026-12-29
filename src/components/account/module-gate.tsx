"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { useAuth } from "@/hooks/use-auth";
import {
  hasAnyReportsModule,
  hasModule,
  type AccountModuleId,
} from "@/lib/account-modules";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ModuleGate(props: {
  module?: AccountModuleId;
  /** When true, allow access if usage reports OR commerce is on. */
  anyReports?: boolean;
  children: React.ReactNode;
}) {
  const { account, profileLoading } = useAuth();
  const router = useRouter();
  const t = useTranslations("Reports");

  const allowed = props.anyReports
    ? hasAnyReportsModule(account?.enabled_modules)
    : props.module
      ? hasModule(account?.enabled_modules, props.module)
      : true;

  useEffect(() => {
    if (profileLoading || allowed) return;
    router.replace("/dashboard");
  }, [allowed, profileLoading, router]);

  if (profileLoading) {
    return (
      <div className="p-6 text-sm text-muted-foreground">{t("loading")}</div>
    );
  }

  if (!allowed) {
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-3 p-6">
        <h1 className="text-xl font-semibold text-foreground">
          {t("moduleDisabledTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("moduleDisabledBody")}
        </p>
        <Link
          href="/dashboard"
          className={cn(buttonVariants({ variant: "outline" }), "w-fit")}
        >
          {t("moduleDisabledBack")}
        </Link>
      </div>
    );
  }

  return <>{props.children}</>;
}
