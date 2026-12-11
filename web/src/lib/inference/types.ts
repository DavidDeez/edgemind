import type { InferenceOutput, ModelSpec } from "../types";

export interface ModelLoadResult {
  loadTimeMs: number;
  activeBackend: string;
  inputNames?: string[];
  outputNames?: string[];
  fallbackNotice?: string;
}

export interface ModelAdapter {
  readonly model: ModelSpec;
  load(preferredBackend: "auto" | "webgl" | "cpu" | "wasm"): Promise<ModelLoadResult>;
  infer(input: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement): Promise<InferenceOutput>;
  getActiveBackend(): string;
  dispose(): Promise<void>;
}
