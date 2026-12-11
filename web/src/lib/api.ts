import {
  getSettings,
  listLocalExperiments,
  listLocalModels,
  saveLocalExperiment,
  saveLocalModel,
  saveSettings,
} from "./storage";
import { collectDeviceCapabilities } from "./telemetry";
import type { LocalExperiment, ModelSpec } from "./types";

export interface BackendUser {
  id: string;
  email: string;
  created_at: string;
}

export interface BackendAuthResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: BackendUser;
}

export interface BackendDevice {
  id: string;
  user_id: string;
  device_name: string;
  manufacturer: string;
  model: string;
  android_version: string;
  architecture: string;
  capabilities: Record<string, unknown>;
  registration_date: string;
  last_seen: string;
  installed_models: { id: string; model_id: string; runtime: string; installation_status: string }[];
}

export interface BackendBenchmark {
  id: string;
  experiment_id: string;
  mean_latency_ms: number;
  median_latency_ms: number;
  p90_latency_ms: number;
  p95_latency_ms: number;
  min_latency_ms: number;
  max_latency_ms: number;
  throughput: number;
  model_load_time_ms: number | null;
  memory_usage_bytes: number | null;
  battery_start: number | null;
  battery_end: number | null;
  thermal_status: string;
  execution_backend: string;
  input_resolution: string;
  warmup_iterations: number;
  measured_iterations: number;
  accuracy_metrics: Record<string, unknown> | null;
  reproducibility: Record<string, unknown>;
  raw_latencies_ms: number[];
  created_at: string;
}

export interface BackendExperiment {
  id: string;
  device_id: string;
  model_id: string | null;
  client_local_id: string | null;
  name: string;
  description: string;
  configuration: Record<string, unknown>;
  status: string;
  started_at: string;
  completed_at: string | null;
  benchmarks: BackendBenchmark[];
}

export interface BackendOverview {
  registered_devices: number;
  total_models: number;
  total_experiments: number;
  total_benchmarks: number;
  total_inference_runs: number;
  average_mean_latency_ms: number | null;
  model_distribution_by_task: Record<string, number>;
  recent_experiments: BackendExperiment[];
  recent_devices: BackendDevice[];
}

export interface BackendReport {
  id: string;
  experiment_id: string;
  title: string;
  report_type: string;
  content: Record<string, unknown>;
  generated_at: string;
}

async function apiFetch<T>(path: string, options: RequestInit = {}, requireAuth = true): Promise<T> {
  const settings = await getSettings();
  const base = settings.apiBaseUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (requireAuth && settings.accessToken) {
    headers.Authorization = `Bearer ${settings.accessToken}`;
  }

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function checkBackendHealth(): Promise<{ ok: boolean; detail?: string }> {
  try {
    const data = await apiFetch<{ status: string }>("/health", { method: "GET" }, false);
    return { ok: data.status === "ok" };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "Backend unreachable" };
  }
}

export async function registerUser(email: string, password: string): Promise<BackendAuthResponse> {
  const data = await apiFetch<BackendAuthResponse>(
    "/auth/register",
    { method: "POST", body: JSON.stringify({ email, password }) },
    false
  );
  await saveSettings({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    userEmail: data.user.email,
  });
  return data;
}

export async function loginUser(email: string, password: string): Promise<BackendAuthResponse> {
  const data = await apiFetch<BackendAuthResponse>(
    "/auth/login",
    { method: "POST", body: JSON.stringify({ email, password }) },
    false
  );
  await saveSettings({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    userEmail: data.user.email,
  });
  return data;
}

export async function logoutUser(): Promise<void> {
  await saveSettings({
    accessToken: undefined,
    refreshToken: undefined,
    userEmail: undefined,
    backendDeviceId: undefined,
  });
}

export async function ensureCurrentDeviceRegistered(): Promise<BackendDevice> {
  const settings = await getSettings();
  const caps = await collectDeviceCapabilities();

  if (settings.backendDeviceId) {
    try {
      return await apiFetch<BackendDevice>(`/devices/${settings.backendDeviceId}/heartbeat`, {
        method: "POST",
        body: JSON.stringify({
          capabilities: caps,
          battery_level: caps.batteryLevelPct,
          thermal_status: caps.thermalStatus,
          memory_used_bytes: caps.jsHeapUsedBytes,
          available_storage_bytes: caps.storageAvailableBytes,
        }),
      });
    } catch {
      // Re-register if device ID no longer exists in backend DB
    }
  }

  const deviceName =
    settings.deviceCustomName.trim() ||
    (caps.deviceModelGuess !== "Desktop / Laptop Browser"
      ? `${caps.deviceModelGuess} (Web PWA)`
      : `EdgeMind Browser (${caps.osLabel})`);

  const created = await apiFetch<BackendDevice>("/devices/register", {
    method: "POST",
    body: JSON.stringify({
      device_name: deviceName,
      manufacturer: /tecno/i.test(caps.userAgent) ? "TECNO" : caps.platform,
      model: caps.deviceModelGuess,
      android_version: caps.osLabel,
      architecture: caps.architecture,
      capabilities: caps,
    }),
  });

  await saveSettings({ backendDeviceId: created.id });
  return created;
}

export async function syncModelToBackend(model: ModelSpec): Promise<ModelSpec> {
  const created = await apiFetch<{ id: string }>("/models", {
    method: "POST",
    body: JSON.stringify({
      name: model.name,
      description: model.description,
      format: model.format,
      task: model.task,
      size_bytes: model.sizeBytes,
      checksum: model.checksum,
      version: model.version,
      license: model.license,
      source_url: model.sourceUrl,
      quantization: model.quantization,
      runtime: model.runtime,
      metadata: {
        inputShape: model.inputShape,
        outputSpec: model.outputSpec,
        builtinId: model.builtinId || null,
      },
    }),
  });
  const updated = { ...model, backendId: created.id };
  await saveLocalModel(updated);
  return updated;
}

export async function syncPendingExperiments(): Promise<{
  synced: number;
  failed: number;
  errors: string[];
}> {
  const settings = await getSettings();
  if (!settings.accessToken) {
    return { synced: 0, failed: 0, errors: ["Sign in on Settings to synchronize with the backend."] };
  }

  const device = await ensureCurrentDeviceRegistered();
  const models = await listLocalModels();
  const modelMap = new Map(models.map((m) => [m.id, m]));
  const experiments = await listLocalExperiments();
  const pending = experiments.filter((e) => e.syncStatus !== "synced");

  let synced = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const exp of pending) {
    try {
      let backendModelId: string | null = null;
      const localModel = modelMap.get(exp.modelId);
      if (localModel) {
        const syncedModel = localModel.backendId
          ? localModel
          : await syncModelToBackend(localModel);
        backendModelId = syncedModel.backendId || null;
        if (backendModelId) {
          await apiFetch(`/devices/${device.id}/models`, {
            method: "POST",
            body: JSON.stringify({
              model_id: backendModelId,
              runtime: exp.executionBackend,
              installation_status: "installed",
            }),
          }).catch(() => {});
        }
      }

      const createdExp = await apiFetch<BackendExperiment>("/experiments", {
        method: "POST",
        body: JSON.stringify({
          device_id: device.id,
          model_id: backendModelId,
          client_local_id: exp.localId,
          name: exp.name,
          description: exp.description,
          configuration: {
            input_resolution: exp.inputResolution,
            input_source: exp.inputSource,
            execution_backend: exp.executionBackend,
            warmup_iterations: exp.warmupIterations,
            measured_iterations: exp.measuredIterations,
          },
          status: exp.status,
          started_at: exp.startedAt,
          completed_at: exp.completedAt,
        }),
      });

      const createdBench = await apiFetch<BackendBenchmark>("/benchmarks", {
        method: "POST",
        body: JSON.stringify({
          experiment_id: createdExp.id,
          client_local_id: `${exp.localId}-bench`,
          mean_latency_ms: exp.stats.meanMs,
          median_latency_ms: exp.stats.medianMs,
          p90_latency_ms: exp.stats.p90Ms,
          p95_latency_ms: exp.stats.p95Ms,
          min_latency_ms: exp.stats.minMs,
          max_latency_ms: exp.stats.maxMs,
          throughput: exp.stats.throughputFps,
          model_load_time_ms: exp.modelLoadTimeMs,
          memory_usage_bytes: exp.memoryUsageBytes,
          battery_start: exp.batteryStartPct,
          battery_end: exp.batteryEndPct,
          thermal_status: exp.thermalStatus,
          execution_backend: exp.executionBackend,
          input_resolution: exp.inputResolution,
          warmup_iterations: exp.warmupIterations,
          measured_iterations: exp.measuredIterations,
          accuracy_metrics: exp.accuracyMetrics || null,
          reproducibility: exp.reproducibility,
          raw_latencies_ms: exp.rawLatenciesMs,
        }),
      });

      const updated: LocalExperiment = {
        ...exp,
        backendId: createdExp.id,
        backendBenchmarkId: createdBench.id,
        syncStatus: "synced",
        syncError: undefined,
      };
      await saveLocalExperiment(updated);
      synced += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sync failed";
      await saveLocalExperiment({ ...exp, syncStatus: "failed", syncError: msg });
      failed += 1;
      errors.push(`${exp.name}: ${msg}`);
    }
  }

  return { synced, failed, errors };
}

export async function fetchBackendOverview(): Promise<BackendOverview> {
  return apiFetch<BackendOverview>("/analytics/overview");
}

export async function fetchBackendDevices(): Promise<BackendDevice[]> {
  return apiFetch<BackendDevice[]>("/devices");
}

export async function fetchBackendExperiments(): Promise<BackendExperiment[]> {
  return apiFetch<BackendExperiment[]>("/experiments");
}

export async function fetchBackendReports(): Promise<BackendReport[]> {
  return apiFetch<BackendReport[]>("/reports");
}

export async function generateBackendReport(experimentId: string): Promise<BackendReport> {
  return apiFetch<BackendReport>("/reports/generate", {
    method: "POST",
    body: JSON.stringify({ experiment_id: experimentId, report_type: "json" }),
  });
}
