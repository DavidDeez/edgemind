from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# --- Auth ---

class UserRegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshTokenRequest(BaseModel):
    refresh_token: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    email: str
    created_at: datetime


class AuthTokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserResponse


# --- Devices ---

class DeviceRegisterRequest(BaseModel):
    device_name: str = Field(min_length=1, max_length=160)
    manufacturer: str = Field(default="Unknown", max_length=120)
    model: str = Field(default="Unknown", max_length=160)
    android_version: str = Field(default="Unavailable", max_length=120)
    architecture: str = Field(default="Unavailable", max_length=80)
    capabilities: dict[str, Any] = Field(default_factory=dict)


class DeviceUpdateRequest(BaseModel):
    device_name: str | None = Field(default=None, min_length=1, max_length=160)
    manufacturer: str | None = Field(default=None, max_length=120)
    model: str | None = Field(default=None, max_length=160)
    android_version: str | None = Field(default=None, max_length=120)
    architecture: str | None = Field(default=None, max_length=80)
    capabilities: dict[str, Any] | None = None


class DeviceHeartbeatRequest(BaseModel):
    capabilities: dict[str, Any] | None = None
    battery_level: float | None = Field(default=None, ge=0.0, le=100.0)
    thermal_status: str | None = Field(default=None, max_length=64)
    memory_used_bytes: int | None = Field(default=None, ge=0)
    available_storage_bytes: int | None = Field(default=None, ge=0)


class InstalledModelAttachRequest(BaseModel):
    model_id: str
    runtime: str = Field(min_length=1, max_length=64)
    installation_status: str = Field(default="installed", max_length=40)


class InstalledModelResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    device_id: str
    model_id: str
    installed_at: datetime
    runtime: str
    installation_status: str


class DeviceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    device_name: str
    manufacturer: str
    model: str
    android_version: str
    architecture: str
    capabilities: dict[str, Any]
    registration_date: datetime
    last_seen: datetime
    installed_models: list[InstalledModelResponse] = Field(default_factory=list)


# --- Models ---

class ModelCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=2000)
    format: str = Field(min_length=1, max_length=40)
    task: str = Field(min_length=1, max_length=80)
    size_bytes: int = Field(default=0, ge=0)
    checksum: str = Field(default="unavailable", max_length=128)
    version: str = Field(default="1.0.0", max_length=64)
    license: str = Field(default="Unknown", max_length=120)
    source_url: str = Field(default="", max_length=512)
    quantization: str = Field(default="unknown", max_length=64)
    runtime: str = Field(default="tfjs", max_length=64)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ModelResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)
    id: str
    user_id: str
    name: str
    description: str
    format: str
    task: str
    size_bytes: int
    checksum: str
    version: str
    license: str
    source_url: str
    quantization: str
    runtime: str
    metadata: dict[str, Any] = Field(validation_alias="metadata_json")
    created_at: datetime


# --- Experiments ---

class ExperimentCreateRequest(BaseModel):
    device_id: str
    model_id: str | None = None
    client_local_id: str | None = Field(default=None, max_length=128)
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    configuration: dict[str, Any] = Field(default_factory=dict)
    status: str = Field(default="completed", max_length=40)
    started_at: datetime | None = None
    completed_at: datetime | None = None


class ExperimentUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    configuration: dict[str, Any] | None = None
    status: str | None = Field(default=None, max_length=40)
    completed_at: datetime | None = None


class BenchmarkCreateRequest(BaseModel):
    experiment_id: str
    client_local_id: str | None = Field(default=None, max_length=128)
    mean_latency_ms: float = Field(gt=0)
    median_latency_ms: float = Field(gt=0)
    p90_latency_ms: float = Field(gt=0)
    p95_latency_ms: float = Field(gt=0)
    min_latency_ms: float = Field(gt=0)
    max_latency_ms: float = Field(gt=0)
    throughput: float = Field(ge=0)
    model_load_time_ms: float | None = Field(default=None, ge=0)
    memory_usage_bytes: int | None = Field(default=None, ge=0)
    battery_start: float | None = Field(default=None, ge=0, le=100)
    battery_end: float | None = Field(default=None, ge=0, le=100)
    thermal_status: str = Field(default="Unavailable", max_length=64)
    execution_backend: str = Field(default="wasm-cpu", max_length=80)
    input_resolution: str = Field(default="320x320", max_length=64)
    warmup_iterations: int = Field(default=10, ge=0)
    measured_iterations: int = Field(ge=1)
    accuracy_metrics: dict[str, Any] | None = None
    reproducibility: dict[str, Any] = Field(default_factory=dict)
    raw_latencies_ms: list[float] = Field(default_factory=list)


class BenchmarkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    experiment_id: str
    client_local_id: str | None
    mean_latency_ms: float
    median_latency_ms: float
    p90_latency_ms: float
    p95_latency_ms: float
    min_latency_ms: float
    max_latency_ms: float
    throughput: float
    model_load_time_ms: float | None
    memory_usage_bytes: int | None
    battery_start: float | None
    battery_end: float | None
    thermal_status: str
    execution_backend: str
    input_resolution: str
    warmup_iterations: int
    measured_iterations: int
    accuracy_metrics: dict[str, Any] | None
    reproducibility: dict[str, Any]
    raw_latencies_ms: list[float]
    created_at: datetime


class ExperimentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    device_id: str
    model_id: str | None
    client_local_id: str | None
    name: str
    description: str
    configuration: dict[str, Any]
    status: str
    started_at: datetime
    completed_at: datetime | None
    benchmarks: list[BenchmarkResponse] = Field(default_factory=list)


class BenchmarkCompareRequest(BaseModel):
    benchmark_ids: list[str] = Field(min_length=2, max_length=12)


class BenchmarkCompareItem(BaseModel):
    benchmark: BenchmarkResponse
    experiment_name: str
    device_name: str
    device_model: str
    model_name: str
    model_format: str
    model_size_bytes: int
    quantization: str


class BenchmarkCompareResponse(BaseModel):
    items: list[BenchmarkCompareItem]
    warnings: list[str]
    fastest_mean_id: str
    highest_throughput_id: str


# --- Metrics ---

class MetricSampleIn(BaseModel):
    device_id: str
    experiment_id: str | None = None
    metric_name: str = Field(min_length=1, max_length=120)
    metric_value: float
    unit: str = Field(min_length=1, max_length=40)
    source: str = Field(pattern="^(directly_measured|system_reported|derived_estimate)$")
    recorded_at: datetime | None = None


class MetricBatchRequest(BaseModel):
    samples: list[MetricSampleIn] = Field(min_length=1, max_length=1000)


class MetricSampleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    device_id: str
    experiment_id: str | None
    metric_name: str
    metric_value: float
    unit: str
    source: str
    recorded_at: datetime


# --- Reports ---

class ReportGenerateRequest(BaseModel):
    experiment_id: str
    report_type: str = Field(default="json", pattern="^(json|pdf_ready)$")


class ReportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    experiment_id: str
    title: str
    report_type: str
    content: dict[str, Any]
    generated_at: datetime


# --- Analytics Overview ---

class AnalyticsOverviewResponse(BaseModel):
    registered_devices: int
    total_models: int
    total_experiments: int
    total_benchmarks: int
    total_inference_runs: int
    average_mean_latency_ms: float | None
    model_distribution_by_task: dict[str, int]
    recent_experiments: list[ExperimentResponse]
    recent_devices: list[DeviceResponse]
