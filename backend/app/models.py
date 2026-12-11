from __future__ import annotations

import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    JSON,
    BigInteger,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    devices: Mapped[list[Device]] = relationship("Device", back_populates="user", cascade="all, delete-orphan")
    models: Mapped[list[ModelRecord]] = relationship("ModelRecord", back_populates="user", cascade="all, delete-orphan")
    experiments: Mapped[list[Experiment]] = relationship("Experiment", back_populates="user", cascade="all, delete-orphan")
    reports: Mapped[list[Report]] = relationship("Report", back_populates="user", cascade="all, delete-orphan")


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    device_name: Mapped[str] = mapped_column(String(160), nullable=False)
    manufacturer: Mapped[str] = mapped_column(String(120), default="Unknown", nullable=False)
    model: Mapped[str] = mapped_column(String(160), default="Unknown", nullable=False)
    android_version: Mapped[str] = mapped_column(String(120), default="Unavailable", nullable=False)
    architecture: Mapped[str] = mapped_column(String(80), default="Unavailable", nullable=False)
    capabilities: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    registration_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    user: Mapped[User] = relationship("User", back_populates="devices")
    installed_models: Mapped[list[InstalledModel]] = relationship("InstalledModel", back_populates="device", cascade="all, delete-orphan")
    experiments: Mapped[list[Experiment]] = relationship("Experiment", back_populates="device", cascade="all, delete-orphan")
    metrics: Mapped[list[MetricSample]] = relationship("MetricSample", back_populates="device", cascade="all, delete-orphan")


class ModelRecord(Base):
    __tablename__ = "models"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    format: Mapped[str] = mapped_column(String(40), nullable=False)  # tfjs | onnx | tflite
    task: Mapped[str] = mapped_column(String(80), nullable=False)    # object_detection | image_classification | custom
    size_bytes: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    checksum: Mapped[str] = mapped_column(String(128), default="unavailable", nullable=False)
    version: Mapped[str] = mapped_column(String(64), default="1.0.0", nullable=False)
    license: Mapped[str] = mapped_column(String(120), default="Unknown", nullable=False)
    source_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    quantization: Mapped[str] = mapped_column(String(64), default="unknown", nullable=False)
    runtime: Mapped[str] = mapped_column(String(64), default="tfjs", nullable=False)
    metadata_json: Mapped[dict] = mapped_column("metadata", JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    user: Mapped[User] = relationship("User", back_populates="models")
    installations: Mapped[list[InstalledModel]] = relationship("InstalledModel", back_populates="model", cascade="all, delete-orphan")
    experiments: Mapped[list[Experiment]] = relationship("Experiment", back_populates="model")


class InstalledModel(Base):
    __tablename__ = "installed_models"
    __table_args__ = (UniqueConstraint("device_id", "model_id", name="uq_device_model"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    model_id: Mapped[str] = mapped_column(String(36), ForeignKey("models.id", ondelete="CASCADE"), index=True, nullable=False)
    installed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    runtime: Mapped[str] = mapped_column(String(64), nullable=False)
    installation_status: Mapped[str] = mapped_column(String(40), default="installed", nullable=False)

    device: Mapped[Device] = relationship("Device", back_populates="installed_models")
    model: Mapped[ModelRecord] = relationship("ModelRecord", back_populates="installations")


class Experiment(Base):
    __tablename__ = "experiments"
    __table_args__ = (
        Index("ix_experiments_user_created", "user_id", "started_at"),
        UniqueConstraint("user_id", "client_local_id", name="uq_user_client_local_experiment"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    model_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("models.id", ondelete="SET NULL"), index=True, nullable=True)
    client_local_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    configuration: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="created", nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship("User", back_populates="experiments")
    device: Mapped[Device] = relationship("Device", back_populates="experiments")
    model: Mapped[ModelRecord | None] = relationship("ModelRecord", back_populates="experiments")
    benchmarks: Mapped[list[Benchmark]] = relationship("Benchmark", back_populates="experiment", cascade="all, delete-orphan")
    metrics: Mapped[list[MetricSample]] = relationship("MetricSample", back_populates="experiment", cascade="all, delete-orphan")
    reports: Mapped[list[Report]] = relationship("Report", back_populates="experiment", cascade="all, delete-orphan")


class Benchmark(Base):
    __tablename__ = "benchmarks"
    __table_args__ = (
        UniqueConstraint("experiment_id", "client_local_id", name="uq_experiment_client_local_benchmark"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    experiment_id: Mapped[str] = mapped_column(String(36), ForeignKey("experiments.id", ondelete="CASCADE"), index=True, nullable=False)
    client_local_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    mean_latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    median_latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    p90_latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    p95_latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    min_latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    max_latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    throughput: Mapped[float] = mapped_column(Float, nullable=False)
    model_load_time_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    memory_usage_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    battery_start: Mapped[float | None] = mapped_column(Float, nullable=True)
    battery_end: Mapped[float | None] = mapped_column(Float, nullable=True)
    thermal_status: Mapped[str] = mapped_column(String(64), default="Unavailable", nullable=False)
    execution_backend: Mapped[str] = mapped_column(String(80), default="wasm-cpu", nullable=False)
    input_resolution: Mapped[str] = mapped_column(String(64), default="320x320", nullable=False)
    warmup_iterations: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    measured_iterations: Mapped[int] = mapped_column(Integer, nullable=False)
    accuracy_metrics: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    reproducibility: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    raw_latencies_ms: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    experiment: Mapped[Experiment] = relationship("Experiment", back_populates="benchmarks")


class MetricSample(Base):
    __tablename__ = "metric_samples"
    __table_args__ = (
        Index("ix_metric_device_recorded", "device_id", "recorded_at"),
        Index("ix_metric_experiment_recorded", "experiment_id", "recorded_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id", ondelete="CASCADE"), nullable=False)
    experiment_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("experiments.id", ondelete="CASCADE"), nullable=True)
    metric_name: Mapped[str] = mapped_column(String(120), nullable=False)
    metric_value: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(40), nullable=False)
    source: Mapped[str] = mapped_column(String(64), nullable=False)  # directly_measured | system_reported | derived_estimate
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    device: Mapped[Device] = relationship("Device", back_populates="metrics")
    experiment: Mapped[Experiment | None] = relationship("Experiment", back_populates="metrics")


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    experiment_id: Mapped[str] = mapped_column(String(36), ForeignKey("experiments.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    report_type: Mapped[str] = mapped_column(String(32), default="json", nullable=False)
    content: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    user: Mapped[User] = relationship("User", back_populates="reports")
    experiment: Mapped[Experiment] = relationship("Experiment", back_populates="reports")
