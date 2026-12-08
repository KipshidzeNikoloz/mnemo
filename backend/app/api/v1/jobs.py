"""Processing job listing and retry endpoints."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import (
    JobStage,
    JobStatus,
    Note,
    ProcessingJob,
    SpaceMember,
    SpaceRole,
    User,
)
from app.security.deps import get_current_user, get_note_access
from app.worker.runner import wake_worker

router = APIRouter(prefix="/jobs", tags=["jobs"])


def _actionable_notes(user: User):
    """Notes whose jobs the caller may act on (write/review access)."""
    owner_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == user.id, SpaceMember.role == SpaceRole.owner
    )
    editor_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == user.id, SpaceMember.role == SpaceRole.editor
    )
    return or_(
        and_(Note.space_id.is_(None), Note.author_id == user.id),
        Note.space_id.in_(owner_spaces),
        and_(Note.author_id == user.id, Note.space_id.in_(editor_spaces)),
    )


def job_to_dict(job: ProcessingJob) -> dict:
    return {
        "id": job.id,
        "note_id": job.note_id,
        "attachment_id": job.attachment_id,
        "stage": job.stage.value if isinstance(job.stage, JobStage) else job.stage,
        "status": job.status.value if isinstance(job.status, JobStatus) else job.status,
        "attempts": job.attempts,
        "error_message": job.error_message,
        "provider_used": job.provider_used,
        "model_used": job.model_used,
        "created_at": job.created_at,
        "started_at": job.started_at,
        "finished_at": job.finished_at,
    }


@router.get("")
async def list_jobs(
    job_status: JobStatus | None = Query(default=None, alias="status"),
    note_id: uuid.UUID | None = Query(default=None),
    stage: JobStage | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    query = (
        select(ProcessingJob)
        .join(Note, ProcessingJob.note_id == Note.id)
        .where(_actionable_notes(user))
    )
    if job_status is not None:
        query = query.where(ProcessingJob.status == job_status)
    if stage is not None:
        query = query.where(ProcessingJob.stage == stage)
    if note_id is not None:
        query = query.where(ProcessingJob.note_id == note_id)
    query = query.order_by(ProcessingJob.created_at.desc()).limit(limit)
    jobs = list((await db.execute(query)).scalars())
    return [job_to_dict(job) for job in jobs]


@router.post("/{job_id}/retry")
async def retry_job(
    job_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    job = await db.get(ProcessingJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    await get_note_access(db, user, job.note_id, "write")
    if job.status not in (JobStatus.failed, JobStatus.queued):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only failed or queued jobs can be retried",
        )
    job.status = JobStatus.queued
    job.attempts = 0
    job.run_after = datetime.now(timezone.utc)
    job.error_message = None
    job.started_at = None
    job.finished_at = None
    await db.commit()
    await db.refresh(job)
    wake_worker()
    return job_to_dict(job)
