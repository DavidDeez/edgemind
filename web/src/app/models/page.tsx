"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Trash2, Upload } from "lucide-react";
import { computeSha256Hex, formatBytes } from "@/lib/stats";
import { deleteLocalModel, listLocalModels, saveLocalModel } from "@/lib/storage";
import type { ModelSpec, ModelTask } from "@/lib/types";

const MAX_ONNX_BYTES = 150 * 1024 * 1024; // 150 MB mobile-safe cap

export default function ModelsPage() {
  const [models, setModels] = useState<ModelSpec[]>([]);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [customTask, setCustomTask] = useState<ModelTask>("image_classification");
  const [customQuant, setCustomQuant] = useState<string>("int8 / fp32");

  const refresh = async () => {
    setModels(await listLocalModels());
  };

  useEffect(() => {
    refresh();
  }, []);

  const toggleInstall = async (model: ModelSpec) => {
    await saveLocalModel({ ...model, installed: !model.installed });
    await refresh();
  };

  const removeCustomModel = async (model: ModelSpec) => {
    if (model.builtinId) return;
    await deleteLocalModel(model.id);
    await refresh();
  };

  const handleOnnxImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImporting(true);
    setImportError(null);
    setImportStatus("Validating file size and extension...");

    try {
      if (!file.name.toLowerCase().endsWith(".onnx")) {
        throw new Error("Only verified .onnx model files can be imported into the ONNX Runtime Web engine.");
      }
      if (file.size === 0 || file.size > MAX_ONNX_BYTES) {
        throw new Error(
          `File size (${formatBytes(file.size)}) exceeds the 150 MB safety limit for mobile browser execution.`
        );
      }

      const buffer = await file.arrayBuffer();
      setImportStatus("Computing SHA-256 checksum...");
      const checksum = await computeSha256Hex(buffer);

      setImportStatus("Verifying model graph with ONNX Runtime Web (WASM)...");
      const ort = await import("onnxruntime-web");
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(new Uint8Array(buffer), {
        executionProviders: ["wasm"],
      });
      const inputNames = [...session.inputNames];
      const outputNames = [...session.outputNames];
      await session.release();

      const spec: ModelSpec = {
        id: `onnx-${Date.now()}`,
        name: file.name.replace(/\.onnx$/i, ""),
        description: `Locally imported ONNX model. Verified inputs: [${inputNames.join(", ")}], outputs: [${outputNames.join(", ")}].`,
        format: "onnx",
        task: customTask,
        sizeBytes: file.size,
        checksum,
        version: "local-import",
        license: "User-supplied",
        sourceUrl: "local://indexeddb",
        quantization: customQuant,
        runtime: "ONNX Runtime Web (WASM / WebGL)",
        inputShape: `Inputs: ${inputNames.join(", ")}`,
        outputSpec: `Outputs: ${outputNames.join(", ")}`,
        installed: true,
        fileName: file.name,
        createdAt: new Date().toISOString(),
      };

      await saveLocalModel(spec, buffer);
      await refresh();
      setImportStatus(`Imported and verified "${spec.name}" (SHA-256: ${checksum.slice(0, 12)}...).`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Failed to validate ONNX model.");
      setImportStatus(null);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Model Hub</h1>
        <p className="text-sm text-muted mt-1">
          Curated open-source TensorFlow.js models and verified local .onnx model imports stored in IndexedDB.
        </p>
      </div>

      {/* Local ONNX Import */}
      <section className="panel p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Import local ONNX model (.onnx)</h2>
            <p className="text-xs text-muted mt-0.5">
              Every uploaded file is validated with SHA-256 and loaded in ONNX Runtime Web before registration.
            </p>
          </div>
          <span className="text-xs font-mono text-subtle">Max 150 MB · Stored offline</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="onnx-task" className="block text-xs text-muted mb-1">
              Declared task
            </label>
            <select
              id="onnx-task"
              value={customTask}
              onChange={(e) => setCustomTask(e.target.value as ModelTask)}
              className="input-field"
            >
              <option value="image_classification">Image classification</option>
              <option value="object_detection">Object detection</option>
              <option value="custom_tensor">Custom tensor model</option>
            </select>
          </div>
          <div>
            <label htmlFor="onnx-quant" className="block text-xs text-muted mb-1">
              Quantization metadata
            </label>
            <input
              id="onnx-quant"
              type="text"
              value={customQuant}
              onChange={(e) => setCustomQuant(e.target.value)}
              className="input-field"
              placeholder="e.g. int8, fp16, fp32"
            />
          </div>
          <label className="btn-primary inline-flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{importing ? "Validating..." : "Select .onnx file"}</span>
            <input
              type="file"
              accept=".onnx"
              disabled={importing}
              onChange={handleOnnxImport}
              className="hidden"
            />
          </label>
        </div>

        {importStatus && (
          <div className="text-xs text-ok flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{importStatus}</span>
          </div>
        )}
        {importError && (
          <div className="text-xs text-err flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </div>
        )}
      </section>

      {/* Model Catalog */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {models.map((m) => (
          <div key={m.id} className="panel p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-ink">{m.name}</h3>
                  <p className="text-xs text-muted mt-0.5">
                    {m.task.replace("_", " ")} · {m.format.toUpperCase()} · v{m.version}
                  </p>
                </div>
                <span
                  className={`text-xs px-2 py-0.5 rounded border ${
                    m.installed
                      ? "border-ok/40 text-ok bg-ok/10"
                      : "border-border text-muted bg-bg"
                  }`}
                >
                  {m.installed ? "Installed" : "Available"}
                </span>
              </div>

              <p className="text-xs text-muted leading-relaxed">{m.description}</p>

              <dl className="grid grid-cols-2 gap-2 pt-2 text-xs">
                <div className="p-2 rounded bg-bg border border-border">
                  <dt className="text-subtle">Size</dt>
                  <dd className="font-mono text-ink mt-0.5">{formatBytes(m.sizeBytes)}</dd>
                </div>
                <div className="p-2 rounded bg-bg border border-border">
                  <dt className="text-subtle">Quantization</dt>
                  <dd className="font-mono text-ink mt-0.5 truncate">{m.quantization}</dd>
                </div>
                <div className="p-2 rounded bg-bg border border-border">
                  <dt className="text-subtle">Runtime</dt>
                  <dd className="text-ink mt-0.5 truncate">{m.runtime}</dd>
                </div>
                <div className="p-2 rounded bg-bg border border-border">
                  <dt className="text-subtle">License</dt>
                  <dd className="text-ink mt-0.5 truncate">{m.license}</dd>
                </div>
              </dl>

              <div className="text-[11px] font-mono text-subtle truncate" title={m.checksum}>
                Checksum: {m.checksum}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => toggleInstall(m)}
                className={m.installed ? "btn-secondary text-xs" : "btn-primary text-xs inline-flex items-center gap-1.5"}
              >
                {!m.installed && <Download className="w-3.5 h-3.5" />}
                {m.installed ? "Uninstall" : "Install locally"}
              </button>
              {!m.builtinId && (
                <button
                  type="button"
                  onClick={() => removeCustomModel(m)}
                  className="btn-secondary text-xs text-err inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
