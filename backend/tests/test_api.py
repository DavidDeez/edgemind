from __future__ import annotations

import os
import tempfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

# Configure isolated SQLite test DB before importing app
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"

from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402

test_engine = create_engine(f"sqlite:///{_tmp_db.name}", connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture(autouse=True)
def reset_db():
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield


@pytest.fixture
def client():
    return TestClient(app)


def _register_and_auth(client: TestClient, email: str = "researcher@edgemind.dev") -> dict[str, str]:
    res = client.post("/api/v1/auth/register", json={"email": email, "password": "strongpassword123"})
    assert res.status_code == 201, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_check(client: TestClient):
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["inference_execution"] == "edge_device_only"


def test_auth_register_login_refresh_and_me(client: TestClient):
    reg = client.post("/api/v1/auth/register", json={"email": "alice@edgemind.dev", "password": "password123"})
    assert reg.status_code == 201
    tokens = reg.json()

    # Duplicate email fails
    dup = client.post("/api/v1/auth/register", json={"email": "alice@edgemind.dev", "password": "password123"})
    assert dup.status_code == 409

    # Login
    login = client.post("/api/v1/auth/login", json={"email": "alice@edgemind.dev", "password": "password123"})
    assert login.status_code == 200

    # Me
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == "alice@edgemind.dev"

    # Refresh
    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert ref.status_code == 200
    assert "access_token" in ref.json()


def test_full_edge_experiment_benchmark_compare_and_report_flow(client: TestClient):
    headers = _register_and_auth(client)

    # 1. Register device (Tecno Spark 40 browser profile)
    dev_res = client.post(
        "/api/v1/devices/register",
        headers=headers,
        json={
            "device_name": "Tecno Spark 40 (Chrome PWA)",
            "manufacturer": "TECNO",
            "model": "Spark 40",
            "android_version": "Android 14",
            "architecture": "arm64-v8a (WASM)",
            "capabilities": {"hardwareConcurrency": 8, "deviceMemoryGB": 8, "webgl": True, "webgpu": False},
        },
    )
    assert dev_res.status_code == 201
    device_id = dev_res.json()["id"]

    # Heartbeat with system-reported metrics
    hb = client.post(
        f"/api/v1/devices/{device_id}/heartbeat",
        headers=headers,
        json={"battery_level": 84.0, "memory_used_bytes": 42_000_000},
    )
    assert hb.status_code == 200

    # 2. Register two models
    m1 = client.post(
        "/api/v1/models",
        headers=headers,
        json={
            "name": "COCO-SSD Lite MobileNetV2",
            "description": "Lightweight object detection model",
            "format": "tfjs",
            "task": "object_detection",
            "size_bytes": 5_400_000,
            "checksum": "sha256-coco-ssd-lite-v2",
            "version": "2.2.3",
            "license": "Apache-2.0",
            "quantization": "uint8",
            "runtime": "tfjs-webgl",
        },
    ).json()

    m2 = client.post(
        "/api/v1/models",
        headers=headers,
        json={
            "name": "MobileNetV2 0.50",
            "description": "Compact image classifier",
            "format": "tfjs",
            "task": "image_classification",
            "size_bytes": 3_100_000,
            "checksum": "sha256-mobilenet-v2-050",
            "version": "2.1.1",
            "license": "Apache-2.0",
            "quantization": "fp16",
            "runtime": "tfjs-wasm",
        },
    ).json()

    # Attach installed model to device
    att = client.post(
        f"/api/v1/devices/{device_id}/models",
        headers=headers,
        json={"model_id": m1["id"], "runtime": "tfjs-webgl"},
    )
    assert att.status_code == 201

    # 3. Create experiments (verify idempotency via client_local_id)
    e1_payload = {
        "device_id": device_id,
        "model_id": m1["id"],
        "client_local_id": "local-exp-001",
        "name": "Spark 40 Detection 320x320",
        "configuration": {"input_resolution": "320x320", "warmup": 10, "iterations": 50},
        "status": "completed",
    }
    e1 = client.post("/api/v1/experiments", headers=headers, json=e1_payload)
    assert e1.status_code == 201
    e1_dup = client.post("/api/v1/experiments", headers=headers, json=e1_payload)
    assert e1_dup.status_code == 201
    assert e1.json()["id"] == e1_dup.json()["id"]

    e2 = client.post(
        "/api/v1/experiments",
        headers=headers,
        json={
            "device_id": device_id,
            "model_id": m2["id"],
            "client_local_id": "local-exp-002",
            "name": "Spark 40 Classification 224x224",
            "configuration": {"input_resolution": "224x224", "warmup": 10, "iterations": 50},
            "status": "completed",
        },
    ).json()

    # 4. Submit benchmarks
    b1 = client.post(
        "/api/v1/benchmarks",
        headers=headers,
        json={
            "experiment_id": e1.json()["id"],
            "client_local_id": "local-bench-001",
            "mean_latency_ms": 64.2,
            "median_latency_ms": 62.1,
            "p90_latency_ms": 74.5,
            "p95_latency_ms": 79.8,
            "min_latency_ms": 55.0,
            "max_latency_ms": 88.3,
            "throughput": 15.58,
            "model_load_time_ms": 420.5,
            "memory_usage_bytes": 68_000_000,
            "battery_start": 85.0,
            "battery_end": 84.0,
            "thermal_status": "Unavailable",
            "execution_backend": "tfjs-webgl",
            "input_resolution": "320x320",
            "warmup_iterations": 10,
            "measured_iterations": 50,
            "raw_latencies_ms": [60.0, 62.1, 64.2, 79.8],
        },
    ).json()

    b2 = client.post(
        "/api/v1/benchmarks",
        headers=headers,
        json={
            "experiment_id": e2["id"],
            "client_local_id": "local-bench-002",
            "mean_latency_ms": 38.4,
            "median_latency_ms": 37.9,
            "p90_latency_ms": 43.2,
            "p95_latency_ms": 46.1,
            "min_latency_ms": 33.1,
            "max_latency_ms": 51.0,
            "throughput": 26.04,
            "execution_backend": "tfjs-wasm",
            "input_resolution": "224x224",
            "warmup_iterations": 10,
            "measured_iterations": 50,
        },
    ).json()

    # 5. Compare benchmarks
    cmp = client.post(
        "/api/v1/benchmarks/compare",
        headers=headers,
        json={"benchmark_ids": [b1["id"], b2["id"]]},
    )
    assert cmp.status_code == 200
    cmp_data = cmp.json()
    assert cmp_data["fastest_mean_id"] == b2["id"]
    assert cmp_data["highest_throughput_id"] == b2["id"]
    assert len(cmp_data["warnings"]) >= 2  # resolution & backend differ

    # 6. Metrics batch & analytics overview
    m_res = client.post(
        "/api/v1/metrics/batch",
        headers=headers,
        json={
            "samples": [
                {
                    "device_id": device_id,
                    "experiment_id": e1.json()["id"],
                    "metric_name": "inference_latency",
                    "metric_value": 64.2,
                    "unit": "ms",
                    "source": "directly_measured",
                }
            ]
        },
    )
    assert m_res.status_code == 201

    ov = client.get("/api/v1/analytics/overview", headers=headers)
    assert ov.status_code == 200
    ov_data = ov.json()
    assert ov_data["registered_devices"] == 1
    assert ov_data["total_models"] == 2
    assert ov_data["total_experiments"] == 2
    assert ov_data["total_inference_runs"] == 100

    # 7. Generate report
    rep = client.post(
        "/api/v1/reports/generate",
        headers=headers,
        json={"experiment_id": e1.json()["id"], "report_type": "json"},
    )
    assert rep.status_code == 201
    rep_data = rep.json()
    assert rep_data["content"]["benchmarks"][0]["statistics"]["mean_latency_ms"]["source"] == "directly_measured"


def test_user_isolation_authorization(client: TestClient):
    h1 = _register_and_auth(client, "user1@edgemind.dev")
    h2 = _register_and_auth(client, "user2@edgemind.dev")

    dev = client.post("/api/v1/devices/register", headers=h1, json={"device_name": "Private Phone"}).json()
    res = client.get(f"/api/v1/devices/{dev['id']}", headers=h2)
    assert res.status_code == 404
