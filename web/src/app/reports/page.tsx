"use client";

import { useEffect, useState } from "react";
import { Download, FileText, Printer } from "lucide-react";
import { generateBackendReport } from "@/lib/api";
import { formatBytes } from "@/lib/stats";
import { listLocalExperiments } from "@/lib/storage";
import type { LocalExperiment } from "@/lib/types";

export default function ReportsPage() {
  const [experiments, setExperiments] = useState<LocalExperiment[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [backendStatus, setBackendStatus] = useState<string | null>(null);

  useEffect(() => {
    listLocalExperiments().then((list) => {
      setExperiments(list);
      if (list.length > 0) setSelectedId(list[0].localId);
    });
  }, []);

  const selected = experiments.find((e) => e.localId === selectedId) || null;

  const buildReportPayload = (exp: LocalExperiment) => ({
    schemaVersion: "1.0",
    generatedAt: new Date().toISOString(),
    executionAttestation:
      "All inference timings in this report were measured locally on the edge device browser via performance.now().",
    experiment: {
      localId: exp.localId,
      backendId: exp.backendId || null,
      name: exp.name,
      description: exp.description,
      startedAt: exp.startedAt,
      completedAt: exp.completedAt,
      inputSource: exp.inputSource,
      inputResolution: exp.inputResolution,
      executionBackend: exp.executionBackend,
      warmupIterations: exp.warmupIterations,
      measuredIterations: exp.measuredIterations,
    },
    model: {
      name: exp.modelName,
      format: exp.modelFormat,
      quantization: exp.modelQuantization,
      checksum: exp.modelChecksum,
    },
    device: {
      name: exp.deviceName,
      model: exp.deviceModel,
      thermalStatus: exp.thermalStatus,
    },
    measurements: {
      meanLatencyMs: { value: exp.stats.meanMs, source: "directly_measured" },
      medianLatencyMs: { value: exp.stats.medianMs, source: "directly_measured" },
      p90LatencyMs: { value: exp.stats.p90Ms, source: "directly_measured" },
      p95LatencyMs: { value: exp.stats.p95Ms, source: "directly_measured" },
      minLatencyMs: { value: exp.stats.minMs, source: "directly_measured" },
      maxLatencyMs: { value: exp.stats.maxMs, source: "directly_measured" },
      stdDevMs: { value: exp.stats.stdDevMs, source: "derived_estimate" },
      throughputFps: { value: exp.stats.throughputFps, source: "derived_estimate" },
      modelLoadTimeMs: { value: exp.modelLoadTimeMs, source: "directly_measured" },
      jsHeapUsedBytes: {
        value: exp.memoryUsageBytes,
        source: exp.memoryUsageBytes !== null ? "system_reported" : "unavailable",
      },
      batteryStartPct: {
        value: exp.batteryStartPct,
        source: exp.batteryStartPct !== null ? "system_reported" : "unavailable",
      },
      batteryEndPct: {
        value: exp.batteryEndPct,
        source: exp.batteryEndPct !== null ? "system_reported" : "unavailable",
      },
    },
    accuracyMetrics: exp.accuracyMetrics || null,
    reproducibility: exp.reproducibility,
    limitations: [
      "JS heap metrics (performance.memory) are Chromium-specific and exclude native GPU VRAM.",
      "Battery percentage changes are coarse OS reports and not direct energy (joule) measurements.",
      "Web APIs do not expose Android thermal zone temperatures directly.",
    ],
  });

  const downloadJson = () => {
    if (!selected) return;
    const payload = buildReportPayload(selected);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edgemind-report-${selected.localId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const persistToBackend = async () => {
    if (!selected?.backendId) {
      setBackendStatus("Sync this experiment to the backend first before storing a server-side report.");
      return;
    }
    try {
      const rep = await generateBackendReport(selected.backendId);
      setBackendStatus(`Saved server report #${rep.id.slice(0, 8)} at ${new Date(rep.generated_at).toLocaleTimeString()}.`);
    } catch (err) {
      setBackendStatus(err instanceof Error ? err.message : "Failed to persist report");
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Experiment Reports</h1>
          <p className="text-sm text-muted mt-1">
            Generate reproducible research reports with measurement provenance, JSON download, and printable PDF layout.
          </p>
        </div>
        {selected && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={downloadJson} className="btn-secondary inline-flex items-center gap-2">
              <Download className="w-4 h-4" />
              Export JSON
            </button>
            <button type="button" onClick={() => window.print()} className="btn-secondary inline-flex items-center gap-2">
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button type="button" onClick={persistToBackend} className="btn-primary">
              Save to backend
            </button>
          </div>
        )}
      </div>

      {backendStatus && <div className="no-print panel p-3 text-xs text-muted">{backendStatus}</div>}

      {experiments.length === 0 ? (
        <div className="panel p-8 text-center space-y-2">
          <FileText className="w-7 h-7 text-subtle mx-auto" />
          <div className="text-base font-medium">No experiments available for reporting</div>
          <p className="text-xs text-muted">Run a benchmark in Experiments first to generate a reproducible report.</p>
        </div>
      ) : (
        <>
          <div className="no-print panel p-4">
            <label htmlFor="report-select" className="block text-xs text-muted mb-1.5">
              Select experiment
            </label>
            <select
              id="report-select"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="input-field max-w-md"
            >
              {experiments.map((e) => (
                <option key={e.localId} value={e.localId}>
                  {e.name} — {e.stats.meanMs} ms ({new Date(e.startedAt).toLocaleDateString()})
                </option>
              ))}
            </select>
          </div>

          {selected && (
            <article className="panel p-6 space-y-6">
              <header className="border-b border-border pb-4 space-y-1">
                <h2 className="text-xl font-semibold">{selected.name}</h2>
                <p className="text-xs text-muted">
                  EdgeMind Reproducible Benchmark Report · Generated {new Date().toLocaleString()}
                </p>
              </header>

              <section className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="space-y-1">
                  <div className="font-semibold text-ink">Device</div>
                  <div className="text-muted">{selected.deviceName}</div>
                  <div className="text-subtle font-mono">{selected.deviceModel}</div>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-ink">Model</div>
                  <div className="text-muted">
                    {selected.modelName} ({selected.modelFormat.toUpperCase()})
                  </div>
                  <div className="text-subtle font-mono break-all">{selected.modelChecksum}</div>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-ink">Configuration</div>
                  <div className="text-muted font-mono">
                    {selected.executionBackend} · {selected.inputResolution}
                  </div>
                  <div className="text-subtle font-mono">
                    {selected.warmupIterations} warm-up / {selected.measuredIterations} measured
                  </div>
                </div>
              </section>

              <section className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-muted border-b border-border">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Metric</th>
                      <th className="py-2 pr-3 font-medium">Value</th>
                      <th className="py-2 font-medium">Measurement source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    <tr>
                      <td className="py-2 pr-3 font-sans">Mean latency</td>
                      <td className="py-2 pr-3">{selected.stats.meanMs} ms</td>
                      <td className="py-2 text-muted">directly_measured</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 font-sans">Median latency (P50)</td>
                      <td className="py-2 pr-3">{selected.stats.medianMs} ms</td>
                      <td className="py-2 text-muted">directly_measured</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 font-sans">P90 / P95 latency</td>
                      <td className="py-2 pr-3">
                        {selected.stats.p90Ms} ms / {selected.stats.p95Ms} ms
                      </td>
                      <td className="py-2 text-muted">directly_measured</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 font-sans">Min / Max latency</td>
                      <td className="py-2 pr-3">
                        {selected.stats.minMs} ms / {selected.stats.maxMs} ms
                      </td>
                      <td className="py-2 text-muted">directly_measured</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 font-sans">Throughput</td>
                      <td className="py-2 pr-3">{selected.stats.throughputFps} FPS</td>
                      <td className="py-2 text-muted">derived_estimate (1000 / mean)</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 font-sans">Model load time</td>
                      <td className="py-2 pr-3">{selected.modelLoadTimeMs} ms</td>
                      <td className="py-2 text-muted">directly_measured</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 font-sans">JS heap usage</td>
                      <td className="py-2 pr-3">{formatBytes(selected.memoryUsageBytes)}</td>
                      <td className="py-2 text-muted">
                        {selected.memoryUsageBytes !== null ? "system_reported" : "unavailable"}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 font-sans">Battery start → end</td>
                      <td className="py-2 pr-3">
                        {selected.batteryStartPct !== null
                          ? `${selected.batteryStartPct}% → ${selected.batteryEndPct ?? "?"}%`
                          : "Unavailable"}
                      </td>
                      <td className="py-2 text-muted">
                        {selected.batteryStartPct !== null ? "system_reported" : "unavailable"}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </section>

              <section className="text-xs text-muted space-y-1 border-t border-border pt-4">
                <div className="font-semibold text-ink">Methodological notes & limitations</div>
                <p>
                  All inference executions ran locally on the edge device browser. The EdgeMind backend does not
                  perform model inference. JS heap figures reflect Chromium heap memory and not full GPU VRAM.
                </p>
              </section>
            </article>
          )}
        </>
      )}
    </div>
  );
}
