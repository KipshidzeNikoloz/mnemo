"""Aggregates all /api/v1 sub-routers."""

from fastapi import APIRouter

from app.api.v1 import (
    admin,
    admin_ai,
    attachments,
    auth,
    calendar,
    comments,
    export,
    geocode,
    integrations,
    jobs,
    map,
    notes,
    review,
    settings,
    spaces,
    tags,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(admin.router)
api_router.include_router(admin_ai.router)
api_router.include_router(spaces.router)
api_router.include_router(notes.router)
api_router.include_router(export.router)
api_router.include_router(attachments.router)
api_router.include_router(comments.router)
api_router.include_router(tags.router)
api_router.include_router(calendar.router)
api_router.include_router(map.router)
api_router.include_router(geocode.router)
api_router.include_router(integrations.router)
api_router.include_router(settings.router)
api_router.include_router(jobs.router)
api_router.include_router(review.router)
