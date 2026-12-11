from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import Benchmark, Device, Experiment, MetricSample, ModelRecord, User
from app.schemas import (
    AnalyticsOverviewResponse,
    DeviceResponse,
    ExperimentResponse,
    MetricBatchRequest,
    MetricSampleResponse,
)

router = APIRouter(tags=["metrics"])


@router.post("/metrics/batch", response_model=list[MetricSampleResponse], status_code=status.HTTP_201_CREATED)
def ingest_metrics_batch(
    payload: MetricBatchRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device_ids = {s.device_id for s in payload.samples}
    owned_devices = set(
        db.scalars(select(Device.id).where(Device.id.in_(device_ids), Device.user_id == current_user.id)).all()
    )
    if owned_devices != device_ids:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="One or more devices not found")

    exp_ids = {s.experiment_id for s in payload.samples if s.experiment_id is not None}
    if exp_ids:
        owned_exps = set(
            db.scalars(
                select(Experiment.id).where(Experiment.id.in_(exp_ids), Experiment.user_id == current_user.id)
            ).all()
        )
        if owned_exps != exp_ids:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="One or more experiments not found")

    now = datetime.now(timezone.utc)
    records = [
        MetricSample(
            device_id=s.device_id,
            experiment_id=s.experiment_id,
            metric_name=s.metric_name,
            metric_value=s.metric_value,
            unit=s.unit,
            source=s.source,
            recorded_at=s.recorded_at or now,
        )
        for s in payload.samples
    ]
    db.add_all(records)
    db.commit()
    for r in records:
        db.refresh(r)
    return records


@router.get("/metrics/device/{device_id}", response_model=list[MetricSampleResponse])
def get_device_metrics(
    device_id: str,
    metric_name: str | None = None,
    limit: int = Query(default=200, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = db.scalar(select(Device).where(Device.id == device_id, Device.user_id == current_user.id))
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")

    stmt = select(MetricSample).where(MetricSample.device_id == device_id)
    if metric_name:
        stmt = stmt.where(MetricSample.metric_name == metric_name)
    stmt = stmt.order_by(MetricSample.recorded_at.desc()).limit(limit)
    return list(db.scalars(stmt).all())


@router.get("/metrics/experiment/{experiment_id}", response_model=list[MetricSampleResponse])
def get_experiment_metrics(
    experiment_id: str,
    limit: int = Query(default=500, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    exp = db.scalar(select(Experiment).where(Experiment.id == experiment_id, Experiment.user_id == current_user.id))
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")

    stmt = (
        select(MetricSample)
        .where(MetricSample.experiment_id == experiment_id)
        .order_by(MetricSample.recorded_at.asc())
        .limit(limit)
    )
    return list(db.scalars(stmt).all())


@router.get("/analytics/overview", response_model=AnalyticsOverviewResponse)
def analytics_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    registered_devices = db.scalar(select(func.count(Device.id)).where(Device.user_id == current_user.id)) or 0
    total_models = db.scalar(select(func.count(ModelRecord.id)).where(ModelRecord.user_id == current_user.id)) or 0
    total_experiments = db.scalar(select(func.count(Experiment.id)).where(Experiment.user_id == current_user.id)) or 0

    bench_agg = db.execute(
        select(
            func.count(Benchmark.id),
            func.coalesce(func.sum(Benchmark.measured_iterations), 0),
            func.avg(Benchmark.mean_latency_ms),
        )
        .join(Experiment, Benchmark.experiment_id == Experiment.id)
        .where(Experiment.user_id == current_user.id)
    ).one()

    total_benchmarks = int(bench_agg[0] or 0)
    total_inference_runs = int(bench_agg[1] or 0)
    avg_latency = float(bench_agg[2]) if bench_agg[2] is not None else None

    task_rows = db.execute(
        select(ModelRecord.task, func.count(ModelRecord.id))
        .where(ModelRecord.user_id == current_user.id)
        .group_by(ModelRecord.task)
    ).all()
    model_distribution = {str(task): int(cnt) for task, cnt in task_rows}

    recent_exps = list(
        db.scalars(
            select(Experiment)
            .options(selectinload(Experiment.benchmarks))
            .where(Experiment.user_id == current_user.id)
            .order_by(Experiment.started_at.desc())
            .limit(8)
        ).all()
    )
    recent_devs = list(
        db.scalars(
            select(Device)
            .options(selectinload(Device.installed_models))
            .where(Device.user_id == current_user.id)
            .order_by(Device.last_seen.desc())
            .limit(8)
        ).all()
    )

    return AnalyticsOverviewResponse(
        registered_devices=int(registered_devices),
        total_models=int(total_models),
        total_experiments=int(total_experiments),
        total_benchmarks=total_benchmarks,
        total_inference_runs=total_inference_runs,
        average_mean_latency_ms=round(avg_latency, 3) if avg_latency is not None else None,
        model_distribution_by_task=model_distribution,
        recent_experiments=[ExperimentResponse.model_validate(e) for e in recent_exps],
        recent_devices=[DeviceResponse.model_validate(d) for d in recent_devs],
    )
