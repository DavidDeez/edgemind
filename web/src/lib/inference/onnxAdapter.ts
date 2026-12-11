import { getModelBinary } from "../storage";
import type { InferenceOutput, ModelSpec } from "../types";
import type { ModelAdapter, ModelLoadResult } from "./types";

type OrtModule = typeof import("onnxruntime-web");
type OrtSession = import("onnxruntime-web").InferenceSession;

export class OnnxModelAdapter implements ModelAdapter {
  readonly model: ModelSpec;
  private ort: OrtModule | null = null;
  private session: OrtSession | null = null;
  private activeBackend = "unloaded";
  private inputWidth = 224;
  private inputHeight = 224;

  constructor(model: ModelSpec, inputSize = 224) {
    this.model = model;
    this.inputWidth = inputSize;
    this.inputHeight = inputSize;
  }

  async load(preferredBackend: "auto" | "webgl" | "cpu" | "wasm"): Promise<ModelLoadResult> {
    const start = performance.now();
    const binary = await getModelBinary(this.model.id);
    if (!binary) {
      throw new Error("ONNX model binary not found in local IndexedDB storage.");
    }

    const ort = await import("onnxruntime-web");
    this.ort = ort;
    // Serve WASM runtime cleanly with single-thread safe default for browsers without COOP/COEP headers
    ort.env.wasm.numThreads = 1;

    let fallbackNotice: string | undefined;
    const providers: string[] =
      preferredBackend === "cpu" || preferredBackend === "wasm"
        ? ["wasm"]
        : ["webgl", "wasm"];

    try {
      this.session = await ort.InferenceSession.create(new Uint8Array(binary), {
        executionProviders: providers,
      });
      this.activeBackend = providers[0] === "webgl" ? "onnx-webgl" : "onnx-wasm";
    } catch {
      this.session = await ort.InferenceSession.create(new Uint8Array(binary), {
        executionProviders: ["wasm"],
      });
      this.activeBackend = "onnx-wasm";
      if (providers[0] !== "wasm") {
        fallbackNotice = "ONNX WebGL provider failed for this model; fell back cleanly to WASM CPU.";
      }
    }

    const loadTimeMs = Number((performance.now() - start).toFixed(2));
    return {
      loadTimeMs,
      activeBackend: this.activeBackend,
      inputNames: [...this.session.inputNames],
      outputNames: [...this.session.outputNames],
      fallbackNotice,
    };
  }

  private canvasToNchwFloat32(
    input: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement,
    width: number,
    height: number
  ): Float32Array {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Unable to acquire 2D canvas context for ONNX preprocessing.");
    ctx.drawImage(input, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    const area = width * height;
    const floatData = new Float32Array(3 * area);
    for (let i = 0; i < area; i++) {
      floatData[i] = data[i * 4] / 255.0;
      floatData[area + i] = data[i * 4 + 1] / 255.0;
      floatData[2 * area + i] = data[i * 4 + 2] / 255.0;
    }
    return floatData;
  }

  async infer(input: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement): Promise<InferenceOutput> {
    if (!this.session || !this.ort) {
      throw new Error("ONNX session is not loaded.");
    }

    const inputName = this.session.inputNames[0];
    const tensorData = this.canvasToNchwFloat32(input, this.inputWidth, this.inputHeight);
    const inputTensor = new this.ort.Tensor("float32", tensorData, [
      1,
      3,
      this.inputHeight,
      this.inputWidth,
    ]);

    const t0 = performance.now();
    const results = await this.session.run({ [inputName]: inputTensor });
    const latencyMs = Number((performance.now() - t0).toFixed(3));

    const tensorSummary = Object.entries(results).map(([outputName, tensor]) => {
      const raw = Array.from(tensor.data as ArrayLike<number>).slice(0, 8);
      return {
        outputName,
        dims: [...tensor.dims],
        sampleValues: raw.map((v) => Number(Number(v).toFixed(4))),
      };
    });

    return {
      task: this.model.task,
      latencyMs,
      backendUsed: this.activeBackend,
      tensorSummary,
    };
  }

  getActiveBackend(): string {
    return this.activeBackend;
  }

  async dispose(): Promise<void> {
    if (this.session) {
      await this.session.release();
    }
    this.session = null;
    this.activeBackend = "disposed";
  }
}
