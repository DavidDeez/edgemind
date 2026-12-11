"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, LogOut, Server, Shield } from "lucide-react";
import { checkBackendHealth, loginUser, logoutUser, registerUser } from "@/lib/api";
import { getSettings, saveSettings, type EdgeMindSettings } from "@/lib/storage";
import { PERFORMANCE_PROFILES, type PerformanceProfileId } from "@/lib/types";

export default function SettingsPage() {
  const [settings, setSettings] = useState<EdgeMindSettings | null>(null);
  const [health, setHealth] = useState<{ ok: boolean; detail?: string } | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register">("register");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const s = await getSettings();
    setSettings(s);
    setHealth(await checkBackendHealth());
  };

  useEffect(() => {
    load();
  }, []);

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    await saveSettings({
      apiBaseUrl: settings.apiBaseUrl.trim(),
      deviceCustomName: settings.deviceCustomName.trim(),
      performanceProfile: settings.performanceProfile,
      autoSyncOnReconnect: settings.autoSyncOnReconnect,
      allowSensorRecording: settings.allowSensorRecording,
    });
    const h = await checkBackendHealth();
    setHealth(h);
    setMessage(h.ok ? "Settings saved and backend reachable." : `Settings saved, but backend unreachable: ${h.detail}`);
    setError(null);
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      if (authMode === "register") {
        await registerUser(email, password);
        setMessage("Account registered and signed in.");
      } else {
        await loginUser(email, password);
        setMessage("Signed in successfully.");
      }
      setPassword("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    setMessage("Signed out. Local offline data remains available.");
    await load();
  };

  if (!settings) return null;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings & Privacy</h1>
        <p className="text-sm text-muted mt-1">
          Configure backend synchronization, Tecno Spark 40 LAN URL, performance defaults, and local privacy controls.
        </p>
      </div>

      {message && (
        <div className="panel p-3 border-ok text-xs text-ok flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}
      {error && <div className="panel p-3 border-err text-xs text-err">{error}</div>}

      {/* Backend Connection */}
      <form onSubmit={handleSaveConnection} className="panel p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-accent" />
            <h2 className="text-base font-semibold">Backend & device profile</h2>
          </div>
          <span className={`text-xs font-mono ${health?.ok ? "text-ok" : "text-warn"}`}>
            {health?.ok ? "Backend online" : "Offline / unreachable"}
          </span>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="api-url" className="block text-xs text-muted mb-1">
              FastAPI backend base URL
            </label>
            <input
              id="api-url"
              type="url"
              value={settings.apiBaseUrl}
              onChange={(e) => setSettings({ ...settings, apiBaseUrl: e.target.value })}
              className="input-field font-mono"
            />
            <p className="text-[11px] text-subtle mt-1">
              On a physical Tecno Spark 40 over Wi-Fi, use your PC&apos;s LAN IP (e.g.{" "}
              <code className="font-mono">http://192.168.1.42:8000/api/v1</code>), not localhost.
            </p>
          </div>

          <div>
            <label htmlFor="device-name" className="block text-xs text-muted mb-1">
              Custom device label
            </label>
            <input
              id="device-name"
              type="text"
              value={settings.deviceCustomName}
              onChange={(e) => setSettings({ ...settings, deviceCustomName: e.target.value })}
              placeholder="e.g. Tecno Spark 40 (8GB / 256GB)"
              className="input-field"
            />
          </div>

          <div>
            <label htmlFor="default-profile" className="block text-xs text-muted mb-1">
              Default performance profile
            </label>
            <select
              id="default-profile"
              value={settings.performanceProfile}
              onChange={(e) =>
                setSettings({ ...settings, performanceProfile: e.target.value as PerformanceProfileId })
              }
              className="input-field"
            >
              {Object.values(PERFORMANCE_PROFILES).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.description}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-ink pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoSyncOnReconnect}
              onChange={(e) => setSettings({ ...settings, autoSyncOnReconnect: e.target.checked })}
            />
            <span>Automatically synchronize pending offline experiments when network reconnects</span>
          </label>
        </div>

        <button type="submit" className="btn-primary">
          Save settings
        </button>
      </form>

      {/* Authentication */}
      <section className="panel p-5 space-y-4">
        <h2 className="text-base font-semibold">Backend account (JWT sync)</h2>

        {settings.accessToken ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <div>
              <div className="text-ink font-medium">{settings.userEmail}</div>
              <div className="text-xs text-subtle font-mono">
                Device ID: {settings.backendDeviceId || "Not yet registered"}
              </div>
            </div>
            <button type="button" onClick={handleLogout} className="btn-secondary inline-flex items-center gap-2">
              <LogOut className="w-4 h-4" />
              Sign out
            </button>
          </div>
        ) : (
          <form onSubmit={handleAuth} className="space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAuthMode("register")}
                className={authMode === "register" ? "btn-primary text-xs" : "btn-secondary text-xs"}
              >
                Create account
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className={authMode === "login" ? "btn-primary text-xs" : "btn-secondary text-xs"}
              >
                Sign in
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="auth-email" className="block text-xs text-muted mb-1">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="researcher@edgemind.dev"
                  className="input-field"
                />
              </div>
              <div>
                <label htmlFor="auth-password" className="block text-xs text-muted mb-1">
                  Password (min 8 chars)
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-field"
                />
              </div>
            </div>
            <button type="submit" className="btn-primary">
              {authMode === "register" ? "Register & sign in" : "Sign in"}
            </button>
          </form>
        )}
      </section>

      {/* Privacy Guarantees */}
      <section className="panel p-5 space-y-2 text-xs text-muted">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Shield className="w-4 h-4 text-ok" />
          <span>Privacy & local-first guarantees</span>
        </div>
        <ul className="list-disc pl-5 space-y-1">
          <li>Camera frames are processed strictly in-memory on this device and are never uploaded.</li>
          <li>Motion sensor datasets are recorded only after explicit consent and remain local until exported.</li>
          <li>Core inference, benchmarking, and report export work 100% offline using IndexedDB.</li>
        </ul>
      </section>
    </div>
  );
}
