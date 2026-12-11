# EdgeMind — Full-Stack Edge AI Web Platform (PWA)

**Intelligence at the Edge.**

EdgeMind is an Edge AI deployment, on-device inference, benchmarking, sensor intelligence, and performance observatory web application.

**Core architectural invariant:** All machine-learning inference executes **locally on your device** (your Tecno Spark 40 smartphone browser or desktop browser) using **TensorFlow.js** (WebGL / CPU fallback) and **ONNX Runtime Web** (WebGL / WASM CPU fallback). The FastAPI backend coordinates device registration, experiment metadata, benchmark synchronization, analytics, and reports — it never performs inference on behalf of the device.

---

## Repository Structure

```text
edgemind/
├── backend/              # FastAPI + SQLAlchemy (SQLite default, Postgres portable) + Alembic + JWT + pytest
├── web/                  # Next.js 14 PWA + TypeScript + Tailwind + TF.js + ONNX Runtime Web + IndexedDB
├── notebooks/            # Jupyter notebook template for benchmark statistical analysis
├── docs/                 # Architecture & methodology documentation
├── docker-compose.yml    # Optional container setup
└── .env.example          # Environment variable template
```

---

## Quick Start (Local Development)

### 1. Start the FastAPI Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

- Health check: `http://localhost:8000/api/v1/health`
- Interactive OpenAPI docs: `http://localhost:8000/docs`

### 2. Start the Next.js Web App (PWA)

```powershell
cd web
npm install
npm run dev
```

- Open `http://localhost:3000`

---

## Testing on Your Physical Tecno Spark 40 Over Wi-Fi

1. Connect your PC and your **Tecno Spark 40** to the **same Wi-Fi network**.
2. Find your PC's LAN IPv4 address on Windows:
   ```powershell
   ipconfig
   ```
   Look for your Wi-Fi adapter's IPv4 address (for example, `192.168.1.42`).
3. Ensure both servers bind to `0.0.0.0` (the default in the commands above) and allow ports `3000` and `8000` in Windows Defender Firewall.
4. On your Tecno Spark 40 in **Chrome**:
   - Open `http://<YOUR_LAN_IP>:3000`
   - Go to **Settings** and set **FastAPI backend base URL** to `http://<YOUR_LAN_IP>:8000/api/v1` (never `localhost`, because `localhost` on the phone refers to the phone itself).
   - Tap Chrome's menu → **Add to Home screen** to install EdgeMind as a standalone PWA.

> **Important browser security note for Camera & IMU Sensors on LAN HTTP:**
> Mobile Chrome restricts `getUserMedia` (camera) and `DeviceMotionEvent` (accelerometer/gyroscope) on non-HTTPS LAN origins (`http://192.168.x.x`). You have two free options:
> 1. **Chrome USB Port Forwarding (recommended for testing):** Connect your Tecno Spark 40 via USB with USB Debugging enabled, open `chrome://inspect/#devices` on your PC, and forward port `3000` → `localhost:3000` and `8000` → `localhost:8000`. Then open `http://localhost:3000` on the phone — Chrome treats `localhost` as a secure context, unlocking full Camera + IMU access with zero certificates.
> 2. **Local HTTPS tunnel/cert:** Use `mkcert` or a local HTTPS reverse proxy if testing wirelessly with live camera.
> Uploading local images in Inference Studio and running synthetic/image benchmarks in Experiments work over plain HTTP without HTTPS.

---

## Running Tests

### Backend (pytest)
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### Frontend (unit tests & production build check)
```powershell
cd web
npm test
npm run build
```

---

## Honest Measurement & Platform Limitations

- **Zero fabricated metrics:** Every latency statistic (`mean`, `median`, `p90`, `p95`, `min`, `max`), FPS estimate, and accuracy score is computed from real local execution.
- **Unavailable browser APIs:** Standard web browsers do not expose Android thermal zone temperatures or native battery temperature. EdgeMind explicitly displays `"Unavailable"` rather than inventing values, and uses sustained latency drift as a practical thermal-throttling warning.
- **JS Heap vs VRAM:** `performance.memory` (Chromium) reports JS heap memory, not total native GPU/VRAM allocation.
