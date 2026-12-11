"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Camera, Cpu, FlaskConical, RefreshCw, ShieldCheck } from "lucide-react";
import { MetricTile } from "@/components/MetricTile";
import { checkBackendHealth } from "@/lib/api";
import { formatBytes } from "@/lib/stats";
import { listLocalExperiments, listLocalModels } from "@/lib/storage";
import { collectDeviceCapabilities } from "@/lib/telemetry";
import type { DeviceCapabilities, LocalExperiment, ModelSpec } from "@/lib/types";

export default function OverviewPage() {
  const [caps, setCaps] = useState<DeviceCapabilities | null>(null);
  const [models, setModels] = useState<ModelSpec[]>([]);
  const [experiments, setExperiments] = useState<LocalExperiment[]>([]);
  const [backendOk, setBackendOk] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    const [c, m, e, h] = await Promise.all([
      collectDeviceCapabilities(),
      listLocalModels(),
      listLocalExperiments(),
      checkBackendHealth(),
    ]);
    setCaps(c);
    setModels(m);
    setExperiments(e);
    setBackendOk(h.ok);
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const installedModels = models.filter((m) => m.installed);
  const totalInferences = experiments.reduce((acc, e) => acc + e.measuredIterations, 0);
  const avgMeanLatency =
    experiments.length > 0
      ? (experiments.reduce((acc, e) => acc + e.stats.meanMs, 0) / experiments.length).toFixed(2)
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Device overview</h1>
          <p className="text-sm text-muted mt-1">
            On-device Edge AI laboratory — all inference executes locally on this device.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={loadAll} className="btn-secondary inline-flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh telemetry
          </button>
          <Link href="/studio" className="btn-primary inline-flex items-center gap-2">
            <Camera className="w-4 h-4" />
            Open Inference Studio
          </Link>
        </div>
      </div>

      {/* Primary KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Installed local models"
          value={String(installedModels.length)}
          subvalue={`${models.length} total in local catalog`}
          source="directly_measured"
        />
        <MetricTile
          label="Local experiments"
          value={String(experiments.length)}
          subvalue={`${experiments.filter((e) => e.syncStatus === "synced").length} synced to backend`}
          source="directly_measured"
        />
        <MetricTile
          label="Measured inference runs"
          value={String(totalInferences)}
          subvalue="Excludes warm-up iterations"
          source="directly_measured"
        />
        <MetricTile
          label="Mean latency across runs"
          value={avgMeanLatency ? `${avgMeanLatency} ms` : "No runs yet"}
          subvalue={backendOk === true ? "Backend API reachable" : backendOk === false ? "Offline / Backend unreachable" : "Checking backend..."}
          source={avgMeanLatency ? "derived_estimate" : "unavailable"}
        />
      </section>

      {/* Hardware Telemetry */}
      <section className="panel p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-accent" />
            <h2 className="text-base font-semibold">Live device capabilities</h2>
          </div>
          <span className="text-xs text-muted">
            {caps ? `Captured ${new Date(caps.capturedAt).toLocaleTimeString()}` : "Detecting..."}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <div className="p-3 rounded-lg bg-bg border border-border">
            <div className="text-xs text-muted">Device / OS</div>
            <div className="font-mono text-ink mt-1 truncate">{caps ? caps.osLabel : "Detecting..."}</div>
            <div className="text-xs text-subtle truncate mt-0.5">{caps?.deviceModelGuess || "Unavailable"}</div>
          </div>
          <div className="p-3 rounded-lg bg-bg border border-border">
            <div className="text-xs text-muted">CPU & Memory</div>
            <div className="font-mono text-ink mt-1">
              {caps?.hardwareConcurrency ? `${caps.hardwareConcurrency} logical cores` : "Unavailable"}
            </div>
            <div className="text-xs text-subtle mt-0.5">
              RAM hint: {caps?.deviceMemoryGB ? `${caps.deviceMemoryGB} GB` : "Unavailable"}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-bg border border-border">
            <div className="text-xs text-muted">Storage & JS Heap</div>
            <div className="font-mono text-ink mt-1">{formatBytes(caps?.storageAvailableBytes)}</div>
            <div className="text-xs text-subtle mt-0.5">
              JS Heap: {formatBytes(caps?.jsHeapUsedBytes)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-bg border border-border">
            <div className="text-xs text-muted">Battery & Thermal</div>
            <div className="font-mono text-ink mt-1">
              {caps?.batteryLevelPct !== null && caps?.batteryLevelPct !== undefined
                ? `${caps.batteryLevelPct}% ${caps.batteryCharging ? "(charging)" : "(discharging)"}`
                : "Unavailable"}
            </div>
            <div className="text-xs text-subtle truncate mt-0.5" title={caps?.thermalStatus}>
              Thermal: Unavailable in Web API
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <span className="px-2.5 py-1 rounded-md bg-bg border border-border font-mono">
            WASM: {caps?.wasmSupported ? "Supported" : "Unavailable"}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-bg border border-border font-mono">
            WebGL: {caps?.webglSupported ? "Supported" : "Unavailable"}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-bg border border-border font-mono">
            WebGPU: {caps?.webgpuSupported ? "Supported" : "Unavailable"}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-bg border border-border font-mono">
            Camera API: {caps?.cameraApiSupported ? "Available" : "Unavailable"}
          </span>
          <span className="px-2.5 py-1 rounded-md bg-bg border border-border font-mono">
            Motion Sensors: {caps?.sensorsSupported ? "Available" : "Unavailable"}
          </span>
        </div>

        {caps?.webglRenderer && caps.webglRenderer !== "Unavailable" && (
          <p className="text-xs text-subtle font-mono truncate">
            WebGL renderer: {caps.webglRenderer}
          </p>
        )}
      </section>

      {/* Recent Experiments + Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="panel p-5 lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Recent experiments</h2>
            <Link href="/experiments" className="text-xs text-accent hover:underline inline-flex items-center gap-1">
              View all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {experiments.length === 0 ? (
            <div className="p-6 rounded-lg bg-bg border border-border text-center space-y-2">
              <FlaskConical className="w-6 h-6 text-subtle mx-auto" />
              <div className="text-sm font-medium">No experiments recorded yet</div>
              <p className="text-xs text-muted max-w-md mx-auto">
                Run your first on-device benchmark in Experiments or test live camera object detection in Inference Studio.
              </p>
              <div className="pt-2">
                <Link href="/experiments" className="btn-primary inline-block">
                  Run first benchmark
                </Link>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted border-b border-border">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Experiment</th>
                    <th className="py-2 pr-3 font-medium">Backend</th>
                    <th className="py-2 pr-3 font-medium">Mean</th>
                    <th className="py-2 pr-3 font-medium">P95</th>
                    <th className="py-2 font-medium">Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {experiments.slice(0, 6).map((exp) => (
                    <tr key={exp.localId}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-ink">{exp.name}</div>
                        <div className="text-xs text-subtle">
                          {exp.modelName} ({exp.inputResolution})
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-muted">{exp.executionBackend}</td>
                      <td className="py-2.5 pr-3 font-mono">{exp.stats.meanMs} ms</td>
                      <td className="py-2.5 pr-3 font-mono">{exp.stats.p95Ms} ms</td>
                      <td className="py-2.5 text-xs">
                        <span
                          className={
                            exp.syncStatus === "synced"
                              ? "text-ok"
                              : exp.syncStatus === "failed"
                                ? "text-err"
                                : "text-warn"
                          }
                        >
                          {exp.syncStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-ok" />
            <h2 className="text-base font-semibold">Edge execution guarantee</h2>
          </div>
          <p className="text-xs text-muted leading-relaxed">
            Every prediction, bounding box, and latency measurement in EdgeMind is produced locally in this
            browser via TensorFlow.js or ONNX Runtime Web. Camera frames and sensor data are never uploaded
            to the backend.
          </p>
          <div className="space-y-2 pt-1">
            <Link href="/studio" className="btn-secondary w-full flex items-center justify-between text-xs">
              <span>Live camera inference</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link href="/models" className="btn-secondary w-full flex items-center justify-between text-xs">
              <span>Import local .onnx model</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link href="/benchmarks" className="btn-secondary w-full flex items-center justify-between text-xs">
              <span>Compare benchmarks</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
