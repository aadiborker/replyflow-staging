"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  formatIsoRangeLabel,
  lastNRange,
  type DateRangeUnit,
  type IsoDateRange,
} from "@/lib/reports/date-range";

const inputClassName =
  "flex h-9 rounded-md border border-input bg-background px-3 text-sm";

export function ReportDateRange(props: {
  idPrefix: string;
  from: string;
  to: string;
  loading?: boolean;
  runLabel: string;
  onChange: (range: IsoDateRange) => void;
  onApply: (range: IsoDateRange) => void;
}) {
  const t = useTranslations("Reports");
  const [amount, setAmount] = useState(1);
  const [unit, setUnit] = useState<DateRangeUnit>("week");

  const apply = (range: IsoDateRange) => {
    props.onChange(range);
    props.onApply(range);
  };

  const selectUnit = (next: DateRangeUnit) => {
    setUnit(next);
    apply(lastNRange(amount, next));
  };

  const changeAmount = (raw: string) => {
    const next = Math.max(1, Math.min(99, Number(raw) || 1));
    setAmount(next);
    props.onChange(lastNRange(next, unit));
  };

  const unitLabel =
    unit === "day"
      ? t("rangeUnitDays")
      : unit === "week"
        ? t("rangeUnitWeeks")
        : unit === "month"
          ? t("rangeUnitMonths")
          : t("rangeUnitYears");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(
          [
            { unit: "day", label: t("rangePresetDay") },
            { unit: "week", label: t("rangePresetWeek") },
            { unit: "month", label: t("rangePresetMonth") },
            { unit: "year", label: t("rangePresetYear") },
          ] as const
        ).map((preset) => (
          <Button
            key={preset.unit}
            type="button"
            variant={unit === preset.unit ? "default" : "outline"}
            size="sm"
            disabled={props.loading}
            onClick={() => selectUnit(preset.unit)}
          >
            {preset.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${props.idPrefix}-amount`}>{t("rangeLast")}</Label>
          <input
            id={`${props.idPrefix}-amount`}
            type="number"
            min={1}
            max={99}
            value={amount}
            onChange={(e) => changeAmount(e.target.value)}
            className={`${inputClassName} w-20`}
          />
        </div>
        <p className="mb-2 text-sm text-muted-foreground">{unitLabel}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={props.loading}
          onClick={() => apply(lastNRange(amount, unit))}
        >
          {t("rangeApply")}
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor={`${props.idPrefix}-from`}>{t("volumeFrom")}</Label>
          <input
            id={`${props.idPrefix}-from`}
            type="date"
            value={props.from}
            onChange={(e) =>
              props.onChange({ from: e.target.value, to: props.to })
            }
            className={inputClassName}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${props.idPrefix}-to`}>{t("volumeTo")}</Label>
          <input
            id={`${props.idPrefix}-to`}
            type="date"
            value={props.to}
            onChange={(e) =>
              props.onChange({ from: props.from, to: e.target.value })
            }
            className={inputClassName}
          />
        </div>
        <Button
          type="button"
          size="sm"
          disabled={props.loading || !props.from || !props.to}
          onClick={() => apply({ from: props.from, to: props.to })}
        >
          {props.loading ? t("volumeLoading") : props.runLabel}
        </Button>
      </div>

      <p className="text-sm text-muted-foreground">
        {t("rangeShowing", { range: formatIsoRangeLabel(props.from, props.to) })}
      </p>
    </div>
  );
}
