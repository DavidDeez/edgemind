# EdgeMind Architecture

## 1. Edge-First Execution Model

EdgeMind separates **on-device ML execution** from **experiment coordination & analytics**:

1. **Edge Client (`web/` — Next.js PWA)**
   - Runs directly on the user's smartphone (Tecno Spark 40 in Chrome PWA) or desktop browser.
   - **Inference Engine (`src/lib/inference/`)**:
     - `TfjsModelAdapter`: Runs curated TensorFlow.js models (`COCO-SSD Lite MobileNetV2`, `COCO-SSD MobileNetV2`, `MobileNetV2 0.50`, `MobileNetV2 1.00`) on WebGL with automatic graceful fallback to CPU.
     - `OnnxModelAdapter`: Loads user-imported `.onnx` binaries stored in IndexedDB via `onnxruntime-web` (WebGL with WASM CPU fallback). Validates SHA-256 checksum and graph loadability on import.
   - **Benchmark Runner**: Strictly separates warm-up iterations (default 10) from measured iterations (default 50), recording per-iteration `performance.now()` timings and computing exact percentiles (P50, P90, P95).
   - **Offline-First Storage (`src/lib/storage.ts`)**: Persists models, `.onnx` binaries, experiments, benchmarks, and sensor datasets in IndexedDB so the app works 100% offline.

2. **Coordination Backend (`backend/` — FastAPI + SQLAlchemy)**
   - SQLite by default for zero-infrastructure local operation; portable to PostgreSQL via `DATABASE_URL` and Alembic migrations.
   - JWT authentication (`PBKDF2-SHA256` password hashing + access/refresh tokens).
   - Idempotent synchronization via `client_local_id` unique constraints on `experiments` and `benchmarks`, preventing duplicate records on network retries.
   - Per-IP sliding-window rate limiting and user-scoped authorization on all resources.

## 2. Privacy & Security

- Camera frames are drawn to an in-memory offscreen `<canvas>` for inference and immediately discarded; they are never transmitted to the backend.
- Accelerometer/gyroscope recordings require explicit user consent and stay in local IndexedDB unless exported as CSV by the user.
- Imported `.onnx` files are capped at 150 MB and validated with ONNX Runtime Web before registration.
