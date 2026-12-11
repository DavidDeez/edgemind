"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, Download, Play, Square, Trash2 } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MetricTile } from "@/components/MetricTile";
import {
  deleteSensorSession,
  listSensorSessions,
  saveSensorSession,
  type StoredSensorSession,
} from "@/lib/storage";
import type { SensorSample } from "@/lib/types";

export default function SensorsPage() {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [recording, setRecording] = useState(false);
  const [consentGiven, setConsentGiven] = useState(false);
  const [latest, setLatest] = useState<SensorSample | null>(null);
  const [liveWindow, setLiveWindow] = useState<SensorSample[]>([]);
  const [sessions, setSessions] = useState<StoredSensorSession[]>([]);
  const [statusNote, setStatusNote] = useState<string>(
    "Raw smartphone motion sensor stream (Accelerometer, Gyroscope, Orientation). Open on your Tecno Spark 40 over HTTPS or localhost for live IMU data."
  );

  const recordingBufRef = useRef<SensorSample[]>([]);
  const orientationRef = useRef<{ alpha: number | null; beta: number | null; gamma: number | null }>({
    alpha: null,
    beta: null,
    gamma: null,
  });

  useEffect(() => {
    setSupported(typeof window !== "undefined" && "DeviceMotionEvent" in window);
    listSensorSessions().then(setSessions);
    return () => {
      stopSensors();
    };
  }, []);

  const onOrientation = (e: DeviceOrientationEvent) => {
    orientationRef.current = {
      alpha: e.alpha !== null ? Number(e.alpha.toFixed(2)) : null,
      beta: e.beta !== null ? Number(e.beta.toFixed(2)) : null,
      gamma: e.gamma !== null ? Number(e.gamma.toFixed(2)) : null,
    };
  };

  const onMotion = (e: DeviceMotionEvent) => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    const rot = e.rotationRate;
    const sample: SensorSample = {
      timestamp: Date.now(),
      ax: acc?.x !== null && acc?.x !== undefined ? Number(acc.x.toFixed(3)) : null,
      ay: acc?.y !== null && acc?.y !== undefined ? Number(acc.y.toFixed(3)) : null,
      az: acc?.z !== null && acc?.z !== undefined ? Number(acc.z.toFixed(3)) : null,
      gx: rot?.alpha !== null && rot?.alpha !== undefined ? Number(rot.alpha.toFixed(3)) : null,
      gy: rot?.beta !== null && rot?.beta !== undefined ? Number(rot.beta.toFixed(3)) : null,
      gz: rot?.gamma !== null && rot?.gamma !== undefined ? Number(rot.gamma.toFixed(3)) : null,
      alpha: orientationRef.current.alpha,
      beta: orientationRef.current.beta,
      gamma: orientationRef.current.gamma,
    };

    setLatest(sample);
    setLiveWindow((prev) => [...prev.slice(-59), sample]);
    if (recordingBufRef.current.length < 10_000) {
      recordingBufRef.current.push(sample);
    }
  };

  const startSensors = async () => {
    const dmAny = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof dmAny?.requestPermission === "function") {
      try {
        const perm = await dmAny.requestPermission();
        if (perm !== "granted") {
          setStatusNote("Motion sensor permission denied by user.");
          return;
        }
      } catch {
        setStatusNote("Unable to request motion sensor permission.");
        return;
      }
    }
    window.addEventListener("deviceorientation", onOrientation);
    window.addEventListener("devicemotion", onMotion);
    setListening(true);
    setStatusNote("Listening to hardware motion sensors. If values remain Unavailable, this device has no IMU hardware.");
  };

  const stopSensors = () => {
    window.removeEventListener("deviceorientation", onOrientation);
    window.removeEventListener("devicemotion", onMotion);
    setListening(false);
    setRecording(false);
  };

  const toggleRecording = async () => {
    if (!recording) {
      if (!consentGiven) {
        setStatusNote("Confirm explicit consent before recording sensor data locally.");
        return;
      }
      recordingBufRef.current = [];
      setRecording(true);
      setStatusNote("Recording raw sensor samples locally to IndexedDB...");
    } else {
      setRecording(false);
      const samples = [...recordingBufRef.current];
      if (samples.length > 0) {
        const session: StoredSensorSession = {
          id: `sensor-${Date.now()}`,
          name: `IMU Session ${new Date().toLocaleTimeString()}`,
          startedAt: new Date().toISOString(),
          sampleCount: samples.length,
          samples,
        };
        await saveSensorSession(session);
        setSessions(await listSensorSessions());
        setStatusNote(`Saved ${samples.length} sensor samples locally.`);
      } else {
        setStatusNote("No sensor samples were emitted during this recording window.");
      }
    }
  };

  const exportCsv = (session: StoredSensorSession) => {
    const header = "timestamp,ax,ay,az,gx,gy,gz,alpha,beta,gamma\n";
    const rows = session.samples
      .map((s) => `${s.timestamp},${s.ax ?? ""},${s.ay ?? ""},${s.az ?? ""},${s.gx ?? ""},${s.gy ?? ""},${s.gz ?? ""},${s.alpha ?? ""},${s.beta ?? ""},${s.gamma ?? ""}`)
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${session.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sensor Intelligence</h1>
          <p className="text-sm text-muted mt-1">
            Live accelerometer, gyroscope, and orientation collection with local CSV export.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!listening ? (
            <button type="button" onClick={startSensors} className="btn-primary inline-flex items-center gap-2">
              <Play className="w-4 h-4" />
              Start sensor stream
            </button>
          ) : (
            <button type="button" onClick={stopSensors} className="btn-secondary inline-flex items-center gap-2">
              <Square className="w-4 h-4" />
              Stop stream
            </button>
          )}
          <button
            type="button"
            disabled={!listening}
            onClick={toggleRecording}
            className="btn-secondary inline-flex items-center gap-2"
          >
            <Activity className="w-4 h-4 text-accent" />
            {recording ? "Stop & save dataset" : "Record dataset"}
          </button>
        </div>
      </div>

      <section className="panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <p className="text-muted">{statusNote}</p>
        <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer text-ink">
          <input
            type="checkbox"
            checked={consentGiven}
            onChange={(e) => setConsentGiven(e.target.checked)}
          />
          <span>I consent to local sensor recording</span>
        </label>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile
          label="Accelerometer (m/s²)"
          value={
            latest && latest.ax !== null
              ? `${latest.ax}, ${latest.ay}, ${latest.az}`
              : "Unavailable"
          }
          subvalue={supported ? "X, Y, Z axes" : "API unavailable"}
          source={latest && latest.ax !== null ? "directly_measured" : "unavailable"}
        />
        <MetricTile
          label="Gyroscope (deg/s)"
          value={
            latest && latest.gx !== null
              ? `${latest.gx}, ${latest.gy}, ${latest.gz}`
              : "Unavailable"
          }
          subvalue="Alpha, Beta, Gamma rate"
          source={latest && latest.gx !== null ? "directly_measured" : "unavailable"}
        />
        <MetricTile
          label="Orientation (deg)"
          value={
            latest && latest.alpha !== null
              ? `${latest.alpha}, ${latest.beta}, ${latest.gamma}`
              : "Unavailable"
          }
          subvalue="Azimuth, Pitch, Roll"
          source={latest && latest.alpha !== null ? "directly_measured" : "unavailable"}
        />
      </section>

      <section className="panel p-5 space-y-3">
        <h2 className="text-sm font-semibold">Live accelerometer waveform</h2>
        <div className="h-60">
          {liveWindow.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted bg-bg rounded-lg border border-border">
              Start the sensor stream on a device with an accelerometer to visualize live readings.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={liveWindow.map((s, i) => ({ idx: i, ax: s.ax, ay: s.ay, az: s.az }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#222933" />
                <XAxis dataKey="idx" stroke="#98a4b3" fontSize={11} />
                <YAxis stroke="#98a4b3" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#12161c",
                    borderColor: "#323c4b",
                    color: "#eef2f6",
                    fontSize: 12,
                  }}
                />
                <Line type="monotone" dataKey="ax" stroke="#38bdf8" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="ay" stroke="#22c55e" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="az" stroke="#f59e0b" dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      <section className="panel p-5 space-y-3">
        <h2 className="text-sm font-semibold">Recorded local sensor datasets ({sessions.length})</h2>
        {sessions.length === 0 ? (
          <p className="text-xs text-muted">No sensor datasets recorded yet. All data stays on-device until exported.</p>
        ) : (
          <div className="divide-y divide-border">
            {sessions.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div>
                  <div className="font-medium text-ink">{s.name}</div>
                  <div className="text-xs text-subtle font-mono">
                    {s.sampleCount} samples · {new Date(s.startedAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportCsv(s)}
                    className="btn-secondary text-xs inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteSensorSession(s.id);
                      setSessions(await listSensorSessions());
                    }}
                    className="btn-secondary text-xs text-err"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
