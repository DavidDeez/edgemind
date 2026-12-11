export type MeasurementSource =
  | "directly_measured"
  | "system_reported"
  | "derived_estimate"
  | "unavailable";

export type PerformanceProfileId = "battery_saver" | "balanced" | "performance";

export interface PerformanceProfile {
  id: PerformanceProfileId;
  label: string;
  description: string;
  targetFps: number;
  inputSize: number;
  telemetryIntervalMs: number;
  maxConcurrentFrames: number;
}

export const PERFORMANCE_PROFILES: Record<PerformanceProfileId, PerformanceProfile> = {
  battery_saver: {
    id: "battery_saver",
    label: "Battery Saver",
    description: "Lower inference rate (4 FPS) and 224x224 input to minimize heat and battery drain.",
    targetFps: 4,
    inputSize: 224,
    telemetryIntervalMs: 3000,
    maxConcurrentFrames: 1,
  },
  balanced: {
    id: "balanced",
    label: "Balanced",
    description: "Moderate inference rate (10 FPS) at 320x320 input — recommended for Tecno Spark 40.",
    targetFps: 10,
    inputSize: 320,
    telemetryIntervalMs: 1500,
    maxConcurrentFrames: 1,
  },
  performance: {
    id: "performance",
    label: "Performance",
    description: "Maximum camera throughput (20 FPS) at 416x416 input with frequent telemetry.",
    targetFps: 20,
    inputSize: 416,
    telemetryIntervalMs: 750,
    maxConcurrentFrames: 1,
  },
};

export interface DeviceCapabilities {
  userAgent: string;
  platform: string;
  osLabel: string;
  deviceModelGuess: string;
  architecture: string;
  hardwareConcurrency: number | null;
  deviceMemoryGB: number | null;
  storageQuotaBytes: number | null;
  storageUsageBytes: number | null;
  storageAvailableBytes: number | null;
  batteryLevelPct: number | null;
  batteryCharging: boolean | null;
  batteryTemperatureC: number | null;
  thermalStatus: string;
  jsHeapUsedBytes: number | null;
  jsHeapLimitBytes: number | null;
  webglSupported: boolean;
  webglRenderer: string;
  webgpuSupported: boolean;
  wasmSupported: boolean;
  cameraApiSupported: boolean;
  sensorsSupported: boolean;
  online: boolean;
  capturedAt: string;
}

export type ModelFormat = "tfjs" | "onnx";
export type ModelTask = "object_detection" | "image_classification" | "custom_tensor";
export type RuntimeBackend = "tfjs-webgl" | "tfjs-cpu" | "onnx-wasm" | "onnx-webgl" | "onnx-webgpu";

export interface ModelSpec {
  id: string;
  backendId?: string;
  name: string;
  description: string;
  format: ModelFormat;
  task: ModelTask;
  sizeBytes: number;
  checksum: string;
  version: string;
  license: string;
  sourceUrl: string;
  quantization: string;
  runtime: string;
  inputShape: string;
  outputSpec: string;
  installed: boolean;
  builtinId?: "coco-ssd-lite" | "coco-ssd-mobilenet-v2" | "mobilenet-v2-050" | "mobilenet-v2-100";
  fileName?: string;
  createdAt: string;
}

export interface DetectionBox {
  bbox: [number, number, number, number]; // [x, y, width, height] in source pixels
  label: string;
  score: number;
}

export interface ClassificationResult {
  label: string;
  score: number;
}

export interface InferenceOutput {
  task: ModelTask;
  latencyMs: number;
  backendUsed: string;
  detections?: DetectionBox[];
  classifications?: ClassificationResult[];
  tensorSummary?: {
    outputName: string;
    dims: number[];
    sampleValues: number[];
  }[];
}

export interface LatencyStats {
  meanMs: number;
  medianMs: number;
  p90Ms: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
  stdDevMs: number;
  throughputFps: number;
  count: number;
}

export interface AccuracyMetrics {
  datasetSize: number;
  accuracy: number;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  labels: string[];
  confusionMatrix: number[][];
  evaluatedAt: string;
}

export interface LocalExperiment {
  localId: string;
  backendId?: string;
  backendBenchmarkId?: string;
  name: string;
  description: string;
  modelId: string;
  modelName: string;
  modelFormat: ModelFormat;
  modelQuantization: string;
  modelChecksum: string;
  deviceName: string;
  deviceModel: string;
  executionBackend: string;
  inputResolution: string;
  inputSource: "camera" | "synthetic_image" | "uploaded_image";
  warmupIterations: number;
  measuredIterations: number;
  modelLoadTimeMs: number;
  stats: LatencyStats;
  rawLatenciesMs: number[];
  memoryUsageBytes: number | null;
  batteryStartPct: number | null;
  batteryEndPct: number | null;
  thermalStatus: string;
  accuracyMetrics?: AccuracyMetrics | null;
  reproducibility: Record<string, unknown>;
  status: "completed" | "aborted_thermal" | "failed";
  syncStatus: "pending" | "synced" | "failed";
  syncError?: string;
  startedAt: string;
  completedAt: string;
}

export interface SensorSample {
  timestamp: number;
  ax: number | null;
  ay: number | null;
  az: number | null;
  gx: number | null;
  gy: number | null;
  gz: number | null;
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
}
