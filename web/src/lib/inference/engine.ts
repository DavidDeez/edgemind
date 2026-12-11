import { computeLatencyStats } from "../stats";
import { getSettings, saveLocalExperiment } from "../storage";
import { collectDeviceCapabilities } from "../telemetry";
import type { LocalExperiment, ModelSpec } from "../types";
import { OnnxModelAdapter } from "./onnxAdapter";
import { TfjsModelAdapter } from "./tfjsAdapter";
import type { ModelAdapter, ModelLoadResult } from "./types";

export function createModelAdapter(model: ModelSpec, inputSize = 320): ModelAdapter {
  if (model.format === "onnx") {
    return new OnnxModelAdapter(model, inputSize);
  }
  if (model.format === "tfjs") {
    return new TfjsModelAdapter(model);
  }
  throw new Error(`Unsupported model format: ${model.format}`);
}

export function createOffscreenFrame(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null,
  width: number,
  height: number
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");

  if (source) {
    ctx.drawImage(source, 0, 0, width, height);
  } else {
    // Deterministic geometric test pattern for reproducible synthetic benchmarking when camera is off
    ctx.fillStyle = "#141820";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#2b4c7e";
    ctx.fillRect(width * 0.15, height * 0.2, width * 0.35, height * 0.45);
    ctx.fillStyle = "#8a5a44";
    ctx.beginPath();
    ctx.arc(width * 0.7, height * 0.55, Math.min(width, height) * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#d0d7e2";
    ctx.lineWidth = 2;
    ctx.strokeRect(width * 0.1, height * 0.1, width * 0.8, height * 0.8);
  }
  return canvas;
}

export interface BenchmarkRunOptions {
  experimentName: string;
  description: string;
  model: ModelSpec;
  preferredBackend: "auto" | "webgl" | "cpu" | "wasm";
  inputSize: number;
  inputSource: "camera" | "synthetic_image" | "uploaded_image";
  sourceElement: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null;
  warmupIterations: number;
  measuredIterations: number;
  onProgress?: (progress: {
    phase: "loading" | "warmup" | "measuring" | "saving";
    completed: number;
    total: number;
    lastLatencyMs?: number;
  }) => void;
  signal?: AbortSignal;
}

export async function runOnDeviceBenchmark(opts: BenchmarkRunOptions): Promise<{
  experiment: LocalExperiment;
  loadResult: ModelLoadResult;
}> {
  const startedAt = new Date().toISOString();
  const capsBefore = await collectDeviceCapabilities();
  const settings = await getSettings();

  opts.onProgress?.({ phase: "loading", completed: 0, total: 1 });
  const adapter = createModelAdapter(opts.model, opts.inputSize);
  const loadResult = await adapter.load(opts.preferredBackend);

  const frame = createOffscreenFrame(opts.sourceElement, opts.inputSize, opts.inputSize);

  try {
    // 1. Warm-up phase (strictly excluded from measured statistics)
    for (let i = 0; i < opts.warmupIterations; i++) {
      if (opts.signal?.aborted) throw new Error("Benchmark aborted by user.");
      await adapter.infer(frame);
      opts.onProgress?.({ phase: "warmup", completed: i + 1, total: opts.warmupIterations });
      await new Promise((r) => setTimeout(r, 0));
    }

    // 2. Measured phase
    const latencies: number[] = [];
    for (let i = 0; i < opts.measuredIterations; i++) {
      if (opts.signal?.aborted) throw new Error("Benchmark aborted by user.");
      const out = await adapter.infer(frame);
      latencies.push(out.latencyMs);
      opts.onProgress?.({
        phase: "measuring",
        completed: i + 1,
        total: opts.measuredIterations,
        lastLatencyMs: out.latencyMs,
      });
      await new Promise((r) => setTimeout(r, 0));
    }

    opts.onProgress?.({ phase: "saving", completed: 1, total: 1 });
    const capsAfter = await collectDeviceCapabilities();
    const stats = computeLatencyStats(latencies);
    const completedAt = new Date().toISOString();

    const localId = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const deviceName =
      settings.deviceCustomName.trim() ||
      (capsAfter.deviceModelGuess !== "Desktop / Laptop Browser"
        ? capsAfter.deviceModelGuess
        : `Browser (${capsAfter.osLabel})`);

    const experiment: LocalExperiment = {
      localId,
      name: opts.experimentName.trim() || `${opts.model.name} @ ${opts.inputSize}x${opts.inputSize}`,
      description: opts.description,
      modelId: opts.model.id,
      modelName: opts.model.name,
      modelFormat: opts.model.format,
      modelQuantization: opts.model.quantization,
      modelChecksum: opts.model.checksum,
      deviceName,
      deviceModel: capsAfter.deviceModelGuess,
      executionBackend: loadResult.activeBackend,
      inputResolution: `${opts.inputSize}x${opts.inputSize}`,
      inputSource: opts.inputSource,
      warmupIterations: opts.warmupIterations,
      measuredIterations: opts.measuredIterations,
      modelLoadTimeMs: loadResult.loadTimeMs,
      stats,
      rawLatenciesMs: latencies,
      memoryUsageBytes: capsAfter.jsHeapUsedBytes,
      batteryStartPct: capsBefore.batteryLevelPct,
      batteryEndPct: capsAfter.batteryLevelPct,
      thermalStatus: capsAfter.thermalStatus,
      reproducibility: {
        userAgent: capsAfter.userAgent,
        hardwareConcurrency: capsAfter.hardwareConcurrency,
        deviceMemoryGB: capsAfter.deviceMemoryGB,
        webglRenderer: capsAfter.webglRenderer,
        modelChecksum: opts.model.checksum,
        modelVersion: opts.model.version,
        quantization: opts.model.quantization,
        inputResolution: `${opts.inputSize}x${opts.inputSize}`,
        executionBackend: loadResult.activeBackend,
        fallbackNotice: loadResult.fallbackNotice || null,
        warmupIterations: opts.warmupIterations,
        measuredIterations: opts.measuredIterations,
        timestamp: completedAt,
      },
      status: "completed",
      syncStatus: "pending",
      startedAt,
      completedAt,
    };

    await saveLocalExperiment(experiment);
    return { experiment, loadResult };
  } finally {
    await adapter.dispose();
  }
}
