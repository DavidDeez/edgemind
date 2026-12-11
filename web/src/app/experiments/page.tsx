"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  FlaskConical,
  Play,
  Search,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { createModelAdapter, createOffscreenFrame, runOnDeviceBenchmark } from "@/lib/inference/engine";
import { computeClassificationMetrics, formatBytes } from "@/lib/stats";
import {
  deleteLocalExperiment,
  listLocalExperiments,
  listLocalModels,
  saveLocalExperiment,
} from "@/lib/storage";
import type { AccuracyMetrics, LocalExperiment, ModelSpec } from "@/lib/types";

interface LabelledItem {
  id: string;
  fileName: string;
  url: string;
  groundTruth: string;
}

export default function ExperimentsPage() {
  const [models, setModels] = useState<ModelSpec[]>([]);
  const [experiments, setExperiments] = useState<LocalExperiment[]>([]);
  const [search, setSearch] = useState("");

  // New benchmark form
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [modelId, setModelId] = useState("");
  const [backend, setBackend] = useState<"auto" | "webgl" | "cpu" | "wasm">("auto");
  const [resolution, setResolution] = useState<number>(320);
  const [warmup, setWarmup] = useState<number>(10);
  const [iterations, setIterations] = useState<number>(50);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Run state
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{
    phase: string;
    completed: number;
    total: number;
    lastLatencyMs?: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Labelled accuracy evaluation state
  const [evalTargetId, setEvalTargetId] = useState<string>("");
  const [labelledItems, setLabelledItems] = useState<LabelledItem[]>([]);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<AccuracyMetrics | null>(null);

  const refresh = async () => {
    const [m, e] = await Promise.all([listLocalModels(), listLocalExperiments()]);
    const installed = m.filter((x) => x.installed);
    setModels(installed);
    setExperiments(e);
    if (!modelId && installed.length > 0) setModelId(installed[0].id);
    if (!evalTargetId && e.length > 0) setEvalTargetId(e[0].localId);
  };

  useEffect(() => {
    refresh();
    const onSynced = () => {
      refresh();
    };
    window.addEventListener("edgemind:synced", onSynced);
    return () => window.removeEventListener("edgemind:synced", onSynced);
  }, []);

  const handleRunBenchmark = async (e: React.FormEvent) => {
    e.preventDefault();
    const model = models.find((m) => m.id === modelId);
    if (!model) {
      setErrorMsg("Select an installed model first.");
      return;
    }

    setErrorMsg(null);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await runOnDeviceBenchmark({
        experimentName: name || `${model.name} (${resolution}x${resolution})`,
        description,
        model,
        preferredBackend: backend,
        inputSize: resolution,
        inputSource: uploadedImageUrl ? "uploaded_image" : "synthetic_image",
        sourceElement: uploadedImageUrl ? imgRef.current : null,
        warmupIterations: Math.max(0, warmup),
        measuredIterations: Math.max(1, iterations),
        onProgress: (p) => setProgress(p),
        signal: controller.signal,
      });
      setName("");
      setDescription("");
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Benchmark failed");
    } finally {
      setRunning(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const handleExportJson = (exp: LocalExperiment) => {
    const blob = new Blob([JSON.stringify(exp, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edgemind-${exp.localId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = (exp: LocalExperiment) => {
    const header = "iteration,latency_ms,model,backend,resolution\n";
    const rows = exp.rawLatenciesMs
      .map(
        (lat, idx) =>
          `${idx + 1},${lat},"${exp.modelName.replace(/"/g, '""')}",${exp.executionBackend},${exp.inputResolution}`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edgemind-${exp.localId}-latencies.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLabelledFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const next: LabelledItem[] = files.map((file, i) => ({
      id: `${Date.now()}-${i}`,
      fileName: file.name,
      url: URL.createObjectURL(file),
      groundTruth: file.name.replace(/\.[^.]+$/, "").replace(/[_-]\d+$/, "").replace(/[_-]/g, " "),
    }));
    setLabelledItems((prev) => [...prev, ...next]);
    e.target.value = "";
  };

  const runAccuracyEvaluation = async () => {
    const exp = experiments.find((x) => x.localId === evalTargetId);
    if (!exp) return;
    const model = models.find((m) => m.id === exp.modelId);
    if (!model) {
      setErrorMsg("Original model is not installed locally.");
      return;
    }
    if (labelledItems.length === 0) {
      setErrorMsg("Add at least one labelled test image before evaluating accuracy.");
      return;
    }

    setEvaluating(true);
    setErrorMsg(null);
    const adapter = createModelAdapter(model, 224);
    try {
      await adapter.load("auto");
      const pairs: { truth: string; predicted: string }[] = [];

      for (const item of labelledItems) {
        const img = new Image();
        img.src = item.url;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error(`Failed to decode ${item.fileName}`));
        });
        const frame = createOffscreenFrame(img, 224, 224);
        const out = await adapter.infer(frame);
        let predicted = "unpredicted";
        if (out.classifications && out.classifications.length > 0) {
          predicted = out.classifications[0].label.split(",")[0].trim();
        } else if (out.detections && out.detections.length > 0) {
          predicted = out.detections[0].label;
        }
        pairs.push({ truth: item.groundTruth, predicted });
      }

      const metrics = computeClassificationMetrics(pairs);
      setEvalResult(metrics);
      await saveLocalExperiment({ ...exp, accuracyMetrics: metrics, syncStatus: "pending" });
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Accuracy evaluation failed");
    } finally {
      await adapter.dispose();
      setEvaluating(false);
    }
  };

  const filtered = experiments.filter(
    (e) =>
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      e.modelName.toLowerCase().includes(search.toLowerCase()) ||
      e.executionBackend.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Experiment Manager</h1>
        <p className="text-sm text-muted mt-1">
          Configure and run reproducible on-device benchmarks with separate warm-up and measured phases.
        </p>
      </div>

      {/* Create & Run Benchmark */}
      <form onSubmit={handleRunBenchmark} className="panel p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Run new on-device benchmark</h2>
          <span className="text-xs text-muted">Default: 10 warm-up + 50 measured inferences</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="exp-name" className="block text-xs text-muted mb-1">
              Experiment name
            </label>
            <input
              id="exp-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Spark 40 COCO-SSD 320px WebGL"
              className="input-field"
            />
          </div>

          <div>
            <label htmlFor="exp-model" className="block text-xs text-muted mb-1">
              Model
            </label>
            <select
              id="exp-model"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="input-field"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.format})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="exp-backend" className="block text-xs text-muted mb-1">
              Execution backend
            </label>
            <select
              id="exp-backend"
              value={backend}
              onChange={(e) => setBackend(e.target.value as "auto" | "webgl" | "cpu" | "wasm")}
              className="input-field"
            >
              <option value="auto">Auto (WebGL with CPU fallback)</option>
              <option value="webgl">WebGL GPU</option>
              <option value="cpu">CPU / WASM baseline</option>
            </select>
          </div>

          <div>
            <label htmlFor="exp-res" className="block text-xs text-muted mb-1">
              Input resolution
            </label>
            <select
              id="exp-res"
              value={resolution}
              onChange={(e) => setResolution(Number(e.target.value))}
              className="input-field"
            >
              <option value={224}>224 × 224</option>
              <option value={320}>320 × 320 (recommended)</option>
              <option value={416}>416 × 416</option>
            </select>
          </div>

          <div>
            <label htmlFor="exp-warmup" className="block text-xs text-muted mb-1">
              Warm-up iterations
            </label>
            <input
              id="exp-warmup"
              type="number"
              min={0}
              max={50}
              value={warmup}
              onChange={(e) => setWarmup(Number(e.target.value))}
              className="input-field"
            />
          </div>

          <div>
            <label htmlFor="exp-iters" className="block text-xs text-muted mb-1">
              Measured iterations
            </label>
            <input
              id="exp-iters"
              type="number"
              min={5}
              max={500}
              value={iterations}
              onChange={(e) => setIterations(Number(e.target.value))}
              className="input-field"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="md:col-span-2">
            <label htmlFor="exp-desc" className="block text-xs text-muted mb-1">
              Notes / conditions (optional)
            </label>
            <input
              id="exp-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Room temp 26C, battery 80%, airplane mode"
              className="input-field"
            />
          </div>
          <label className="btn-secondary inline-flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{uploadedImageUrl ? "Change input image" : "Optional test image"}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) setUploadedImageUrl(URL.createObjectURL(file));
              }}
              className="hidden"
            />
          </label>
        </div>

        {uploadedImageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={imgRef} src={uploadedImageUrl} alt="Benchmark input" className="hidden" />
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {!running ? (
            <button type="submit" disabled={models.length === 0} className="btn-primary inline-flex items-center gap-2">
              <Play className="w-4 h-4" />
              Execute benchmark locally
            </button>
          ) : (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="btn-secondary border-err text-err inline-flex items-center gap-2"
            >
              <Square className="w-4 h-4" />
              Abort run
            </button>
          )}

          {progress && (
            <div className="text-xs font-mono text-accent">
              Phase: {progress.phase} ({progress.completed}/{progress.total})
              {progress.lastLatencyMs !== undefined ? ` · last: ${progress.lastLatencyMs} ms` : ""}
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="text-xs text-err flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </form>

      {/* Experiment History Table */}
      <section className="panel p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-base font-semibold">Recorded experiments ({filtered.length})</h2>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter experiments..."
              className="input-field pl-9"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-6 rounded-lg bg-bg border border-border text-center space-y-1">
            <FlaskConical className="w-6 h-6 text-subtle mx-auto" />
            <div className="text-sm font-medium">No matching experiments</div>
            <p className="text-xs text-muted">Run a benchmark above to record real on-device measurements.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted border-b border-border">
                <tr>
                  <th className="py-2 pr-3 font-medium">Name / Model</th>
                  <th className="py-2 pr-3 font-medium">Config</th>
                  <th className="py-2 pr-3 font-medium">Mean / Med</th>
                  <th className="py-2 pr-3 font-medium">P95</th>
                  <th className="py-2 pr-3 font-medium">FPS</th>
                  <th className="py-2 pr-3 font-medium">Heap / Load</th>
                  <th className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((exp) => (
                  <tr key={exp.localId}>
                    <td className="py-3 pr-3">
                      <div className="font-medium text-ink">{exp.name}</div>
                      <div className="text-xs text-subtle">
                        {exp.modelName} · {exp.syncStatus}
                      </div>
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs text-muted">
                      <div>{exp.executionBackend}</div>
                      <div>
                        {exp.inputResolution} · {exp.measuredIterations} runs
                      </div>
                    </td>
                    <td className="py-3 pr-3 font-mono">
                      <div>{exp.stats.meanMs} ms</div>
                      <div className="text-xs text-subtle">{exp.stats.medianMs} ms</div>
                    </td>
                    <td className="py-3 pr-3 font-mono">{exp.stats.p95Ms} ms</td>
                    <td className="py-3 pr-3 font-mono text-accent">{exp.stats.throughputFps}</td>
                    <td className="py-3 pr-3 font-mono text-xs text-muted">
                      <div>{formatBytes(exp.memoryUsageBytes)}</div>
                      <div>Load {exp.modelLoadTimeMs} ms</div>
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleExportJson(exp)}
                          title="Export JSON"
                          className="btn-secondary text-xs px-2 py-1 inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportCsv(exp)}
                          title="Export CSV"
                          className="btn-secondary text-xs px-2 py-1 inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> CSV
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteLocalExperiment(exp.localId);
                            await refresh();
                          }}
                          title="Delete local record"
                          className="btn-secondary text-xs px-2 py-1 text-err"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Labelled Accuracy Evaluation Workflow */}
      <section className="panel p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Labelled dataset accuracy evaluation</h2>
          <p className="text-xs text-muted mt-0.5">
            Accuracy, precision, recall, and F1 are computed strictly from real inference against user-supplied labelled test images.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="eval-exp" className="block text-xs text-muted mb-1">
              Attach to experiment
            </label>
            <select
              id="eval-exp"
              value={evalTargetId}
              onChange={(e) => setEvalTargetId(e.target.value)}
              className="input-field"
            >
              {experiments.length === 0 && <option value="">Run an experiment first</option>}
              {experiments.map((e) => (
                <option key={e.localId} value={e.localId}>
                  {e.name}
                </option>
              ))}
            </select>
          </div>

          <label className="btn-secondary inline-flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Add labelled test images ({labelledItems.length})</span>
            <input type="file" accept="image/*" multiple onChange={handleLabelledFiles} className="hidden" />
          </label>

          <button
            type="button"
            disabled={evaluating || labelledItems.length === 0 || !evalTargetId}
            onClick={runAccuracyEvaluation}
            className="btn-primary"
          >
            {evaluating ? "Evaluating..." : "Compute real accuracy"}
          </button>
        </div>

        {labelledItems.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {labelledItems.map((item) => (
              <div key={item.id} className="p-2 rounded bg-bg border border-border flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.url} alt={item.fileName} className="w-10 h-10 object-cover rounded" />
                <input
                  type="text"
                  value={item.groundTruth}
                  onChange={(e) =>
                    setLabelledItems((prev) =>
                      prev.map((x) => (x.id === item.id ? { ...x, groundTruth: e.target.value } : x))
                    )
                  }
                  className="input-field text-xs py-1"
                  aria-label={`Ground truth label for ${item.fileName}`}
                />
              </div>
            ))}
          </div>
        )}

        {evalResult && (
          <div className="p-4 rounded-lg bg-bg border border-border space-y-2 text-xs">
            <div className="font-semibold text-ink">
              Evaluated on {evalResult.datasetSize} labelled images
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
              <div>Accuracy: {(evalResult.accuracy * 100).toFixed(1)}%</div>
              <div>Macro Precision: {(evalResult.macroPrecision * 100).toFixed(1)}%</div>
              <div>Macro Recall: {(evalResult.macroRecall * 100).toFixed(1)}%</div>
              <div>Macro F1: {(evalResult.macroF1 * 100).toFixed(1)}%</div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
