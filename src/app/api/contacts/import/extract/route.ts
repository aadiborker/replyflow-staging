// ============================================================
// POST /api/contacts/import/extract
//
// Extract plain text from a .docx so the contacts import modal
// can reuse the same phone/name/email/company/tags parser as CSV.
// Word tables come through as tab-separated rows (mammoth).
// ============================================================

import { NextResponse } from "next/server";
import mammoth from "mammoth";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { detectFileKind } from "@/lib/ai/extract-file";

const MAX_BYTES = 8 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const { userId } = await requireRole("agent");
    const limit = checkRateLimit(
      `contacts-import-extract:${userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { error: "Expected multipart form data" },
        { status: 400 },
      );
    }

    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file is required" }, { status: 400 });
    }

    if (file.size <= 0) {
      return NextResponse.json({ error: "File is empty" }, { status: 400 });
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "File is too large (max 8 MB)" },
        { status: 400 },
      );
    }

    const filename = file.name || "contacts.docx";
    if (
      filename.toLowerCase().endsWith(".doc") &&
      !filename.toLowerCase().endsWith(".docx")
    ) {
      return NextResponse.json(
        { error: "Legacy .doc is not supported — save as .docx and try again" },
        { status: 400 },
      );
    }

    const kind = detectFileKind(filename, file.type);
    if (kind !== "docx") {
      return NextResponse.json(
        { error: "Only .docx Word files are supported here" },
        { status: 400 },
      );
    }

    let text = "";
    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      const result = await mammoth.extractRawText({ buffer });
      text = (result.value ?? "").replace(/\r\n/g, "\n").trim();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "DOCX parse failed";
      return NextResponse.json(
        { error: `Could not read DOCX: ${msg}` },
        { status: 422 },
      );
    }

    if (!text) {
      return NextResponse.json(
        { error: "No readable text found in that Word file" },
        { status: 422 },
      );
    }

    return NextResponse.json({ text });
  } catch (err) {
    return toErrorResponse(err);
  }
}
