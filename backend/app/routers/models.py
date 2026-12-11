from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import ModelRecord, User
from app.schemas import ModelCreateRequest, ModelResponse

router = APIRouter(prefix="/models", tags=["models"])


@router.get("", response_model=list[ModelResponse])
def list_models(
    task: str | None = None,
    format: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(ModelRecord).where(ModelRecord.user_id == current_user.id)
    if task:
        stmt = stmt.where(ModelRecord.task == task)
    if format:
        stmt = stmt.where(ModelRecord.format == format)
    stmt = stmt.order_by(ModelRecord.created_at.desc()).limit(limit).offset(offset)
    return list(db.scalars(stmt).all())


@router.post("", response_model=ModelResponse, status_code=status.HTTP_201_CREATED)
def create_model(
    payload: ModelCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.checksum and payload.checksum != "unavailable":
        existing = db.scalar(
            select(ModelRecord).where(
                ModelRecord.user_id == current_user.id,
                ModelRecord.checksum == payload.checksum,
                ModelRecord.name == payload.name,
            )
        )
        if existing:
            return existing

    record = ModelRecord(
        user_id=current_user.id,
        name=payload.name,
        description=payload.description,
        format=payload.format,
        task=payload.task,
        size_bytes=payload.size_bytes,
        checksum=payload.checksum,
        version=payload.version,
        license=payload.license,
        source_url=payload.source_url,
        quantization=payload.quantization,
        runtime=payload.runtime,
        metadata_json=payload.metadata,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.get("/{model_id}", response_model=ModelResponse)
def get_model(
    model_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    record = db.scalar(select(ModelRecord).where(ModelRecord.id == model_id, ModelRecord.user_id == current_user.id))
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found")
    return record


@router.delete("/{model_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_model(
    model_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    record = db.scalar(select(ModelRecord).where(ModelRecord.id == model_id, ModelRecord.user_id == current_user.id))
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found")
    db.delete(record)
    db.commit()
    return None
