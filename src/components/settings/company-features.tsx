"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";

import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ACCOUNT_MODULE_DEFS,
  applyModuleDependencies,
  normalizeEnabledModules,
  type AccountModuleId,
} from "@/lib/account-modules";

function sameModules(a: AccountModuleId[], b: AccountModuleId[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

export function CompanyFeatures() {
  const { account, canEditSettings, profileLoading, refreshProfile } =
    useAuth();
  const t = useTranslations("Settings.company");

  const serverModules = useMemo(
    () => normalizeEnabledModules(account?.enabled_modules),
    [account?.enabled_modules],
  );
  const [enabled, setEnabled] = useState<AccountModuleId[]>(serverModules);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(serverModules);
  }, [serverModules]);

  const dirty = !sameModules(enabled, serverModules);

  function toggle(id: AccountModuleId, next: boolean) {
    setEnabled((prev) => {
      const set = new Set(prev);
      if (next) set.add(id);
      else {
        set.delete(id);
        // Turning Flows off also drops Commerce (dependency).
        for (const def of ACCOUNT_MODULE_DEFS) {
          if (def.requires?.includes(id)) set.delete(def.id);
        }
      }
      return applyModuleDependencies(
        ACCOUNT_MODULE_DEFS.map((d) => d.id).filter((m) => set.has(m)),
      );
    });
  }

  async function handleSave() {
    if (!canEditSettings || !dirty) return;
    setSaving(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled_modules: applyModuleDependencies(enabled),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? t("modulesSaveFailed"));
      }
      await refreshProfile();
      toast.success(t("modulesSaveSuccess"));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("modulesSaveFailed"),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <SlidersHorizontal className="h-4 w-4 text-primary-text" />
          {t("modulesTitle")}
        </CardTitle>
        <CardDescription>{t("modulesDesc")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="divide-y divide-border rounded-lg border border-border">
          {ACCOUNT_MODULE_DEFS.map((mod) => {
            const on = enabled.includes(mod.id);
            const blockedByRequirement =
              Boolean(mod.requires?.length) &&
              !(mod.requires ?? []).every((need) => enabled.includes(need));
            return (
              <li
                key={mod.id}
                className="flex items-start justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    {t(mod.titleKey)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t(mod.descriptionKey)}
                  </p>
                  {blockedByRequirement ? (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      {t("modulesRequiresFlows")}
                    </p>
                  ) : null}
                </div>
                <Switch
                  checked={on}
                  disabled={
                    profileLoading ||
                    !canEditSettings ||
                    saving ||
                    (blockedByRequirement && !on)
                  }
                  onCheckedChange={(checked) =>
                    toggle(mod.id, Boolean(checked))
                  }
                  aria-label={t(mod.titleKey)}
                />
              </li>
            );
          })}
        </ul>
        {!canEditSettings ? (
          <p className="text-xs text-muted-foreground">{t("adminOnly")}</p>
        ) : null}
        <p className="text-xs text-muted-foreground">{t("modulesHint")}</p>
        {canEditSettings ? (
          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={!dirty || saving || profileLoading}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t("modulesSave")}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
