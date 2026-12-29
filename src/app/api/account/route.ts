// ============================================================
// /api/account
//
//   GET   — current caller's account + role. Any member.
//   PATCH — rename the account and/or update enabled_modules. Admin+.
// ============================================================

import { NextResponse } from "next/server";

import {
  requireRole,
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/account";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import {
  applyModuleDependencies,
  isAccountModuleId,
  normalizeEnabledModules,
  type AccountModuleId,
} from "@/lib/account-modules";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    return NextResponse.json({
      account: {
        ...ctx.account,
        enabled_modules: normalizeEnabledModules(ctx.account.enabled_modules),
      },
      role: ctx.role,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

const MAX_NAME_LEN = 80;

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:account:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as
      | { name?: unknown; enabled_modules?: unknown }
      | null;

    const updates: { name?: string; enabled_modules?: AccountModuleId[] } = {};

    if (body && "name" in body) {
      if (typeof body.name !== "string") {
        return NextResponse.json(
          { error: "'name' must be a string" },
          { status: 400 },
        );
      }
      const name = body.name.trim();
      if (name.length === 0) {
        return NextResponse.json(
          { error: "Account name cannot be empty" },
          { status: 400 },
        );
      }
      if (name.length > MAX_NAME_LEN) {
        return NextResponse.json(
          { error: `Account name must be ${MAX_NAME_LEN} characters or fewer` },
          { status: 400 },
        );
      }
      updates.name = name;
    }

    if (body && "enabled_modules" in body) {
      if (!Array.isArray(body.enabled_modules)) {
        return NextResponse.json(
          { error: "'enabled_modules' must be an array of module ids" },
          { status: 400 },
        );
      }
      for (const id of body.enabled_modules) {
        if (typeof id !== "string" || !isAccountModuleId(id)) {
          return NextResponse.json(
            { error: `Unknown module id: ${String(id)}` },
            { status: 400 },
          );
        }
      }
      updates.enabled_modules = applyModuleDependencies(
        normalizeEnabledModules(body.enabled_modules),
      );
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: "Provide 'name' and/or 'enabled_modules'" },
        { status: 400 },
      );
    }

    const { data, error } = await ctx.supabase
      .from("accounts")
      .update(updates)
      .eq("id", ctx.accountId)
      .select("id, name, enabled_modules")
      .single();

    if (error) {
      // Column missing until migration 059 — return a clear message.
      if (
        error.code === "42703" ||
        error.message?.includes("enabled_modules") ||
        error.code === "PGRST204"
      ) {
        if (updates.enabled_modules && !updates.name) {
          return NextResponse.json(
            {
              error:
                "Feature modules column is missing. Apply migration 059_account_enabled_modules.sql.",
              code: "migration_required",
            },
            { status: 503 },
          );
        }
        // Name-only update on older schema.
        if (updates.name) {
          const legacy = await ctx.supabase
            .from("accounts")
            .update({ name: updates.name })
            .eq("id", ctx.accountId)
            .select("id, name")
            .single();
          if (legacy.error) {
            console.error("[PATCH /api/account] update error:", legacy.error);
            return NextResponse.json(
              { error: "Failed to update account" },
              { status: 500 },
            );
          }
          return NextResponse.json({
            account: {
              ...legacy.data,
              enabled_modules: normalizeEnabledModules(undefined),
            },
          });
        }
      }
      console.error("[PATCH /api/account] update error:", error);
      return NextResponse.json(
        { error: "Failed to update account" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      account: {
        id: data.id,
        name: data.name,
        enabled_modules: normalizeEnabledModules(data.enabled_modules),
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
