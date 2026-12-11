from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import Device, InstalledModel, MetricSample, ModelRecord, User
from app.schemas import (
    DeviceHeartbeatRequest,
    DeviceRegisterRequest,
    DeviceResponse,
    DeviceUpdateRequest,
    InstalledModelAttachRequest,
    InstalledModelResponse,
)

router = APIRouter(prefix="/devices", tags=["devices"])


@router.post("/register", response_model=DeviceResponse, status_code=status.HTTP_201_CREATED)
def register_device(
    payload: DeviceRegisterRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = Device(
        user_id=current_user.id,
        device_name=payload.device_name,
        manufacturer=payload.manufacturer,
        model=payload.model,
        android_version=payload.android_version,
        architecture=payload.architecture,
        capabilities=payload.capabilities,
    )
    db.add(device)
    db.commit()
    db.refresh(device)
    return device


@router.get("", response_model=list[DeviceResponse])
def list_devices(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Device)
        .options(selectinload(Device.installed_models))
        .where(Device.user_id == current_user.id)
        .order_by(Device.last_seen.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(db.scalars(stmt).all())


@router.get("/{device_id}", response_model=DeviceResponse)
def get_device(
    device_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Device)
        .options(selectinload(Device.installed_models))
        .where(Device.id == device_id, Device.user_id == current_user.id)
    )
    device = db.scalar(stmt)
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")
    return device


@router.patch("/{device_id}", response_model=DeviceResponse)
def update_device(
    device_id: str,
    payload: DeviceUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = db.scalar(select(Device).where(Device.id == device_id, Device.user_id == current_user.id))
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(device, field, value)
    device.last_seen = datetime.now(timezone.utc)
    db.commit()
    db.refresh(device)
    return device


@router.post("/{device_id}/heartbeat", response_model=DeviceResponse)
def device_heartbeat(
    device_id: str,
    payload: DeviceHeartbeatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = db.scalar(select(Device).where(Device.id == device_id, Device.user_id == current_user.id))
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")

    now = datetime.now(timezone.utc)
    device.last_seen = now
    if payload.capabilities is not None:
        merged = dict(device.capabilities or {})
        merged.update(payload.capabilities)
        device.capabilities = merged

    samples: list[MetricSample] = []
    if payload.battery_level is not None:
        samples.append(
            MetricSample(
                device_id=device.id,
                metric_name="battery_level",
                metric_value=payload.battery_level,
                unit="percent",
                source="system_reported",
                recorded_at=now,
            )
        )
    if payload.memory_used_bytes is not None:
        samples.append(
            MetricSample(
                device_id=device.id,
                metric_name="js_heap_used",
                metric_value=float(payload.memory_used_bytes),
                unit="bytes",
                source="system_reported",
                recorded_at=now,
            )
        )
    if payload.available_storage_bytes is not None:
        samples.append(
            MetricSample(
                device_id=device.id,
                metric_name="storage_available",
                metric_value=float(payload.available_storage_bytes),
                unit="bytes",
                source="system_reported",
                recorded_at=now,
            )
        )
    if samples:
        db.add_all(samples)

    db.commit()
    db.refresh(device)
    return device


@router.post("/{device_id}/models", response_model=InstalledModelResponse, status_code=status.HTTP_201_CREATED)
def attach_installed_model(
    device_id: str,
    payload: InstalledModelAttachRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = db.scalar(select(Device).where(Device.id == device_id, Device.user_id == current_user.id))
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")
    model = db.scalar(select(ModelRecord).where(ModelRecord.id == payload.model_id, ModelRecord.user_id == current_user.id))
    if not model:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found")

    existing = db.scalar(
        select(InstalledModel).where(
            InstalledModel.device_id == device_id, InstalledModel.model_id == payload.model_id
        )
    )
    if existing:
        existing.runtime = payload.runtime
        existing.installation_status = payload.installation_status
        db.commit()
        db.refresh(existing)
        return existing

    installed = InstalledModel(
        device_id=device_id,
        model_id=payload.model_id,
        runtime=payload.runtime,
        installation_status=payload.installation_status,
    )
    db.add(installed)
    db.commit()
    db.refresh(installed)
    return installed
