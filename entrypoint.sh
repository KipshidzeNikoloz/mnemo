#!/bin/sh
set -eu

MEDIA_DIR="${MEDIA_DIR:-/data/media}"

# The app runs as PUID:PGID (never root), so a bind-mounted host directory must be
# writable by that uid/gid. Probe it at boot and name the fix, instead of leaving the
# first symptom to a 500 on upload and a failing health check.
explain_media_permissions() {
    uid="$(id -u)"
    gid="$(id -g)"
    owner="$(stat -c '%u:%g' "${MEDIA_DIR}" 2>/dev/null || echo unknown)"
    mode="$(stat -c '%a' "${MEDIA_DIR}" 2>/dev/null || echo unknown)"
    echo "ERROR: media directory ${MEDIA_DIR} is not writable." >&2
    echo "ERROR: running as uid=${uid} gid=${gid}; directory is owned by ${owner} mode ${mode}." >&2
    echo "ERROR: uploads, thumbnails, backups and /api/v1/health will fail until this is fixed." >&2
    echo "ERROR: fix one of:" >&2
    echo "ERROR:   chown -R ${uid}:${gid} <host path bind-mounted at ${MEDIA_DIR}>" >&2
    echo "ERROR:   set PUID/PGID to the directory owner and restart (see docs/runbook.md)" >&2
}

check_media_writable() {
    if [ ! -d "${MEDIA_DIR}" ]; then
        mkdir -p "${MEDIA_DIR}" 2>/dev/null || {
            echo "ERROR: media directory ${MEDIA_DIR} is missing and cannot be created by uid=$(id -u)." >&2
            echo "ERROR: set MEDIA_DIR to a writable path or mount a volume there." >&2
            return 0
        }
    fi
    if probe="$(mktemp "${MEDIA_DIR}/.write-test.XXXXXX" 2>/dev/null)"; then
        rm -f "${probe}"
        return 0
    fi
    explain_media_permissions
}

check_media_writable

if [ "${1:-}" = "uvicorn" ]; then
    echo "Applying database migrations (Postgres advisory lock)..."
    python -m app.migrate
fi

exec "$@"
