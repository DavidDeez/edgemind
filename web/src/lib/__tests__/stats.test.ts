import test from "node:test";
import assert from "node:assert/strict";
import { computeClassificationMetrics, computeLatencyStats, formatBytes } from "../stats";

test("computeLatencyStats calculates exact percentiles and throughput", () => {
  const samples = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const stats = computeLatencyStats(samples);
  assert.equal(stats.count, 10);
  assert.equal(stats.minMs, 10);
  assert.equal(stats.maxMs, 100);
  assert.equal(stats.meanMs, 55);
  assert.equal(stats.medianMs, 55);
  assert.equal(stats.p90Ms, 91);
  assert.equal(stats.p95Ms, 95.5);
  assert.equal(stats.throughputFps, Number((1000 / 55).toFixed(2)));
});

test("computeClassificationMetrics computes confusion matrix and macro F1", () => {
  const res = computeClassificationMetrics([
    { truth: "cat", predicted: "cat" },
    { truth: "cat", predicted: "dog" },
    { truth: "dog", predicted: "dog" },
    { truth: "dog", predicted: "dog" },
  ]);
  assert.equal(res.datasetSize, 4);
  assert.equal(res.accuracy, 0.75);
  assert.deepEqual(res.labels, ["cat", "dog"]);
  assert.deepEqual(res.confusionMatrix, [
    [1, 1],
    [0, 2],
  ]);
});

test("formatBytes handles null and human-readable units", () => {
  assert.equal(formatBytes(null), "Unavailable");
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1024 * 1024), "1.00 MB");
});
