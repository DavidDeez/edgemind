"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, Gauge } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatBytes } from "@/lib/stats";
import { listLocalExperiments } from "@/lib/storage";
import type { LocalExperiment } from "@/lib/types";

export default function BenchmarksPage() {
  const [experiments, setExperiments] = useState<LocalExperiment[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      const list = await listLocalExperiments();
      setExperiments(list);
      if (list.length >= 2) {
        setSelectedIds([list[0].localId, list[1].localId]);
      }
    })();
  }, []);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selected = useMemo(
    () => experiments.filter((e) => selectedIds.includes(e.localId)),
    [experiments, selectedIds]
  );

  const warnings = useMemo(() => {
    if (selected.length < 2) return [];
    const list: string[] = [];
    const devices = new Set(selected.map((s) => s.deviceModel));
    const resolutions = new Set(selected.map((s) => s.inputResolution));
    const backends = new Set(selected.map((s) => s.executionBackend));
    const iters = new Set(selected.map((s) => s.measuredIterations));

    if (devices.size > 1) {
      list.push("Selected runs executed on different devices — hardware differences affect direct comparison.");
    }
    if (resolutions.size > 1) {
      list.push(`Input resolutions differ (${Array.from(resolutions).join(", ")}).`);
    }
    if (backends.size > 1) {
      list.push(`Execution backends differ (${Array.from(backends).join(", ")}).`);
    }
    if (iters.size > 1) {
      list.push("Measured iteration counts differ across selected benchmarks.");
    }
    return list;
  }, [selected]);

  const chartData = selected.map((s) => ({
    name: s.name.length > 22 ? `${s.name.slice(0, 22)}...` : s.name,
    Mean: s.stats.meanMs,
    Median: s.stats.medianMs,
    P95: s.stats.p95Ms,
    FPS: s.stats.throughputFps,
  }));

  const exportComparison = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      warnings,
      comparedBenchmarks: selected,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edgemind-comparison-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Benchmark Lab</h1>
          <p className="text-sm text-muted mt-1">
            Compare latency distributions, throughput, load time, and memory across real on-device runs.
          </p>
        </div>
        <button
          type="button"
          disabled={selected.length < 2}
          onClick={exportComparison}
          className="btn-secondary inline-flex items-center gap-2"
        >
          <Download className="w-4 h-4" />
          Export comparison JSON
        </button>
      </div>

      {experiments.length < 2 ? (
        <div className="panel p-8 text-center space-y-2">
          <Gauge className="w-7 h-7 text-subtle mx-auto" />
          <div className="text-base font-medium">At least two recorded benchmarks are required</div>
          <p className="text-xs text-muted max-w-md mx-auto">
            Currently {experiments.length} local benchmark{experiments.length === 1 ? "" : "s"} recorded.
            Run two different models, backends (WebGL vs CPU), or input resolutions (224 vs 320) in Experiments to compare them here.
          </p>
        </div>
      ) : (
        <>
          <section className="panel p-4 space-y-3">
            <div className="text-xs text-muted">Select two or more experiments to compare:</div>
            <div className="flex flex-wrap gap-2">
              {experiments.map((e) => {
                const active = selectedIds.includes(e.localId);
                return (
                  <button
                    key={e.localId}
                    type="button"
                    onClick={() => toggleSelect(e.localId)}
                    className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                      active
                        ? "bg-elevated border-accent text-ink font-medium"
                        : "bg-bg border-border text-muted hover:text-ink"
                    }`}
                  >
                    {e.name} ({e.stats.meanMs} ms)
                  </button>
                );
              })}
            </div>
          </section>

          {warnings.length > 0 && (
            <section className="panel p-4 border-warn space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-warn">
                <AlertTriangle className="w-4 h-4" />
                <span>Experimental condition differences detected</span>
              </div>
              <ul className="list-disc pl-5 text-xs text-muted space-y-0.5">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </section>
          )}

          {selected.length >= 2 && (
            <>
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="panel p-5 space-y-3">
                  <h2 className="text-sm font-semibold">Latency comparison (ms — lower is better)</h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#222933" />
                        <XAxis dataKey="name" stroke="#98a4b3" fontSize={11} />
                        <YAxis stroke="#98a4b3" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#12161c",
                            borderColor: "#323c4b",
                            color: "#eef2f6",
                            fontSize: 12,
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="Mean" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Median" fill="#22c55e" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="P95" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="panel p-5 space-y-3">
                  <h2 className="text-sm font-semibold">Throughput comparison (FPS — higher is better)</h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#222933" />
                        <XAxis dataKey="name" stroke="#98a4b3" fontSize={11} />
                        <YAxis stroke="#98a4b3" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#12161c",
                            borderColor: "#323c4b",
                            color: "#eef2f6",
                            fontSize: 12,
                          }}
                        />
                        <Bar dataKey="FPS" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </section>

              <section className="panel p-5 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-muted border-b border-border">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Experiment</th>
                      <th className="py-2 pr-3 font-medium">Backend</th>
                      <th className="py-2 pr-3 font-medium">Resolution</th>
                      <th className="py-2 pr-3 font-medium">Load time</th>
                      <th className="py-2 pr-3 font-medium">Mean</th>
                      <th className="py-2 pr-3 font-medium">Median</th>
                      <th className="py-2 pr-3 font-medium">P95</th>
                      <th className="py-2 pr-3 font-medium">FPS</th>
                      <th className="py-2 pr-3 font-medium">JS Heap</th>
                      <th className="py-2 font-medium">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono text-xs">
                    {selected.map((s) => (
                      <tr key={s.localId}>
                        <td className="py-2.5 pr-3 font-sans">
                          <div className="font-medium text-ink">{s.name}</div>
                          <div className="text-subtle">{s.modelName}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-muted">{s.executionBackend}</td>
                        <td className="py-2.5 pr-3">{s.inputResolution}</td>
                        <td className="py-2.5 pr-3">{s.modelLoadTimeMs} ms</td>
                        <td className="py-2.5 pr-3 text-ink">{s.stats.meanMs} ms</td>
                        <td className="py-2.5 pr-3">{s.stats.medianMs} ms</td>
                        <td className="py-2.5 pr-3">{s.stats.p95Ms} ms</td>
                        <td className="py-2.5 pr-3 text-accent">{s.stats.throughputFps}</td>
                        <td className="py-2.5 pr-3">{formatBytes(s.memoryUsageBytes)}</td>
                        <td className="py-2.5">
                          {s.accuracyMetrics
                            ? `${(s.accuracyMetrics.accuracy * 100).toFixed(1)}% (n=${s.accuracyMetrics.datasetSize})`
                            : "Not evaluated"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
