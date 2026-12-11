import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { LocalExperiment, ModelSpec, PerformanceProfileId, SensorSample } from "./types";

interface StoredModelBinary {
  modelId: string;
  buffer: ArrayBuffer;
  fileName: string;
  savedAt: string;
}

export interface StoredSensorSession {
  id: string;
  name: string;
  startedAt: string;
  sampleCount: number;
  samples: SensorSample[];
}

export interface EdgeMindSettings {
  apiBaseUrl: string;
  performanceProfile: PerformanceProfileId;
  deviceCustomName: string;
  backendDeviceId?: string;
  accessToken?: string;
  refreshToken?: string;
  userEmail?: string;
  allowSensorRecording: boolean;
  autoSyncOnReconnect: boolean;
}

interface EdgeMindDB extends DBSchema {
  models: { key: string; value: ModelSpec };
  modelBinaries: { key: string; value: StoredModelBinary };
  experiments: { key: string; value: LocalExperiment };
  sensorSessions: { key: string; value: StoredSensorSession };
  kv: { key: string; value: unknown };
}

const DB_NAME = "edgemind-offline-db";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<EdgeMindDB>> | null = null;

function getDb(): Promise<IDBPDatabase<EdgeMindDB>> {
  if (!dbPromise) {
    dbPromise = openDB<EdgeMindDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("models")) {
          db.createObjectStore("models", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("modelBinaries")) {
          db.createObjectStore("modelBinaries", { keyPath: "modelId" });
        }
        if (!db.objectStoreNames.contains("experiments")) {
          db.createObjectStore("experiments", { keyPath: "localId" });
        }
        if (!db.objectStoreNames.contains("sensorSessions")) {
          db.createObjectStore("sensorSessions", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("kv")) {
          db.createObjectStore("kv");
        }
      },
    });
  }
  return dbPromise;
}

export const CURATED_MODELS: ModelSpec[] = [
  {
    id: "curated-coco-ssd-lite",
    name: "COCO-SSD Lite MobileNetV2",
    description:
      "Lightweight single-shot object detector (80 COCO classes). Optimized for mobile browsers and resource-constrained Android devices like Tecno Spark 40.",
    format: "tfjs",
    task: "object_detection",
    sizeBytes: 5_400_000,
    checksum: "tfjs-hub:coco-ssd:lite_mobilenet_v2:2.2.3",
    version: "2.2.3",
    license: "Apache-2.0",
    sourceUrl: "https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd",
    quantization: "uint8 weights",
    runtime: "TensorFlow.js (WebGL / CPU fallback)",
    inputShape: "Dynamic RGB (recommended 320x320)",
    outputSpec: "Bounding boxes [x,y,w,h], class label, confidence score",
    installed: true,
    builtinId: "coco-ssd-lite",
    createdAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "curated-coco-ssd-mobilenet-v2",
    name: "COCO-SSD MobileNetV2 (Full)",
    description:
      "Higher-accuracy COCO object detector using full MobileNetV2 backbone. Useful for accuracy vs. latency comparison against Lite MobileNetV2.",
    format: "tfjs",
    task: "object_detection",
    sizeBytes: 18_800_000,
    checksum: "tfjs-hub:coco-ssd:mobilenet_v2:2.2.3",
    version: "2.2.3",
    license: "Apache-2.0",
    sourceUrl: "https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd",
    quantization: "uint8 weights",
    runtime: "TensorFlow.js (WebGL / CPU fallback)",
    inputShape: "Dynamic RGB (recommended 320x320)",
    outputSpec: "Bounding boxes [x,y,w,h], class label, confidence score",
    installed: false,
    builtinId: "coco-ssd-mobilenet-v2",
    createdAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "curated-mobilenet-v2-050",
    name: "MobileNetV2 (alpha 0.50)",
    description:
      "Compact 1000-class ImageNet classifier with 0.50 width multiplier for low-latency CPU and mobile edge benchmarking.",
    format: "tfjs",
    task: "image_classification",
    sizeBytes: 3_100_000,
    checksum: "tfjs-hub:mobilenet:v2_0.50_224:2.1.1",
    version: "2.1.1",
    license: "Apache-2.0",
    sourceUrl: "https://github.com/tensorflow/tfjs-models/tree/master/mobilenet",
    quantization: "float16 / uint8 sharded",
    runtime: "TensorFlow.js (WebGL / CPU fallback)",
    inputShape: "224x224x3 RGB",
    outputSpec: "Top-K ImageNet class probabilities",
    installed: true,
    builtinId: "mobilenet-v2-050",
    createdAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "curated-mobilenet-v2-100",
    name: "MobileNetV2 (alpha 1.00)",
    description:
      "Standard 1000-class ImageNet classifier (width multiplier 1.0) for direct latency & memory comparison against alpha 0.50.",
    format: "tfjs",
    task: "image_classification",
    sizeBytes: 14_000_000,
    checksum: "tfjs-hub:mobilenet:v2_1.00_224:2.1.1",
    version: "2.1.1",
    license: "Apache-2.0",
    sourceUrl: "https://github.com/tensorflow/tfjs-models/tree/master/mobilenet",
    quantization: "float32 sharded",
    runtime: "TensorFlow.js (WebGL / CPU fallback)",
    inputShape: "224x224x3 RGB",
    outputSpec: "Top-K ImageNet class probabilities",
    installed: false,
    builtinId: "mobilenet-v2-100",
    createdAt: "2026-01-01T00:00:00Z",
  },
];

export const DEFAULT_SETTINGS: EdgeMindSettings = {
  apiBaseUrl:
    (typeof process !== "undefined" && process.env.NEXT_PUBLIC_API_BASE_URL) ||
    "http://localhost:8000/api/v1",
  performanceProfile: "balanced",
  deviceCustomName: "",
  allowSensorRecording: false,
  autoSyncOnReconnect: true,
};

export async function getSettings(): Promise<EdgeMindSettings> {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  const db = await getDb();
  const saved = (await db.get("kv", "settings")) as Partial<EdgeMindSettings> | undefined;
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

export async function saveSettings(patch: Partial<EdgeMindSettings>): Promise<EdgeMindSettings> {
  const db = await getDb();
  const current = await getSettings();
  const next = { ...current, ...patch };
  await db.put("kv", next, "settings");
  return next;
}

export async function listLocalModels(): Promise<ModelSpec[]> {
  if (typeof window === "undefined") return CURATED_MODELS;
  const db = await getDb();
  const existing = await db.getAll("models");
  if (existing.length === 0) {
    const tx = db.transaction("models", "readwrite");
    for (const m of CURATED_MODELS) {
      await tx.store.put(m);
    }
    await tx.done;
    return CURATED_MODELS;
  }
  return existing.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveLocalModel(model: ModelSpec, binary?: ArrayBuffer): Promise<void> {
  const db = await getDb();
  await db.put("models", model);
  if (binary) {
    await db.put("modelBinaries", {
      modelId: model.id,
      buffer: binary,
      fileName: model.fileName || `${model.name}.onnx`,
      savedAt: new Date().toISOString(),
    });
  }
}

export async function getModelBinary(modelId: string): Promise<ArrayBuffer | null> {
  const db = await getDb();
  const rec = await db.get("modelBinaries", modelId);
  return rec ? rec.buffer : null;
}

export async function deleteLocalModel(modelId: string): Promise<void> {
  const db = await getDb();
  await db.delete("models", modelId);
  await db.delete("modelBinaries", modelId);
}

export async function listLocalExperiments(): Promise<LocalExperiment[]> {
  if (typeof window === "undefined") return [];
  const db = await getDb();
  const all = await db.getAll("experiments");
  return all.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function saveLocalExperiment(exp: LocalExperiment): Promise<void> {
  const db = await getDb();
  await db.put("experiments", exp);
}

export async function deleteLocalExperiment(localId: string): Promise<void> {
  const db = await getDb();
  await db.delete("experiments", localId);
}

export async function listSensorSessions(): Promise<StoredSensorSession[]> {
  if (typeof window === "undefined") return [];
  const db = await getDb();
  const all = await db.getAll("sensorSessions");
  return all.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function saveSensorSession(session: StoredSensorSession): Promise<void> {
  const db = await getDb();
  await db.put("sensorSessions", session);
}

export async function deleteSensorSession(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("sensorSessions", id);
}
