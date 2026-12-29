"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  downloadBlob,
  downloadTextFile,
  printTableAsPdf,
  toCsv,
  toXlsxBlob,
  type PrintMetaRow,
} from "@/lib/reports/export-table";

export function formatExportTimestamp(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function ReportExportButtons(props: {
  disabled: boolean;
  fileStem: string;
  sheetName: string;
  title: string;
  subtitle: string;
  headers: string[];
  rows: string[][];
  meta?: PrintMetaRow[];
}) {
  const t = useTranslations("Reports");
  const [pdfError, setPdfError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={props.disabled}
          onClick={() =>
            downloadTextFile(
              `${props.fileStem}.csv`,
              "text/csv;charset=utf-8",
              toCsv(props.headers, props.rows),
            )
          }
        >
          {t("exportCsv")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={props.disabled}
          onClick={() =>
            downloadBlob(
              `${props.fileStem}.xlsx`,
              toXlsxBlob(props.sheetName, props.headers, props.rows),
            )
          }
        >
          {t("exportExcel")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={props.disabled}
          onClick={() => {
            const ok = printTableAsPdf(
              props.title,
              props.subtitle,
              props.headers,
              props.rows,
              props.meta,
            );
            setPdfError(ok ? null : t("exportPdfError"));
          }}
        >
          {t("exportPdf")}
        </Button>
      </div>
      {pdfError ? (
        <p className="text-sm text-destructive">{pdfError}</p>
      ) : (
        <p className="text-xs text-muted-foreground">{t("exportPdfHint")}</p>
      )}
    </div>
  );
}
