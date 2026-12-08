"""Postgres-backed job runner: claim one queued row, process it, wait for a wake-up."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from sqlalchemy import func, select, update

from app.db.base import SessionLocal
from app.db.models import JobStatus, ProcessingJob

logger = logging.getLogger("app.worker")

_wake = asyncio.Event()


def wake_worker() -> None:
    """Wake the idle worker immediately after new work is queued."""
    _wake.set()


async def reset_stuck_jobs() -> None:
    """Requeue jobs left running by a previous process crash."""
    async with SessionLocal() as db:
        await db.execute(
            update(ProcessingJob)
            .where(ProcessingJob.status == JobStatus.running)
            .values(status=JobStatus.queued, started_at=None)
        )
        await db.commit()


async def _claim_job() -> ProcessingJob | None:
    async with SessionLocal() as db:
        result = await db.execute(
            select(ProcessingJob)
            .where(
                ProcessingJob.status == JobStatus.queued,
                ProcessingJob.run_after <= func.now(),
            )
            .order_by(ProcessingJob.run_after)
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        job = result.scalar_one_or_none()
        if job is None:
            return None
        job.status = JobStatus.running
        job.attempts = (job.attempts or 0) + 1
        job.started_at = datetime.now(timezone.utc)
        job.error_message = None
        await db.commit()
        await db.refresh(job)
        return job


async def worker_loop() -> None:
    """Run until cancelled, one job at a time."""
    logger.info("Job worker started")
    while True:
        _wake.clear()
        try:
            job = await _claim_job()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Failed to claim a processing job")
            job = None
        if job is not None:
            try:
                from app.worker.handlers import process_job

                await process_job(job.id)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Unhandled error while processing job %s", job.id)
            continue
        try:
            await asyncio.wait_for(_wake.wait(), timeout=1.5)
        except asyncio.TimeoutError:
            pass
