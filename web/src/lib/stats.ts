import type { AccuracyMetrics, LatencyStats } from "./types";

export function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = (p / 100) * (sortedValues.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedValues[lo];
  const weight = idx - lo;
  return sortedValues[lo] * (1 - weight) + sortedValues[hi] * weight;
}

export function computeLatencyStats(samplesMs: number[]): LatencyStats {
  if (samplesMs.length === 0) {
    throw new Error("Cannot compute latency statistics on an empty sample set.");
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
  const stdDev = Math.sqrt(variance);
  const median = percentile(sorted, 50);
  const p90 = percentile(sorted, 90);
  const p95 = percentile(sorted, 95);
  const min = sorted[0];
  const max = sorted[n - 1];
  const throughputFps = mean > 0 ? 1000 / mean : 0;

  return {
    meanMs: Number(mean.toFixed(3)),
    medianMs: Number(median.toFixed(3)),
    p90Ms: Number(p90.toFixed(3)),
    p95Ms: Number(p95.toFixed(3)),
    minMs: Number(min.toFixed(3)),
    maxMs: Number(max.toFixed(3)),
    stdDevMs: Number(stdDev.toFixed(3)),
    throughputFps: Number(throughputFps.toFixed(2)),
    count: n,
  };
}

export function computeClassificationMetrics(
  pairs: { truth: string; predicted: string }[]
): AccuracyMetrics {
  if (pairs.length === 0) {
    throw new Error("At least one labelled sample is required to compute accuracy metrics.");
  }

  const labelSet = new Set<string>();
  for (const p of pairs) {
    labelSet.add(p.truth.toLowerCase().trim());
    labelSet.add(p.predicted.toLowerCase().trim());
  }
  const labels = Array.from(labelSet).sort();
  const idxMap = new Map(labels.map((l, i) => [l, i]));
  const k = labels.length;
  const matrix: number[][] = Array.from({ length: k }, () => Array(k).fill(0));

  let correct = 0;
  for (const p of pairs) {
    const t = p.truth.toLowerCase().trim();
    const pr = p.predicted.toLowerCase().trim();
    if (t === pr) correct += 1;
    matrix[idxMap.get(t)!][idxMap.get(pr)!] += 1;
  }

  let precisionSum = 0;
  let recallSum = 0;
  let f1Sum = 0;
  for (let i = 0; i < k; i++) {
    const tp = matrix[i][i];
    const rowSum = matrix[i].reduce((a, b) => a + b, 0);
    let colSum = 0;
    for (let r = 0; r < k; r++) colSum += matrix[r][i];
    const prec = colSum > 0 ? tp / colSum : 0;
    const rec = rowSum > 0 ? tp / rowSum : 0;
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    precisionSum += prec;
    recallSum += rec;
    f1Sum += f1;
  }

  return {
    datasetSize: pairs.length,
    accuracy: Number((correct / pairs.length).toFixed(4)),
    macroPrecision: Number((precisionSum / k).toFixed(4)),
    macroRecall: Number((recallSum / k).toFixed(4)),
    macroF1: Number((f1Sum / k).toFixed(4)),
    labels,
    confusionMatrix: matrix,
    evaluatedAt: new Date().toISOString(),
  };
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return "unavailable";
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "Unavailable";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}
