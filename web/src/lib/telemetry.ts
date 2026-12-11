import type { DeviceCapabilities } from "./types";

interface BatteryManagerLike {
  level: number;
  charging: boolean;
}

interface PerformanceMemoryLike {
  usedJSHeapSize: number;
  jsHeapSizeLimit: number;
}

function parseOsAndDevice(ua: string): { osLabel: string; deviceModelGuess: string; architecture: string } {
  const androidMatch = ua.match(/Android\s+([\d.]+)/i);
  const modelMatch = ua.match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/|[;)])/i);
  const isArm = /arm64|aarch64|android/i.test(ua);
  const isX64 = /x86_64|win64|wow64|amd64/i.test(ua);

  let osLabel = "Unknown OS";
  if (androidMatch) osLabel = `Android ${androidMatch[1]}`;
  else if (/Windows NT 10/i.test(ua)) osLabel = "Windows 10/11";
  else if (/Mac OS X/i.test(ua)) osLabel = "macOS";
  else if (/Linux/i.test(ua)) osLabel = "Linux";
  else if (/iPhone|iPad/i.test(ua)) osLabel = "iOS / iPadOS";

  const deviceModelGuess = modelMatch
    ? modelMatch[1].trim()
    : androidMatch
      ? "Android Device (Model hidden by browser UA reduction)"
      : "Desktop / Laptop Browser";

  const architecture = isArm ? "arm64 / WASM" : isX64 ? "x86_64 / WASM" : "WASM (arch not exposed)";
  return { osLabel, deviceModelGuess, architecture };
}

function probeWebGL(): { supported: boolean; renderer: string } {
  if (typeof document === "undefined") return { supported: false, renderer: "Unavailable" };
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return { supported: false, renderer: "Unavailable" };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    return { supported: true, renderer };
  } catch {
    return { supported: false, renderer: "Unavailable" };
  }
}

export async function collectDeviceCapabilities(): Promise<DeviceCapabilities> {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      userAgent: "SSR",
      platform: "Unavailable",
      osLabel: "Unavailable",
      deviceModelGuess: "Unavailable",
      architecture: "Unavailable",
      hardwareConcurrency: null,
      deviceMemoryGB: null,
      storageQuotaBytes: null,
      storageUsageBytes: null,
      storageAvailableBytes: null,
      batteryLevelPct: null,
      batteryCharging: null,
      batteryTemperatureC: null,
      thermalStatus: "Unavailable",
      jsHeapUsedBytes: null,
      jsHeapLimitBytes: null,
      webglSupported: false,
      webglRenderer: "Unavailable",
      webgpuSupported: false,
      wasmSupported: false,
      cameraApiSupported: false,
      sensorsSupported: false,
      online: true,
      capturedAt: new Date().toISOString(),
    };
  }

  const ua = navigator.userAgent || "Unavailable";
  const { osLabel, deviceModelGuess, architecture } = parseOsAndDevice(ua);
  const navAny = navigator as Navigator & {
    deviceMemory?: number;
    gpu?: unknown;
    getBattery?: () => Promise<BatteryManagerLike>;
  };

  let storageQuotaBytes: number | null = null;
  let storageUsageBytes: number | null = null;
  let storageAvailableBytes: number | null = null;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === "number") storageQuotaBytes = est.quota;
      if (typeof est.usage === "number") storageUsageBytes = est.usage;
      if (storageQuotaBytes !== null && storageUsageBytes !== null) {
        storageAvailableBytes = Math.max(0, storageQuotaBytes - storageUsageBytes);
      }
    }
  } catch {
    // leave null -> displayed as Unavailable
  }

  let batteryLevelPct: number | null = null;
  let batteryCharging: boolean | null = null;
  try {
    if (typeof navAny.getBattery === "function") {
      const battery = await navAny.getBattery();
      batteryLevelPct = Math.round(battery.level * 100);
      batteryCharging = Boolean(battery.charging);
    }
  } catch {
    // Battery Status API not available in this browser
  }

  const perfMem = (performance as Performance & { memory?: PerformanceMemoryLike }).memory;
  const webgl = probeWebGL();

  return {
    userAgent: ua,
    platform: navigator.platform || "Unavailable",
    osLabel,
    deviceModelGuess,
    architecture,
    hardwareConcurrency: typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null,
    deviceMemoryGB: typeof navAny.deviceMemory === "number" ? navAny.deviceMemory : null,
    storageQuotaBytes,
    storageUsageBytes,
    storageAvailableBytes,
    batteryLevelPct,
    batteryCharging,
    batteryTemperatureC: null, // Standard web browsers do not expose battery temperature sensors
    thermalStatus: "Unavailable (Browser API does not expose thermal state)",
    jsHeapUsedBytes: perfMem ? perfMem.usedJSHeapSize : null,
    jsHeapLimitBytes: perfMem ? perfMem.jsHeapSizeLimit : null,
    webglSupported: webgl.supported,
    webglRenderer: webgl.renderer,
    webgpuSupported: Boolean(navAny.gpu),
    wasmSupported: typeof WebAssembly === "object",
    cameraApiSupported: Boolean(navigator.mediaDevices?.getUserMedia),
    sensorsSupported: typeof window.DeviceMotionEvent !== "undefined",
    online: navigator.onLine,
    capturedAt: new Date().toISOString(),
  };
}
