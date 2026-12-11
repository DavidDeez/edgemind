import type { InferenceOutput, ModelSpec } from "../types";
import type { ModelAdapter, ModelLoadResult } from "./types";

type TfModule = typeof import("@tensorflow/tfjs");
type CocoModel = import("@tensorflow-models/coco-ssd").ObjectDetection;
type MobileNetModel = import("@tensorflow-models/mobilenet").MobileNet;

export class TfjsModelAdapter implements ModelAdapter {
  readonly model: ModelSpec;
  private tf: TfModule | null = null;
  private cocoModel: CocoModel | null = null;
  private mobileNetModel: MobileNetModel | null = null;
  private activeBackend = "unloaded";

  constructor(model: ModelSpec) {
    this.model = model;
  }

  async load(preferredBackend: "auto" | "webgl" | "cpu" | "wasm"): Promise<ModelLoadResult> {
    const start = performance.now();
    const tf = await import("@tensorflow/tfjs");
    this.tf = tf;

    let fallbackNotice: string | undefined;
    const requested = preferredBackend === "cpu" || preferredBackend === "wasm" ? "cpu" : "webgl";

    try {
      const ok = await tf.setBackend(requested);
      if (!ok) {
        throw new Error(`Backend ${requested} not available`);
      }
      await tf.ready();
      this.activeBackend = `tfjs-${tf.getBackend()}`;
    } catch {
      await tf.setBackend("cpu");
      await tf.ready();
      this.activeBackend = `tfjs-${tf.getBackend()}`;
      if (requested !== "cpu") {
        fallbackNotice = "WebGL acceleration unavailable on this device; fell back cleanly to CPU backend.";
      }
    }

    if (this.model.builtinId === "coco-ssd-lite" || this.model.builtinId === "coco-ssd-mobilenet-v2") {
      const cocoSsd = await import("@tensorflow-models/coco-ssd");
      const base = this.model.builtinId === "coco-ssd-lite" ? "lite_mobilenet_v2" : "mobilenet_v2";
      this.cocoModel = await cocoSsd.load({ base });
    } else if (this.model.builtinId === "mobilenet-v2-050" || this.model.builtinId === "mobilenet-v2-100") {
      const mobilenet = await import("@tensorflow-models/mobilenet");
      const alpha = this.model.builtinId === "mobilenet-v2-050" ? 0.5 : 1.0;
      this.mobileNetModel = await mobilenet.load({ version: 2, alpha });
    } else {
      throw new Error(`Unsupported TF.js built-in model identifier: ${this.model.builtinId}`);
    }

    const loadTimeMs = Number((performance.now() - start).toFixed(2));
    return {
      loadTimeMs,
      activeBackend: this.activeBackend,
      fallbackNotice,
    };
  }

  async infer(input: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement): Promise<InferenceOutput> {
    const t0 = performance.now();

    if (this.cocoModel) {
      const preds = await this.cocoModel.detect(input, 20, 0.35);
      const latencyMs = Number((performance.now() - t0).toFixed(3));
      return {
        task: "object_detection",
        latencyMs,
        backendUsed: this.activeBackend,
        detections: preds.map((p) => ({
          bbox: [p.bbox[0], p.bbox[1], p.bbox[2], p.bbox[3]],
          label: p.class,
          score: p.score,
        })),
      };
    }

    if (this.mobileNetModel) {
      const preds = await this.mobileNetModel.classify(input, 5);
      const latencyMs = Number((performance.now() - t0).toFixed(3));
      return {
        task: "image_classification",
        latencyMs,
        backendUsed: this.activeBackend,
        classifications: preds.map((p) => ({
          label: p.className,
          score: p.probability,
        })),
      };
    }

    throw new Error("TF.js model is not loaded.");
  }

  getActiveBackend(): string {
    return this.activeBackend;
  }

  async dispose(): Promise<void> {
    if (this.cocoModel && typeof this.cocoModel.dispose === "function") {
      this.cocoModel.dispose();
    }
    this.cocoModel = null;
    this.mobileNetModel = null;
    if (this.tf) {
      this.tf.disposeVariables();
    }
    this.activeBackend = "disposed";
  }
}
