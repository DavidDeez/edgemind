from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import Device, Experiment, ModelRecord, User
from app.schemas import ExperimentCreateRequest, ExperimentResponse, ExperimentUpdateRequest

router = APIRouter(prefix="/experiments", tags=["experiments"])


@router.post("", response_model=ExperimentResponse, status_code=status.HTTP_201_CREATED)
def create_experiment(
    payload: ExperimentCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = db.scalar(select(Device).where(Device.id == payload.device_id, Device.user_id == current_user.id))
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")

    if payload.model_id is not None:
        model = db.scalar(
            select(ModelRecord).where(ModelRecord.id == payload.model_id, ModelRecord.user_id == current_user.id)
        )
        if not model:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found")

    if payload.client_local_id:
        existing = db.scalar(
            select(Experiment)
            .options(selectinload(Experiment.benchmarks))
            .where(
                Experiment.user_id == current_user.id,
                Experiment.client_local_id == payload.client_local_id,
            )
        )
        if existing:
            return existing

    exp = Experiment(
        user_id=current_user.id,
        device_id=payload.device_id,
        model_id=payload.model_id,
        client_local_id=payload.client_local_id,
        name=payload.name,
        description=payload.description,
        configuration=payload.configuration,
        status=payload.status,
        started_at=payload.started_at or datetime.now(timezone.utc),
        completed_at=payload.completed_at,
    )
    db.add(exp)
    db.commit()
    db.refresh(exp)
    return exp


@router.get("", response_model=list[ExperimentResponse])
def list_experiments(
    device_id: str | None = None,
    model_id: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    q: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Experiment)
        .options(selectinload(Experiment.benchmarks))
        .where(Experiment.user_id == current_user.id)
    )
    if device_id:
        stmt = stmt.where(Experiment.device_id == device_id)
    if model_id:
        stmt = stmt.where(Experiment.model_id == model_id)
    if status_filter:
        stmt = stmt.where(Experiment.status == status_filter)
    if q:
        stmt = stmt.where(Experiment.name.ilike(f"%{q}%"))
    stmt = stmt.order_by(Experiment.started_at.desc()).limit(limit).offset(offset)
    return list(db.scalars(stmt).all())


@router.get("/{experiment_id}", response_model=ExperimentResponse)
def get_experiment(
    experiment_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Experiment)
        .options(selectinload(Experiment.benchmarks))
        .where(Experiment.id == experiment_id, Experiment.user_id == current_user.id)
    )
    exp = db.scalar(stmt)
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")
    return exp


@router.patch("/{experiment_id}", response_model=ExperimentResponse)
def update_experiment(
    experiment_id: str,
    payload: ExperimentUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    exp = db.scalar(select(Experiment).where(Experiment.id == experiment_id, Experiment.user_id == current_user.id))
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(exp, field, value)
    db.commit()
    db.refresh(exp)
    return exp


@router.delete("/{experiment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_experiment(
    experiment_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    exp = db.scalar(select(Experiment).where(Experiment.id == experiment_id, Experiment.user_id == current_user.id))
    if not exp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment not found")
    db.delete(exp)
    db.commit()
    return None
