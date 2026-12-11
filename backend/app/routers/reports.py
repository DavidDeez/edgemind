from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import Experiment, MetricSample, Report, User
from app.schemas import ReportGenerateRequest, ReportResponse

router = APIRouter(prefix="/reports", tags=["reports"])


@router.post("/generate", response_model=ReportResponse, status_code=status.HTTP_201_CREATED)
def generate_report(
    payload: ReportGenerateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Experiment)
        .options(
            joinedload(Experiment.device),
            joinedload(Experiment.model),
            selectinload(Experiment.benchmarks),
        )
        .where(Experiment.id == payload.experiment_id, Experiment.user_id == current_user.id)
    )
    exp = db.scalar(stmt)
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")

    metrics = list(
        db.scalars(
            select(MetricSample)
            .where(MetricSample.experiment_id == exp.id)
            .order_by(MetricSample.recorded_at.asc())
            .limit(500)
        ).all()
    )

    benchmarks_payload = []
    for b in exp.benchmarks:
        benchmarks_payload.append(
            {
                "benchmark_id": b.id,
                "execution_backend": b.execution_backend,
                "input_resolution": b.input_resolution,
                "warmup_iterations": b.warmup_iterations,
                "measured_iterations": b.measured_iterations,
                "statistics": {
                    "mean_latency_ms": {"value": b.mean_latency_ms, "source": "directly_measured"},
                    "median_latency_ms": {"value": b.median_latency_ms, "source": "directly_measured"},
                    "p90_latency_ms": {"value": b.p90_latency_ms, "source": "directly_measured"},
                    "p95_latency_ms": {"value": b.p95_latency_ms, "source": "directly_measured"},
                    "min_latency_ms": {"value": b.min_latency_ms, "source": "directly_measured"},
                    "max_latency_ms": {"value": b.max_latency_ms, "source": "directly_measured"},
                    "throughput_fps": {"value": b.throughput, "source": "derived_estimate"},
                    "model_load_time_ms": {
                        "value": b.model_load_time_ms,
                        "source": "directly_measured" if b.model_load_time_ms is not None else "unavailable",
                    },
                    "memory_usage_bytes": {
                        "value": b.memory_usage_bytes,
                        "source": "system_reported" if b.memory_usage_bytes is not None else "unavailable",
                    },
                    "battery_start_pct": {
                        "value": b.battery_start,
                        "source": "system_reported" if b.battery_start is not None else "unavailable",
                    },
                    "battery_end_pct": {
                        "value": b.battery_end,
                        "source": "system_reported" if b.battery_end is not None else "unavailable",
                    },
                    "thermal_status": {
                        "value": b.thermal_status,
                        "source": "system_reported" if b.thermal_status != "Unavailable" else "unavailable",
                    },
                },
                "accuracy_metrics": b.accuracy_metrics,
                "reproducibility": b.reproducibility,
                "recorded_at": b.created_at.isoformat(),
            }
        )

    content = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "execution_location_attestation": "All inference timings in this report were submitted by the client edge device. The EdgeMind backend performs zero ML inference.",
        "experiment": {
            "id": exp.id,
            "name": exp.name,
            "description": exp.description,
            "status": exp.status,
            "configuration": exp.configuration,
            "started_at": exp.started_at.isoformat(),
            "completed_at": exp.completed_at.isoformat() if exp.completed_at else None,
        },
        "device": {
            "id": exp.device.id,
            "device_name": exp.device.device_name,
            "manufacturer": exp.device.manufacturer,
            "model": exp.device.model,
            "os_version": exp.device.android_version,
            "architecture": exp.device.architecture,
            "capabilities": exp.device.capabilities,
        }
        if exp.device
        else None,
        "model": {
            "id": exp.model.id,
            "name": exp.model.name,
            "format": exp.model.format,
            "task": exp.model.task,
            "version": exp.model.version,
            "quantization": exp.model.quantization,
            "runtime": exp.model.runtime,
            "size_bytes": exp.model.size_bytes,
            "checksum": exp.model.checksum,
            "license": exp.model.license,
            "source_url": exp.model.source_url,
        }
        if exp.model
        else None,
        "benchmarks": benchmarks_payload,
        "metric_samples": [
            {
                "metric_name": m.metric_name,
                "value": m.metric_value,
                "unit": m.unit,
                "source": m.source,
                "recorded_at": m.recorded_at.isoformat(),
            }
            for m in metrics
        ],
        "limitations": [
            "Browser-based heap memory (performance.memory) is Chrome/Chromium-specific and reflects JS heap rather than total native WASM/GPU VRAM.",
            "Battery percentage deltas reflect coarse OS battery reporting and must not be interpreted as direct joule energy measurements.",
            "Thermal throttling status depends on browser/OS exposure; when unavailable, sustained latency drift is a practical proxy.",
        ],
    }

    report = Report(
        user_id=current_user.id,
        experiment_id=exp.id,
        title=f"EdgeMind Report — {exp.name}",
        report_type=payload.report_type,
        content=content,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return report


@router.get("", response_model=list[ReportResponse])
def list_reports(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Report)
        .where(Report.user_id == current_user.id)
        .order_by(Report.generated_at.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(db.scalars(stmt).all())


@router.get("/{report_id}", response_model=ReportResponse)
def get_report(
    report_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = db.scalar(select(Report).where(Report.id == report_id, Report.user_id == current_user.id))
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found")
    return report
