# Daily Journal

Self-hosted, multi-user daily journal with a micro-blog feed, browser voice recording, media
attachments, AI enrichment, a review queue, a calendar with `/date` references, a map,
shared spaces, Trash, and portable export/import.

One application container serves the built React SPA, the `/api/v1` API, the Postgres-backed
AI job worker and the Telegram long-polling bot; PostgreSQL 16 holds data, search and the
durable job queue. Auth uses an opaque `HttpOnly` session cookie, so media requests and
downloads authenticate natively. No Redis, Nginx, Celery or vendor AI SDKs.

## Quick start (prebuilt image)

The published image runs the whole application. Copy `docker-compose.yml` and `.env.example`
from this repository into an empty directory, then:

```bash
cp .env.example .env
# Generate a Fernet key for APP_SECRET_KEY:
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
# Edit .env: APP_SECRET_KEY and POSTGRES_PASSWORD (ENVIRONMENT=production is already set).
# DATABASE_URL is derived from POSTGRES_PASSWORD unless overridden; set COOKIE_SECURE=true behind HTTPS.
docker compose pull
docker compose up -d
```

Open <http://localhost:8080>. The first registered account becomes the administrator;
later signups follow `ALLOW_REGISTRATION` or require an invite. The app port is published on
`127.0.0.1` by default; put a TLS reverse proxy in front for remote access. Local HTTP with
`ENVIRONMENT=development` and `COOKIE_SECURE=false` is suitable for development only.

- Every setting and default: [Configuration](docs/configuration.md).
- TLS, Caddy and Traefik: [Reverse proxy](docs/reverse-proxy.md).
- Providers, Ollama and Whisper: [Local AI](docs/local-ai.md).
- Symptom-first troubleshooting: [Runbook](docs/runbook.md).

`docker compose down` stops the stack; adding `-v` also removes the database and media
volumes.

## Essential configuration

| Variable | Purpose |
| :--- | :--- |
| `ENVIRONMENT` | `production` enables strict validation of secrets and database settings. |
| `APP_SECRET_KEY` | Fernet key of at least 32 characters; keep it stable or stored AI keys and bot tokens become undecryptable. |
| `DATABASE_URL` | Explicit PostgreSQL DSN, e.g. `postgresql://journal:<strong-password>@postgres:5432/journal`. |
| `POSTGRES_PASSWORD` | Strong password; with the bundled database it must match `DATABASE_URL`. |
| `COOKIE_SECURE` | `true` behind HTTPS; `false` only for local HTTP. |
| `ALLOW_REGISTRATION` | `false` closes public signup after the first account; invites still work. |

Other settings cover port binding (`APP_BIND`, `APP_PORT`), the container user (`PUID`,
`PGID`), upload limits, storage quota, rate limiting, worker concurrency, forwarded-proxy trust,
API docs, logging, geocoding, resource limits and server-wide AI/Telegram fallbacks — see
[Configuration](docs/configuration.md) for the complete table. API documentation stays disabled
unless `DOCS_ENABLED=true`.

The app runs as a non-root user (`10001:10001` unless `PUID`/`PGID` override it), so the directory
mounted at `/data/media` must be writable by that uid/gid. For a host bind mount that means a
`chown -R` on the host path; see [container user and file ownership](docs/configuration.md#container-user-and-file-ownership).

## Features

- **Writing**: Markdown composer with toolbar and shortcuts, pins (up to three per journal or
  space), note links (`[[note:<id>|Label]]`), tags, editable summaries and transcripts.
- **Media**: browser voice recording, WebP images with thumbnails and a lightbox, documents,
  and an attachments library; uploads are MIME-checked and served through authenticated routes.
- **AI**: admin-owned OpenAI-compatible or Anthropic text and OpenAI-compatible or whisper.cpp
  audio providers with encrypted keys and SSRF checks; per-user automation, review mode and
  custom instructions; durable jobs and an optional review queue. See
  [Local AI](docs/local-ai.md).
- **Organization**: full-text search, multi-tag AND filters, date ranges, calendar `/date`
  references, OpenStreetMap notes with location snapshots, and shared spaces with roles.
- **Accounts**: Argon2id hashes, 30-day opaque sessions, admin-issued single-use reset links,
  registration invites, and per-user or server-wide Telegram capture bots (no inbound ports).
- **Data**: export a personal journal or one space as ZIP, JSON or Markdown; imports only add
  notes. Trash is soft-delete with restore and permanent delete for authors or space owners.
- **Operations**: `GET /api/v1/health`, admin stats/users/invites/backup, a non-root image,
  one Uvicorn process with in-process Postgres job loops.

## Backup and upgrade

Two named volumes hold all state: `pg_data` (PostgreSQL) and `media_data` (uploads and
thumbnails). For full disaster recovery, dump the database — retaining password hashes — and
archive media while the app is stopped:

```bash
docker compose exec -T postgres \
  pg_dump -U journal -d journal -Fc > journal-$(date +%F).dump
docker compose stop app
docker compose run --rm -T --no-deps --entrypoint sh app \
  -c 'tar -czf - -C /data media' > media-$(date +%F).tgz
docker compose start app
```

Restore with the app stopped: `pg_restore -U journal -d journal --clean --if-exists --no-owner
< dump`, then untar the media archive into `/data`; substitute your `POSTGRES_USER` and
`POSTGRES_DB` if different. Archive fresh dumps before any restore or upgrade.

The admin **Backup** ZIP is a content archive, not a full disaster-recovery backup: it omits
password hashes, sessions, reset tokens and invites. `python -m app.cli.restore <archive.zip> --dry-run` validates such an archive; applying it
requires `--yes`, and restored users need password resets.

To upgrade, pull and recreate the containers:

```bash
docker compose pull
docker compose up -d
```

Set `MNEMO_IMAGE` in `.env` to a specific tag or `:sha-<commit>` to pin a release or roll back.

## Development

To build and run the image from local source, use the build override:

```bash
docker compose -f docker-compose.yml -f compose.dev.yml up -d --build
```

For hot reload, run the API and Vite separately (Vite proxies `/api` to port 8080):

```bash
cd backend
uv sync --python 3.12
uv run alembic upgrade head          # needs DATABASE_URL
uv run uvicorn app.main:app --reload --port 8080

# In another terminal:
cd frontend
npm ci
npm run dev
```

Tests need PostgreSQL (`TEST_DATABASE_URL`, `TESTING=1`) and `ffmpeg` for the worker test:

```bash
cd backend && uv run pytest
cd frontend && npm ci && npm run test:run
```

`MEDIA_DIR` defaults to `/data/media`; set it to a writable directory outside Docker. Local
mock AI tests allow `127.0.0.1,localhost` in `AI_ALLOWED_HOSTS`.

## License

MIT — see [LICENSE](LICENSE).
