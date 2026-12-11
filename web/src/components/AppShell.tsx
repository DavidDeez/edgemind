"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Box,
  Camera,
  Cpu,
  FileText,
  FlaskConical,
  Gauge,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Settings,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { syncPendingExperiments } from "@/lib/api";
import { getSettings, listLocalExperiments } from "@/lib/storage";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/studio", label: "Inference Studio", icon: Camera },
  { href: "/models", label: "Model Hub", icon: Box },
  { href: "/experiments", label: "Experiments", icon: FlaskConical },
  { href: "/benchmarks", label: "Benchmark Lab", icon: Gauge },
  { href: "/sensors", label: "Sensor Intelligence", icon: Activity },
  { href: "/devices", label: "Devices", icon: Smartphone },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const refreshPending = async () => {
    try {
      const exps = await listLocalExperiments();
      setPendingCount(exps.filter((e) => e.syncStatus !== "synced").length);
    } catch {
      // ignore SSR
    }
  };

  useEffect(() => {
    setOnline(navigator.onLine);
    refreshPending();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onOnline = async () => {
      setOnline(true);
      const settings = await getSettings();
      if (settings.autoSyncOnReconnect && settings.accessToken) {
        await handleSync();
      }
    };
    const onOffline = () => setOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const timer = window.setInterval(refreshPending, 5000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(timer);
    };
  }, []);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncNote(null);
    try {
      const res = await syncPendingExperiments();
      await refreshPending();
      window.dispatchEvent(new CustomEvent("edgemind:synced"));
      if (res.errors.length > 0) {
        setSyncNote(res.errors[0]);
      } else if (res.synced > 0) {
        setSyncNote(`Synced ${res.synced} experiment${res.synced === 1 ? "" : "s"}`);
      } else {
        setSyncNote("All local experiments up to date");
      }
    } catch (err) {
      setSyncNote(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-bg text-ink">
      {/* Mobile Header */}
      <header className="no-print lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-surface border-b border-border">
        <Link href="/" className="flex items-center gap-2 font-semibold text-base">
          <Cpu className="w-5 h-5 text-accent" />
          <span>EdgeMind</span>
        </Link>
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md bg-elevated border border-border text-muted"
            title={online ? "Online" : "Offline — local inference active"}
          >
            {online ? <Wifi className="w-3.5 h-3.5 text-ok" /> : <WifiOff className="w-3.5 h-3.5 text-warn" />}
            {online ? "Online" : "Offline"}
          </span>
          <button
            type="button"
            aria-label="Toggle navigation"
            onClick={() => setMobileOpen((v) => !v)}
            className="p-2 rounded-md bg-elevated border border-border text-ink"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Sidebar */}
      <aside
        className={`no-print ${
          mobileOpen ? "fixed inset-0 top-[57px] z-20 block" : "hidden"
        } lg:static lg:block lg:w-64 lg:shrink-0 bg-surface border-r border-border`}
      >
        <div className="h-full flex flex-col justify-between p-4">
          <div className="space-y-6">
            <Link href="/" className="hidden lg:flex items-center gap-2.5 px-2 py-1">
              <Cpu className="w-6 h-6 text-accent" />
              <div>
                <div className="font-semibold text-base leading-tight">EdgeMind</div>
                <div className="text-xs text-muted">Intelligence at the Edge</div>
              </div>
            </Link>

            <nav className="space-y-1" aria-label="Main navigation">
              {NAV_ITEMS.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                      active
                        ? "bg-elevated text-ink border border-border-strong font-medium"
                        : "text-muted hover:text-ink hover:bg-elevated/60 border border-transparent"
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? "text-accent" : "text-subtle"}`} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="pt-4 border-t border-border space-y-2.5">
            <div className="flex items-center justify-between text-xs text-muted px-1">
              <span className="inline-flex items-center gap-1.5">
                {online ? <Wifi className="w-3.5 h-3.5 text-ok" /> : <WifiOff className="w-3.5 h-3.5 text-warn" />}
                {online ? "Device online" : "Offline mode"}
              </span>
              <span className="font-mono text-subtle">{pendingCount} pending</span>
            </div>

            <button
              type="button"
              onClick={handleSync}
              disabled={syncing || !online}
              className="btn-secondary w-full flex items-center justify-center gap-2 text-xs py-2"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Synchronizing..." : "Sync local records"}</span>
            </button>

            {syncNote && (
              <p className="text-xs text-muted px-1 leading-snug break-words">{syncNote}</p>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</div>
      </main>
    </div>
  );
}
