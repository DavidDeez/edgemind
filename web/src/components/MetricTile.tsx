import type { MeasurementSource } from "@/lib/types";

interface MetricTileProps {
  label: string;
  value: string;
  subvalue?: string;
  source?: MeasurementSource;
}

const SOURCE_LABELS: Record<MeasurementSource, string> = {
  directly_measured: "Directly measured",
  system_reported: "System reported",
  derived_estimate: "Derived estimate",
  unavailable: "Unavailable",
};

export function MetricTile({ label, value, subvalue, source }: MetricTileProps) {
  return (
    <div className="panel p-4 flex flex-col justify-between gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted truncate">{label}</span>
        {source && (
          <span className="text-[11px] text-subtle shrink-0">{SOURCE_LABELS[source]}</span>
        )}
      </div>
      <div className="font-mono text-xl font-semibold text-ink truncate">{value}</div>
      {subvalue && <div className="text-xs text-muted truncate">{subvalue}</div>}
    </div>
  );
}
