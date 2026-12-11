"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, CameraOff, Play, Square, SwitchCamera, Upload } from "lucide-react";
import { MetricTile } from "@/components/MetricTile";
import { createModelAdapter, createOffscreenFrame } from "@/lib/inference/engine";
import type { ModelAdapter } from "@/lib/inference/types";
import { getSettings, listLocalModels, saveSettings } from "@/lib/storage";
import {
  PERFORMANCE_PROFILES,
  type InferenceOutput,
  type ModelSpec,
  type PerformanceProfileId,
} from "@/lib/types";

interface HistoryEntry {
  timestamp: string;
  latencyMs: number;
  summary: string;
}

export default function StudioPage() {
  const [models, setModels] = useState<ModelSpec[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>("");
  const [preferredBackend, setPreferredBackend] = useState<"auto" | "webgl" | "cpu" | "wasm">("auto");
  const [profileId, setProfileId] = useState<PerformanceProfileId>("balanced");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");

  const [cameraActive, setCameraActive] = useState(false);
  const [running, setRunning] = useState(false);
  const [loadingModel, setLoadingModel] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("Select a model and start camera or upload an image.");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [thermalWarning, setThermalWarning] = useState<string | null>(null);

  const [activeBackend, setActiveBackend] = useState<string>("Not loaded");
  const [loadTimeMs, setLoadTimeMs] = useState<number | null>(null);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [liveFps, setLiveFps] = useState<number | null>(null);
  const [lastOutput, setLastOutput] = useState<InferenceOutput | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const adapterRef = useRef<ModelAdapter | null>(null);
  const runningRef = useRef(false);
  const baselineLatencyRef = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      const [m, settings] = await Promise.all([listLocalModels(), getSettings()]);
      const installed = m.filter((x) => x.installed);
      setModels(installed);
      if (installed.length > 0) setSelectedModelId(installed[0].id);
      setProfileId(settings.performanceProfile);
    })();

    return () => {
      runningRef.current = false;
      stopCamera();
      adapterRef.current?.dispose().catch(() => {});
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const startCamera = async (mode: "environment" | "user" = facingMode) => {
    setErrorMsg(null);
    stopCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera API unavailable. Note: mobile browsers require HTTPS or localhost to access the camera; you can also upload a local image below."
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setUploadedPreviewUrl(null);
      setCameraActive(true);
      setStatusMsg("Camera active. Ready for local on-device inference.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start camera");
    }
  };

  const ensureModelLoaded = async (): Promise<ModelAdapter> => {
    const model = models.find((m) => m.id === selectedModelId);
    if (!model) throw new Error("No model selected.");

    const profile = PERFORMANCE_PROFILES[profileId];
    if (adapterRef.current && adapterRef.current.model.id === model.id) {
      return adapterRef.current;
    }

    setLoadingModel(true);
    setFallbackNotice(null);
    setStatusMsg(`Loading ${model.name} locally on device...`);
    try {
      if (adapterRef.current) {
        await adapterRef.current.dispose();
        adapterRef.current = null;
      }
      const adapter = createModelAdapter(model, profile.inputSize);
      const res = await adapter.load(preferredBackend);
      adapterRef.current = adapter;
      setActiveBackend(res.activeBackend);
      setLoadTimeMs(res.loadTimeMs);
      if (res.fallbackNotice) setFallbackNotice(res.fallbackNotice);
      setStatusMsg(`Loaded ${model.name} on ${res.activeBackend} in ${res.loadTimeMs} ms.`);
      return adapter;
    } finally {
      setLoadingModel(false);
    }
  };

  const drawDetections = (output: InferenceOutput, srcW: number, srcH: number) => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    canvas.width = srcW;
    canvas.height = srcH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, srcW, srcH);

    if (!output.detections) return;
    ctx.lineWidth = 2;
    ctx.font = "13px JetBrains Mono, monospace";
    for (const det of output.detections) {
      const [x, y, w, h] = det.bbox;
      ctx.strokeStyle = "#38bdf8";
      ctx.strokeRect(x, y, w, h);
      const label = `${det.label} ${(det.score * 100).toFixed(0)}%`;
      const tw = ctx.measureText(label).width + 10;
      const ly = Math.max(20, y);
      ctx.fillStyle = "rgba(11, 13, 16, 0.85)";
      ctx.fillRect(x, ly - 20, tw, 20);
      ctx.fillStyle = "#eef2f6";
      ctx.fillText(label, x + 5, ly - 6);
    }
  };

  const recordOutput = (output: InferenceOutput) => {
    setLastOutput(output);
    setLastLatencyMs(output.latencyMs);
    setLiveFps(output.latencyMs > 0 ? Number((1000 / output.latencyMs).toFixed(1)) : 0);

    // Thermal drift heuristic: warn if sustained latency exceeds 2x initial baseline
    if (baselineLatencyRef.current === null) {
      baselineLatencyRef.current = output.latencyMs;
    } else if (output.latencyMs > baselineLatencyRef.current * 2.2 && output.latencyMs > 180) {
      setThermalWarning(
        `Latency drifted from ${baselineLatencyRef.current.toFixed(0)} ms to ${output.latencyMs.toFixed(0)} ms — possible thermal throttling. Consider switching to Battery Saver profile.`
      );
    }

    let summary = "Tensor output";
    if (output.detections) {
      summary =
        output.detections.length > 0
          ? output.detections.map((d) => `${d.label} (${(d.score * 100).toFixed(0)}%)`).join(", ")
          : "No objects above 35% confidence";
    } else if (output.classifications && output.classifications.length > 0) {
      summary = `${output.classifications[0].label} (${(output.classifications[0].score * 100).toFixed(1)}%)`;
    }

    setHistory((prev) => [
      { timestamp: new Date().toLocaleTimeString(), latencyMs: output.latencyMs, summary },
      ...prev.slice(0, 19),
    ]);
  };

  const startLiveLoop = async () => {
    setErrorMsg(null);
    setThermalWarning(null);
    baselineLatencyRef.current = null;

    try {
      const adapter = await ensureModelLoaded();
      if (!cameraActive && !uploadedPreviewUrl) {
        await startCamera();
      }

      if (uploadedPreviewUrl && imgRef.current) {
        const profile = PERFORMANCE_PROFILES[profileId];
        const frame = createOffscreenFrame(imgRef.current, profile.inputSize, profile.inputSize);
        const output = await adapter.infer(frame);
        // Scale bounding boxes from resized frame back to displayed image dimensions
        if (output.detections && imgRef.current.naturalWidth > 0) {
          const sx = imgRef.current.naturalWidth / profile.inputSize;
          const sy = imgRef.current.naturalHeight / profile.inputSize;
          output.detections = output.detections.map((d) => ({
            ...d,
            bbox: [d.bbox[0] * sx, d.bbox[1] * sy, d.bbox[2] * sx, d.bbox[3] * sy],
          }));
          drawDetections(output, imgRef.current.naturalWidth, imgRef.current.naturalHeight);
        }
        recordOutput(output);
        return;
      }

      runningRef.current = true;
      setRunning(true);

      const loop = async () => {
        if (!runningRef.current || !videoRef.current || !adapterRef.current) return;
        const video = videoRef.current;
        if (video.readyState >= 2 && video.videoWidth > 0) {
          const profile = PERFORMANCE_PROFILES[profileId];
          const frame = createOffscreenFrame(video, profile.inputSize, profile.inputSize);
          try {
            const output = await adapterRef.current.infer(frame);
            if (output.detections) {
              const sx = video.videoWidth / profile.inputSize;
              const sy = video.videoHeight / profile.inputSize;
              output.detections = output.detections.map((d) => ({
                ...d,
                bbox: [d.bbox[0] * sx, d.bbox[1] * sy, d.bbox[2] * sx, d.bbox[3] * sy],
              }));
            }
            drawDetections(output, video.videoWidth, video.videoHeight);
            recordOutput(output);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Inference error");
            runningRef.current = false;
            setRunning(false);
            return;
          }
        }

        if (runningRef.current) {
          const profile = PERFORMANCE_PROFILES[profileId];
          const delayMs = Math.max(16, Math.round(1000 / profile.targetFps));
          window.setTimeout(loop, delayMs);
        }
      };

      loop();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start inference");
      runningRef.current = false;
      setRunning(false);
    }
  };

  const stopLiveLoop = () => {
    runningRef.current = false;
    setRunning(false);
    setStatusMsg("Inference stopped.");
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopLiveLoop();
    stopCamera();
    const url = URL.createObjectURL(file);
    setUploadedPreviewUrl(url);
    setStatusMsg(`Loaded image "${file.name}". Click "Run inference" to execute locally.`);
  };

  const handleProfileChange = async (next: PerformanceProfileId) => {
    setProfileId(next);
    await saveSettings({ performanceProfile: next });
  };

  const profile = PERFORMANCE_PROFILES[profileId];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Live Inference Studio</h1>
          <p className="text-sm text-muted mt-1">
            Execute real computer-vision models locally on your camera feed or uploaded images.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!cameraActive ? (
            <button type="button" onClick={() => startCamera()} className="btn-secondary inline-flex items-center gap-2">
              <Camera className="w-4 h-4" />
              Start camera
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  const next = facingMode === "environment" ? "user" : "environment";
                  setFacingMode(next);
                  startCamera(next);
                }}
                className="btn-secondary inline-flex items-center gap-2"
              >
                <SwitchCamera className="w-4 h-4" />
                Flip
              </button>
              <button
                type="button"
                onClick={() => {
                  stopLiveLoop();
                  stopCamera();
                }}
                className="btn-secondary inline-flex items-center gap-2"
              >
                <CameraOff className="w-4 h-4" />
                Stop camera
              </button>
            </>
          )}

          <label className="btn-secondary inline-flex items-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Upload image</span>
            <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
          </label>
        </div>
      </div>

      {/* Controls */}
      <section className="panel p-4 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
        <div>
          <label htmlFor="studio-model" className="block text-xs text-muted mb-1.5">
            Installed model
          </label>
          <select
            id="studio-model"
            value={selectedModelId}
            onChange={(e) => {
              stopLiveLoop();
              setSelectedModelId(e.target.value);
              adapterRef.current?.dispose().catch(() => {});
              adapterRef.current = null;
            }}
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
          <label htmlFor="studio-backend" className="block text-xs text-muted mb-1.5">
            Execution backend
          </label>
          <select
            id="studio-backend"
            value={preferredBackend}
            onChange={(e) => {
              stopLiveLoop();
              setPreferredBackend(e.target.value as "auto" | "webgl" | "cpu" | "wasm");
              adapterRef.current?.dispose().catch(() => {});
              adapterRef.current = null;
            }}
            className="input-field"
          >
            <option value="auto">Auto (WebGL with CPU fallback)</option>
            <option value="webgl">WebGL GPU</option>
            <option value="cpu">CPU / WASM baseline</option>
          </select>
        </div>

        <div>
          <label htmlFor="studio-profile" className="block text-xs text-muted mb-1.5">
            Performance profile
          </label>
          <select
            id="studio-profile"
            value={profileId}
            onChange={(e) => handleProfileChange(e.target.value as PerformanceProfileId)}
            className="input-field"
          >
            {Object.values(PERFORMANCE_PROFILES).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.inputSize}px · {p.targetFps} FPS cap)
              </option>
            ))}
          </select>
        </div>

        <div>
          {!running ? (
            <button
              type="button"
              disabled={loadingModel || models.length === 0}
              onClick={startLiveLoop}
              className="btn-primary w-full inline-flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4" />
              {loadingModel ? "Loading model..." : uploadedPreviewUrl ? "Run inference" : "Start live inference"}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopLiveLoop}
              className="btn-secondary w-full inline-flex items-center justify-center gap-2 border-err text-err"
            >
              <Square className="w-4 h-4" />
              Stop inference
            </button>
          )}
        </div>
      </section>

      {errorMsg && (
        <div className="panel p-3 border-err text-sm text-err flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {fallbackNotice && (
        <div className="panel p-3 border-warn text-sm text-warn flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{fallbackNotice}</span>
        </div>
      )}
      {thermalWarning && (
        <div className="panel p-3 border-warn text-sm text-warn flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{thermalWarning}</span>
        </div>
      )}

      {/* Live Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile
          label="Inference latency"
          value={lastLatencyMs !== null ? `${lastLatencyMs} ms` : "—"}
          subvalue={`Input ${profile.inputSize}x${profile.inputSize}`}
          source={lastLatencyMs !== null ? "directly_measured" : "unavailable"}
        />
        <MetricTile
          label="Instant throughput"
          value={liveFps !== null ? `${liveFps} FPS` : "—"}
          subvalue={`Capped at ${profile.targetFps} FPS`}
          source={liveFps !== null ? "derived_estimate" : "unavailable"}
        />
        <MetricTile
          label="Active runtime"
          value={activeBackend}
          subvalue={loadTimeMs !== null ? `Loaded in ${loadTimeMs} ms` : "Not loaded"}
          source="system_reported"
        />
        <MetricTile
          label="Predictions"
          value={
            lastOutput?.detections
              ? `${lastOutput.detections.length} objects`
              : lastOutput?.classifications
                ? `${lastOutput.classifications.length} classes`
                : lastOutput?.tensorSummary
                  ? `${lastOutput.tensorSummary.length} tensors`
                  : "—"
          }
          subvalue={statusMsg}
          source={lastOutput ? "directly_measured" : "unavailable"}
        />
      </section>

      {/* Viewport & Predictions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="panel p-4 lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Local camera / image viewport</span>
            <span className="font-mono">{profile.label}</span>
          </div>
          <div className="relative w-full aspect-video bg-bg rounded-lg border border-border overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-contain ${cameraActive ? "block" : "hidden"}`}
            />
            {uploadedPreviewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={imgRef}
                src={uploadedPreviewUrl}
                alt="Uploaded inference input"
                className="w-full h-full object-contain"
              />
            )}
            <canvas
              ref={overlayRef}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />
            {!cameraActive && !uploadedPreviewUrl && (
              <div className="text-center p-6 space-y-2">
                <Camera className="w-8 h-8 text-subtle mx-auto" />
                <p className="text-sm text-muted">
                  Start your device camera or upload an image to run real local inference.
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="panel p-4 space-y-4">
          <h2 className="text-sm font-semibold">Latest predictions</h2>

          {lastOutput?.detections && (
            <div className="space-y-1.5">
              {lastOutput.detections.length === 0 ? (
                <p className="text-xs text-muted">No objects detected above 35% confidence.</p>
              ) : (
                lastOutput.detections.map((d, i) => (
                  <div
                    key={`${d.label}-${i}`}
                    className="flex items-center justify-between text-xs p-2 rounded bg-bg border border-border"
                  >
                    <span className="font-medium text-ink">{d.label}</span>
                    <span className="font-mono text-accent">{(d.score * 100).toFixed(1)}%</span>
                  </div>
                ))
              )}
            </div>
          )}

          {lastOutput?.classifications && (
            <div className="space-y-1.5">
              {lastOutput.classifications.map((c, i) => (
                <div
                  key={`${c.label}-${i}`}
                  className="flex items-center justify-between gap-2 text-xs p-2 rounded bg-bg border border-border"
                >
                  <span className="text-ink truncate">{c.label}</span>
                  <span className="font-mono text-accent shrink-0">{(c.score * 100).toFixed(1)}%</span>
                </div>
              ))}
            </div>
          )}

          {lastOutput?.tensorSummary && (
            <div className="space-y-2">
              {lastOutput.tensorSummary.map((t) => (
                <div key={t.outputName} className="text-xs p-2 rounded bg-bg border border-border space-y-1">
                  <div className="font-mono text-accent">
                    {t.outputName} [{t.dims.join(" × ")}]
                  </div>
                  <div className="font-mono text-subtle break-all">
                    [{t.sampleValues.join(", ")}]
                  </div>
                </div>
              ))}
            </div>
          )}

          {!lastOutput && <p className="text-xs text-muted">No inference executed yet.</p>}

          <div className="pt-3 border-t border-border space-y-2">
            <h3 className="text-xs font-medium text-muted">Recent inference log</h3>
            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {history.length === 0 ? (
                <p className="text-xs text-subtle">Execution log will appear here.</p>
              ) : (
                history.map((h, idx) => (
                  <div key={idx} className="text-xs flex items-start justify-between gap-2 py-1 border-b border-border/60">
                    <span className="text-muted truncate">{h.summary}</span>
                    <span className="font-mono text-subtle shrink-0">{h.latencyMs} ms</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
