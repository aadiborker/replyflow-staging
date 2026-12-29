/**
 * Per-company feature packs (Settings → Company → Features).
 *
 * Core surfaces (Inbox, Contacts, Templates, Notifications, Dashboard,
 * Settings) are always on. Optional modules gate sidebar + related UI.
 */

export const ACCOUNT_MODULE_IDS = [
  "flows",
  "commerce",
  "broadcasts",
  "pipelines",
  "automations",
  "ai_agents",
  "reports_usage",
] as const;

export type AccountModuleId = (typeof ACCOUNT_MODULE_IDS)[number];

export const DEFAULT_ENABLED_MODULES: AccountModuleId[] = [
  ...ACCOUNT_MODULE_IDS,
];

export type AccountModuleDef = {
  id: AccountModuleId;
  /** i18n key under Settings.company.modules.* */
  titleKey: string;
  descriptionKey: string;
  /**
   * Turning this off also turns these off (and saving re-applies the
   * dependency). Commerce is tied to Flows for Pashupathi-style tenants.
   */
  requires?: AccountModuleId[];
};

export const ACCOUNT_MODULE_DEFS: AccountModuleDef[] = [
  {
    id: "flows",
    titleKey: "modFlowsTitle",
    descriptionKey: "modFlowsDesc",
  },
  {
    id: "commerce",
    titleKey: "modCommerceTitle",
    descriptionKey: "modCommerceDesc",
    requires: ["flows"],
  },
  {
    id: "broadcasts",
    titleKey: "modBroadcastsTitle",
    descriptionKey: "modBroadcastsDesc",
  },
  {
    id: "pipelines",
    titleKey: "modPipelinesTitle",
    descriptionKey: "modPipelinesDesc",
  },
  {
    id: "automations",
    titleKey: "modAutomationsTitle",
    descriptionKey: "modAutomationsDesc",
  },
  {
    id: "ai_agents",
    titleKey: "modAiTitle",
    descriptionKey: "modAiDesc",
  },
  {
    id: "reports_usage",
    titleKey: "modReportsUsageTitle",
    descriptionKey: "modReportsUsageDesc",
  },
];

export function isAccountModuleId(value: string): value is AccountModuleId {
  return (ACCOUNT_MODULE_IDS as readonly string[]).includes(value);
}

/**
 * Normalize DB / API values.
 * - null / undefined / non-array → full product (legacy rows / missing column)
 * - [] → no optional modules (explicit Settings save)
 * - array with only unknown ids → full product (corrupt data safety)
 */
export function normalizeEnabledModules(
  raw: unknown,
): AccountModuleId[] {
  if (raw == null || !Array.isArray(raw)) {
    return [...DEFAULT_ENABLED_MODULES];
  }
  const set = new Set<AccountModuleId>();
  for (const item of raw) {
    if (typeof item === "string" && isAccountModuleId(item)) {
      set.add(item);
    }
  }
  if (raw.length > 0 && set.size === 0) {
    return [...DEFAULT_ENABLED_MODULES];
  }
  return ACCOUNT_MODULE_IDS.filter((id) => set.has(id));
}

/** Enforce requires[] — e.g. commerce needs flows. */
export function applyModuleDependencies(
  enabled: AccountModuleId[],
): AccountModuleId[] {
  const set = new Set(enabled);
  for (const def of ACCOUNT_MODULE_DEFS) {
    if (!def.requires?.length) continue;
    if (!set.has(def.id)) continue;
    for (const need of def.requires) {
      if (!set.has(need)) set.delete(def.id);
    }
  }
  return ACCOUNT_MODULE_IDS.filter((id) => set.has(id));
}

export function hasModule(
  enabled: AccountModuleId[] | null | undefined,
  moduleId: AccountModuleId,
): boolean {
  const list = normalizeEnabledModules(enabled);
  return list.includes(moduleId);
}

/** Reports nav: usage reports and/or commerce (UTM) cards. */
export function hasAnyReportsModule(
  enabled: AccountModuleId[] | null | undefined,
): boolean {
  return (
    hasModule(enabled, "reports_usage") || hasModule(enabled, "commerce")
  );
}

/** Map a dashboard path to the module that gates it (if any). */
export function moduleForPath(pathname: string): AccountModuleId | null {
  if (pathname === "/flows" || pathname.startsWith("/flows/")) return "flows";
  if (pathname === "/pipelines" || pathname.startsWith("/pipelines/")) {
    return "pipelines";
  }
  if (pathname === "/broadcasts" || pathname.startsWith("/broadcasts/")) {
    return "broadcasts";
  }
  if (pathname === "/automations" || pathname.startsWith("/automations/")) {
    return "automations";
  }
  if (pathname === "/agents" || pathname.startsWith("/agents/")) {
    return "ai_agents";
  }
  if (pathname === "/reports" || pathname.startsWith("/reports/")) {
    // Handled specially — need any reports module.
    return "reports_usage";
  }
  return null;
}
