import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { decrypt } from "@/lib/whatsapp/encryption";
import {
  BillingBalanceError,
  fetchWhatsAppBillingBalance,
} from "@/lib/whatsapp/billing-balance";

/**
 * GET /api/meta/billing-balance
 *
 * Live Meta WhatsApp credits (available / used) for the caller's account.
 * Admin+ only. Never returns the access token.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole("admin");

    const { data: config, error } = await supabase
      .from("whatsapp_config")
      .select("waba_id, access_token")
      .eq("account_id", accountId)
      .maybeSingle();

    if (error) {
      console.error("[meta/billing-balance] config fetch:", error);
      return NextResponse.json(
        { error: "Failed to load WhatsApp configuration", code: "internal" },
        { status: 500 },
      );
    }

    if (!config?.waba_id || !config.access_token) {
      return NextResponse.json(
        {
          error:
            "WhatsApp is not fully configured. Add WABA ID and access token in Settings → WhatsApp.",
          code: "whatsapp_not_configured",
        },
        { status: 400 },
      );
    }

    let accessToken: string;
    try {
      accessToken = decrypt(config.access_token);
    } catch (err) {
      console.error("[meta/billing-balance] token decrypt failed:", err);
      return NextResponse.json(
        {
          error:
            "Stored access token cannot be decrypted. Re-save the WhatsApp token in Settings.",
          code: "token_decrypt_failed",
        },
        { status: 400 },
      );
    }

    const data = await fetchWhatsAppBillingBalance({
      accessToken,
      wabaId: config.waba_id,
    });

    return NextResponse.json({ data });
  } catch (err) {
    // Duck-type: Next may re-wrap the class across bundles so `instanceof` fails.
    if (
      err instanceof BillingBalanceError ||
      (typeof err === "object" &&
        err !== null &&
        "code" in err &&
        "message" in err &&
        typeof (err as { code: unknown }).code === "string" &&
        (err as { name?: string }).name === "BillingBalanceError")
    ) {
      const billingErr = err as BillingBalanceError;
      console.error(
        "[meta/billing-balance] Meta/upstream:",
        billingErr.code,
        billingErr.message,
      );
      // Use 4xx (not 502) so Cloudflare/nginx do not replace our JSON with an HTML gateway page.
      const status =
        billingErr.code === "meta_permission" ||
        billingErr.code === "meta_bsp_required"
          ? 403
          : billingErr.code === "no_credit_line"
            ? 404
            : 422;
      return NextResponse.json(
        { error: billingErr.message, code: billingErr.code },
        { status },
      );
    }
    return toErrorResponse(err);
  }
}
