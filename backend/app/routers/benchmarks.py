from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.auth import get_current_user
from app.database import get_db
from app.models import Benchmark, Experiment, User
from app.schemas import (
    BenchmarkCompareItem,
    BenchmarkCompareRequest,
    BenchmarkCompareResponse,
    BenchmarkCreateRequest,
    BenchmarkResponse,
)

router = APIRouter(prefix="/benchmarks", tags=["benchmarks"])


@router.post("", response_model=BenchmarkResponse, status_code=status.HTTP_201_CREATED)
def create_benchmark(
    payload: BenchmarkCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    exp = db.scalar(
        select(Experiment).where(Experiment.id == payload.experiment_id, Experiment.user_id == current_user.id)
    )
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")

    if payload.client_local_id:
        existing = db.scalar(
            select(Benchmark).where(
                Benchmark.experiment_id == payload.experiment_id,
                Benchmark.client_local_id == payload.client_local_id,
            )
        )
        if existing:
            return existing

    record = Benchmark(
        experiment_id=payload.experiment_id,
        client_local_id=payload.client_local_id,
        mean_latency_ms=payload.mean_latency_ms,
        median_latency_ms=payload.median_latency_ms,
        p90_latency_ms=payload.p90_latency_ms,
        p95_latency_ms=payload.p95_latency_ms,
        min_latency_ms=payload.min_latency_ms,
        max_latency_ms=payload.max_latency_ms,
        throughput=payload.throughput,
        model_load_time_ms=payload.model_load_time_ms,
        memory_usage_bytes=payload.memory_usage_bytes,
        battery_start=payload.battery_start,
        battery_end=payload.battery_end,
        thermal_status=payload.thermal_status,
        execution_backend=payload.execution_backend,
        input_resolution=payload.input_resolution,
        warmup_iterations=payload.warmup_iterations,
        measured_iterations=payload.measured_iterations,
        accuracy_metrics=payload.accuracy_metrics,
        reproducibility=payload.reproducibility,
        raw_latencies_ms=payload.raw_latencies_ms,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.get("", response_model=list[BenchmarkResponse])
def list_benchmarks(
    experiment_id: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Benchmark)
        .join(Experiment, Benchmark.experiment_id == Experiment.id)
        .where(Experiment.user_id == current_user.id)
    )
    if experiment_id:
        stmt = stmt.where(Benchmark.experiment_id == experiment_id)
    stmt = stmt.order_by(Benchmark.created_at.desc()).limit(limit).offset(offset)
    return list(db.scalars(stmt).all())


@router.get("/{benchmark_id}", response_model=BenchmarkResponse)
def get_benchmark(
    benchmark_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Benchmark)
        .join(Experiment, Benchmark.experiment_id == Experiment.id)
        .where(Benchmark.id == benchmark_id, Experiment.user_id == current_user.id)
    )
    record = db.scalar(stmt)
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Benchmark not found")
    return record


@router.post("/compare", response_model=BenchmarkCompareResponse)
def compare_benchmarks(
    payload: BenchmarkCompareRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Benchmark)
        .options(
            joinedload(Benchmark.experiment).joinedload(Experiment.device),
            joinedload(Benchmark.experiment).joinedload(Experiment.model),
        )
        .join(Experiment, Benchmark.experiment_id == Experiment.id)
        .where(Benchmark.id.in_(payload.benchmark_ids), Experiment.user_id == current_user.id)
    )
    records = list(db.scalars(stmt).unique().all())
    if len(records) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least two accessible benchmark records are required for comparison",
        )

    items: list[BenchmarkCompareItem] = []
    device_ids = set()
    resolutions = set()
    backends = set()
    iterations_set = set()

    for b in records:
        exp = b.experiment
        device_ids.add(exp.device_id)
        resolutions.add(b.input_resolution)
        backends.add(b.execution_backend)
        iterations_set.add(b.measured_iterations)
        items.append(
            BenchmarkCompareItem(
                benchmark=BenchmarkResponse.model_validate(b),
                experiment_name=exp.name,
                device_name=exp.device.device_name if exp.device else "Unknown",
                device_model=exp.device.model if exp.device else "Unknown",
                model_name=exp.model.name if exp.model else "Unregistered Model",
                model_format=exp.model.format if exp.model else "unknown",
                model_size_bytes=exp.model.size_bytes if exp.model else 0,
                quantization=exp.model.quantization if exp.model else "unknown",
            )
        )

    warnings: list[str] = []
    if len(device_ids) > 1:
        warnings.append(
            "Selected benchmarks ran on different devices. Direct latency comparisons must account for hardware differences."
        )
    if len(resolutions) > 1:
        warnings.append(
            f"Input resolutions differ across runs ({', '.join(sorted(resolutions))})."
        )
    if len(backends) > 1:
        warnings.append(
            f"Execution backends differ across runs ({', '.join(sorted(backends))})."
        )
    if len(iterations_set) > 1:
        warnings.append("Measured iteration counts differ across selected runs.")

    fastest = min(items, key=lambda x: x.benchmark.mean_latency_ms)
    highest_tp = max(items, key=lambda x: x.benchmark.throughput)

    return BenchmarkCompareResponse(
        items=items,
        warnings=warnings,
        fastest_mean_id=fastest.benchmark.id,
        highest_throughput_id=highest_tp.benchmark.id,
    )
