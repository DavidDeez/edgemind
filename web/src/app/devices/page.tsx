"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Smartphone } from "lucide-react";
import { ensureCurrentDeviceRegistered, fetchBackendDevices, type BackendDevice } from "@/lib/api";
import { formatBytes } from "@/lib/stats";
import { getSettings } from "@/lib/storage";
import { collectDeviceCapabilities } from "@/lib/telemetry";
import type { DeviceCapabilities } from "@/lib/types";

export default function DevicesPage() {
  const [caps, setCaps] = useState<DeviceCapabilities | null>(null);
  const [devices, setDevices] = useState<BackendDevice[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const [c, settings] = await Promise.all([collectDeviceCapabilities(), getSettings()]);
    setCaps(c);
    setSignedIn(Boolean(settings.accessToken));
    if (settings.accessToken) {
      try {
        const list = await fetchBackendDevices();
        setDevices(list);
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Could not load registered devices from backend.");
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const handleRegisterCurrent = async () => {
    setLoading(true);
    setStatusMsg(null);
    try {
      const dev = await ensureCurrentDeviceRegistered();
      setStatusMsg(`Registered / updated heartbeat for "${dev.device_name}".`);
      await load();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Devices</h1>
          <p className="text-sm text-muted mt-1">
            Inspect the active edge device and synchronized physical devices in your fleet.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} className="btn-secondary inline-flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={!signedIn || loading}
            onClick={handleRegisterCurrent}
            className="btn-primary"
          >
            Register / Heartbeat this device
          </button>
        </div>
      </div>

      {statusMsg && <div className="panel p-3 text-xs text-muted">{statusMsg}</div>}

      {/* Current Device */}
      <section className="panel p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-accent" />
          <h2 className="text-base font-semibold">Current browser edge device</h2>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded bg-bg border border-border">
            <dt className="text-subtle">Detected model</dt>
            <dd className="font-mono text-ink mt-1">{caps?.deviceModelGuess || "Detecting..."}</dd>
          </div>
          <div className="p-3 rounded bg-bg border border-border">
            <dt className="text-subtle">Operating system</dt>
            <dd className="font-mono text-ink mt-1">{caps?.osLabel || "Detecting..."}</dd>
          </div>
          <div className="p-3 rounded bg-bg border border-border">
            <dt className="text-subtle">Architecture / Cores</dt>
            <dd className="font-mono text-ink mt-1">
              {caps?.architecture || "Unavailable"} · {caps?.hardwareConcurrency ?? "?"} cores
            </dd>
          </div>
          <div className="p-3 rounded bg-bg border border-border">
            <dt className="text-subtle">Storage quota / available</dt>
            <dd className="font-mono text-ink mt-1">
              {formatBytes(caps?.storageAvailableBytes)} / {formatBytes(caps?.storageQuotaBytes)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Registered Backend Devices */}
      <section className="panel p-5 space-y-4">
        <h2 className="text-base font-semibold">Backend device registry ({devices.length})</h2>
        {!signedIn ? (
          <p className="text-xs text-muted">
            Sign in on the Settings page to register this phone or desktop with the FastAPI backend and view synchronized devices.
          </p>
        ) : devices.length === 0 ? (
          <p className="text-xs text-muted">
            No devices registered yet. Click &ldquo;Register / Heartbeat this device&rdquo; above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted border-b border-border">
                <tr>
                  <th className="py-2 pr-3 font-medium">Device name</th>
                  <th className="py-2 pr-3 font-medium">Model / OS</th>
                  <th className="py-2 pr-3 font-medium">Architecture</th>
                  <th className="py-2 pr-3 font-medium">Installed models</th>
                  <th className="py-2 font-medium">Last seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 pr-3 font-medium text-ink">{d.device_name}</td>
                    <td className="py-2.5 pr-3 text-muted">
                      {d.model} · {d.android_version}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-muted">{d.architecture}</td>
                    <td className="py-2.5 pr-3 font-mono">{d.installed_models.length}</td>
                    <td className="py-2.5 font-mono text-subtle">
                      {new Date(d.last_seen).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
