#!/bin/sh
set -eu

if [ "${1:-}" = "uvicorn" ]; then
    echo "Applying database migrations (Postgres advisory lock)..."
    python -m app.migrate
fi

exec "$@"
