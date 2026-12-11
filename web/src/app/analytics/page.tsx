"use client";

import { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { listLocalExperiments } from "@/lib/storage";
import type { LocalExperiment } from "@/lib/types";

export default function AnalyticsPage() {
  const [experiments, setExperiments] = useState<LocalExperiment[]>([]);

  useEffect(() => {
    listLocalExperiments().then((list) => setExperiments([...list].reverse()));
  }, []);

  const trendData = experiments.map((e, i) => ({
    run: `#${i + 1} ${e.name.slice(0, 14)}`,
    meanMs: e.stats.meanMs,
    p95Ms: e.stats.p95Ms,
    fps: e.stats.throughputFps,
    heapMB: e.memoryUsageBytes ? Number((e.memoryUsageBytes / (1024 * 1024)).toFixed(1)) : null,
  }));

  const latest = experiments.length > 0 ? experiments[experiments.length - 1] : null;
  const perIterData = latest
    ? latest.rawLatenciesMs.map((ms, idx) => ({ iter: idx + 1, latencyMs: ms }))
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Performance Analytics</h1>
        <p className="text-sm text-muted mt-1">
          Historical latency trends, throughput, memory usage, and per-iteration stability from real recorded runs.
        </p>
      </div>

      {experiments.length === 0 ? (
        <div className="panel p-8 text-center space-y-2">
          <BarChart3 className="w-7 h-7 text-subtle mx-auto" />
          <div className="text-base font-medium">No telemetry history yet</div>
          <p className="text-xs text-muted max-w-md mx-auto">
            EdgeMind never fabricates historical charts. Execute one or more benchmarks in Experiments to populate real analytics.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="panel p-5 space-y-3">
            <h2 className="text-sm font-semibold">Mean & P95 latency across experiments (ms)</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#222933" />
                  <XAxis dataKey="run" stroke="#98a4b3" fontSize={11} />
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
                  <Line type="monotone" dataKey="meanMs" name="Mean (ms)" stroke="#38bdf8" strokeWidth={2} />
                  <Line type="monotone" dataKey="p95Ms" name="P95 (ms)" stroke="#f59e0b" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="panel p-5 space-y-3">
            <h2 className="text-sm font-semibold">Throughput trend (FPS)</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#222933" />
                  <XAxis dataKey="run" stroke="#98a4b3" fontSize={11} />
                  <YAxis stroke="#98a4b3" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#12161c",
                      borderColor: "#323c4b",
                      color: "#eef2f6",
                      fontSize: 12,
                    }}
                  />
                  <Line type="monotone" dataKey="fps" name="Throughput (FPS)" stroke="#22c55e" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {latest && perIterData.length > 0 && (
            <section className="panel p-5 space-y-3 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">
                  Per-iteration latency stability — {latest.name}
                </h2>
                <span className="text-xs font-mono text-muted">
                  σ = {latest.stats.stdDevMs} ms · n = {latest.stats.count}
                </span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={perIterData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#222933" />
                    <XAxis dataKey="iter" stroke="#98a4b3" fontSize={11} />
                    <YAxis stroke="#98a4b3" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#12161c",
                        borderColor: "#323c4b",
                        color: "#eef2f6",
                        fontSize: 12,
                      }}
                    />
                    <Line type="monotone" dataKey="latencyMs" name="Latency (ms)" stroke="#38bdf8" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
