# Daily Journal

Self-hosted, multi-user daily journal with a micro-blog feed, browser voice recording, media
attachments, AI enrichment through OpenAI-compatible or Anthropic endpoints, a review queue,
a calendar with `/date` references, a clustered OpenStreetMap, pinned notes, note-to-note links,
an all-attachments library, shared spaces, Trash, portable export/import, an admin area, and a
Telegram capture bot.

## Stack

- **One application container**: FastAPI + Uvicorn (`--workers 1`) serving the built React SPA,
  the `/api/v1` API, the Postgres-backed AI job worker, and the Telegram long-polling bot.
- **One stateful container**: PostgreSQL 16 (data, full-text search, durable job queue).
- No Redis, Nginx, Celery/ARQ, JWT, or vendor AI SDKs. AI calls use plain async `httpx`.
- Browser auth is an opaque `HttpOnly` session cookie, so `<img>`, `<audio>` range requests and
  downloads authenticate natively.
- `ffmpeg`/`ffprobe` normalize every audio upload to 16 kHz mono PCM WAV before transcription and
  read accurate durations.

## Quick start

```bash
cp .env.example .env
# Generate a real encryption key for stored AI keys and Telegram bot tokens:
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
# Put it in .env as APP_SECRET_KEY, then set the SAME strong password in
# POSTGRES_PASSWORD and in the password portion of DATABASE_URL.
docker compose up -d --build
```

Open <http://localhost:8080>. The first registered account becomes the administrator; later
signups follow `ALLOW_REGISTRATION` or require an invite. The bundled `.env.example` is a
development profile (`ENVIRONMENT=development`, `COOKIE_SECURE=false`) suitable for local HTTP.

API docs are **disabled by default**. To expose `/docs`, `/redoc` and `/openapi.json`, set
`DOCS_ENABLED=true` in `.env` and run `docker compose up -d`; leave it off on a public
deployment unless you need it.

`docker compose down` stops the stack; `docker compose down -v` also deletes the database and media
volumes. The app port is published on `127.0.0.1` by default (`APP_BIND`); use a TLS reverse proxy
for remote access.

## Production configuration

Set `ENVIRONMENT=production` and configure at least the following. The app validates these at
startup and refuses to boot with placeholders, short secrets or missing values:

| Variable | Requirement |
| :--- | :--- |
| `ENVIRONMENT` | `production` enables strict validation. |
| `APP_SECRET_KEY` | At least 32 characters, not a placeholder. Generate a Fernet key. Keep it stable: changing it makes stored AI keys and Telegram tokens undecryptable. |
| `DATABASE_URL` | Explicit PostgreSQL DSN whose password is not a weak/default value, e.g. `postgresql://journal:<strong-password>@postgres:5432/journal`. |
| `POSTGRES_PASSWORD` | Explicit strong password, required in production. When using the bundled database it must match the password in `DATABASE_URL`. |
| `COOKIE_SECURE` | `true` when served over HTTPS. Compose defaults to `true`; `.env.example` sets `false` for local HTTP. |
| `ALLOW_REGISTRATION` | `false` blocks public signup after the first account; invite links still work. An administrator can override this at runtime in the admin area. |

Other supported variables (extra keys placed in `.env` are also passed into the container):

| Variable | Purpose |
| :--- | :--- |
| `APP_BIND` | Host interface for the published port (default `127.0.0.1`). |
| `APP_PORT` | Host port mapped to the app (default `8080`). |
| `POSTGRES_USER` / `POSTGRES_DB` | Database user/name (default `journal`). |
| `MAX_UPLOAD_MB` | Per-file upload limit (default `25`). |
| `MAX_FILES_PER_NOTE` | Attachments allowed on one note (default `12`). |
| `STORAGE_QUOTA_MB` | Per-user storage quota; `0` disables it. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | Login/registration attempts per IP+account per minute (default `10`; `0` disables). |
| `WORKER_CONCURRENCY` | Concurrent Postgres job loops (default `2`). |
| `FORWARDED_ALLOW_IPS` | Comma/space-separated proxy IPs/CIDRs allowed to set `X-Forwarded-*` (empty means trust none). |
| `DOCS_ENABLED` | Expose `/docs`, `/redoc`, `/openapi.json` (default `false`). |
| `LOG_LEVEL` | `DEBUG`, `INFO`, `WARNING`, `ERROR` or `CRITICAL`. |
| `AI_HTTP_TIMEOUT` | Timeout in seconds for provider enrichment/transcription calls (default `180`). |
| `AI_ALLOWED_HOSTS` | Comma-separated host names, IPs or CIDRs allowed as private/local AI endpoints. |
| `GEOCODE_USER_AGENT` | User-Agent sent to Nominatim (default `DailyJournalApp/1.0 (self-hosted)`); set a contact address for public use. |
| `MEDIA_DIR` | Media root inside the container (default `/data/media`). |
| `APP_MEM_LIMIT` / `APP_CPU_LIMIT` | Compose resource limits (defaults `1g` / `2.0`). |
| `TELEGRAM_BOT_TOKEN` | Optional server-wide Telegram bot; empty keeps per-user bots available. |
| `DEFAULT_TEXT_*` / `DEFAULT_AUDIO_*` | Optional server-wide fallback AI providers (`PROVIDER`, `BASE_URL`, `API_KEY`, `MODEL`, `JSON_MODE`). |

Per-user AI settings in the web UI override the server defaults.

## AI providers

Text generation and audio transcription are configured independently in **Settings → AI Providers**. Provider
names are validated; keys are Fernet-encrypted and masked in API responses.

### Text

- **OpenAI-compatible** (`openai_compatible`): works with `llama.cpp` (`llama-server`), Ollama,
  vLLM, LM Studio, LocalAI, OpenAI, OpenRouter, Groq, and other `/v1`-style servers.
- **Anthropic** (`anthropic`): native Messages API, with `x-api-key` and `anthropic-version`
  headers. The base URL may be left blank (defaults to `https://api.anthropic.com/v1`); set the
  model ID explicitly. Anthropic is available for text only.

OpenAI-compatible notes:

- Base URL example: `http://host.docker.internal:8000/v1`.
- API key is optional; blank omits the `Authorization` header for keyless local servers.
- Model is free text; **Fetch models** calls `GET <base_url>/models` for both text and audio providers
  (type the model manually when the server does not expose that endpoint).
- JSON mode: `auto` tries `response_format: {"type":"json_object"}` and retries once without it on
  HTTP 400/422; `prompt_only` never sends it; `json_object` always sends it.

`llama-server` must listen on `0.0.0.0` (not `127.0.0.1`) so the Docker host can reach it:

```bash
llama-server -m model.gguf --host 0.0.0.0 --port 8000
```

### Outbound endpoint policy (SSRF)

Custom provider URLs are checked before every save, test and model fetch. Loopback, link-local,
private, reserved, multicast and cloud-metadata addresses are rejected unless the host name, IP or
CIDR block is listed in `AI_ALLOWED_HOSTS`. Redirects are not followed. The default is fail-closed,
so intentionally local providers must be allowlisted:

```dotenv
# llama.cpp / whisper.cpp running on the Docker host
AI_ALLOWED_HOSTS=host.docker.internal

# Bundled docker compose --profile local-ai services
AI_ALLOWED_HOSTS=ollama,whisper

# LAN inference server by IP or subnet
AI_ALLOWED_HOSTS=192.168.1.50,10.0.0.0/8
```

Host names are matched exactly (no wildcards); IP literals and resolved addresses are checked
against CIDR entries. `host.docker.internal` is added by Compose via `extra_hosts` on Linux.
Recreate the app (`docker compose up -d`) after changing `AI_ALLOWED_HOSTS`. Remote providers
should use HTTPS.

### Audio

- **OpenAI-compatible audio** (`openai_compatible_audio`): posts multipart `file`, `model`, optional
  `language` to `<base_url>/audio/transcriptions`. Works with `audio.cpp`, the whisper.cpp server,
  faster-whisper, LocalAI, OpenAI Whisper, Groq, and similar servers.
- **whisper.cpp native** (`whisper_cpp`): posts multipart `file` to `<base_url>/inference`.
- Host-run example: start it with `whisper-server -m model.bin --host 0.0.0.0 --port 8081`,
  set the base URL to `http://host.docker.internal:8081`, and allowlist `host.docker.internal`.
- Every file is transcoded to 16 kHz mono WAV first, so browser WebM/MP4 and Telegram OGG all work.

Use **Test Text Connection** / **Test Audio Connection** to see HTTP status, latency and discovered
models. Diagnostics never echo the upstream response body.

`AI_HTTP_TIMEOUT` (default 180 seconds) bounds each enrichment/transcription HTTP call; raise it for
slow local models.

### Bundled local AI (optional)

```bash
docker compose --profile local-ai up -d
```

Add the service names to `AI_ALLOWED_HOSTS` and recreate the app (`docker compose up -d`):

```dotenv
AI_ALLOWED_HOSTS=ollama,whisper
```

- Ollama (text): `http://ollama:11434/v1`, model e.g. `llama3.2`. Pull it with
  `docker compose exec ollama ollama pull llama3.2`.
- faster-whisper (audio): `http://whisper:8000/v1`, model `Systran/faster-whisper-small` (or
  another faster-whisper model).

### AI pipeline and review

New notes enqueue durable `processing_jobs` rows in PostgreSQL. `WORKER_CONCURRENCY` (default 2)
worker loops claim jobs with `FOR UPDATE SKIP LOCKED`, so one slow local model does not stall other
users. Jobs retry transient 408/429/5xx/timeout failures up to three attempts, fail fast on
401/403/404, and chain `transcribe → enrich` once all audio clips finish. Each voice recording gets
its own transcription job; the note transcript combines all clips. Document attachments (`.txt`,
`.md`, `.csv`, `.docx`) are read and passed to enrichment, and image-only notes with no text skip
the LLM entirely instead of inventing a summary. Titles and summaries are always generated in
English, even for Georgian or other source languages; tags stay in the note's language and are
asked to be specific to the entry rather than a copy of the existing tag list. In **Review before
applying** mode, proposals land in `notes.pending_suggestion` and appear in the Review Queue / note
card modal. Auto-apply never overwrites a manually written title. The composer's **Queue AI
processing** toggle defers processing; use the note's **Run AI** / **More → Re-run all AI** action
later.

## Organizing notes

- **Pins**: pin up to three notes per journal or space; pinned notes appear in a dedicated section
  above the feed and are excluded from the chronological stream.
- **Note links**: use the composer's **Link note** picker or type
  `[[note:<note-id>|Label]]`. Linked notes render as pills that open a standalone note page; AI
  enrichment receives the linked note's title, summary, and excerpt as context.
- **Attachments library**: the **Attachments** nav item lists every voice memo, image, and document
  in the active journal or space, with parent-note links, audio playback, thumbnails, and downloads.
- **Summaries and transcripts** are editable from the note card or the full edit modal. A voice memo
  with typed text keeps its transcript in a separate field; use **Use as body** or **Append to body**
  in the edit modal, or choose the body behavior when applying an AI review. Voice-only notes put
  the transcript directly into the body.
- **Tag editing**: add or remove tags directly on a note card without changing the note body.
- **Note actions**: the **More** menu on each card offers edit, pin, copy link, move to Trash, and
  granular AI re-runs for the whole note, title, summary, tags, or transcription only.
- **Trash**: deleting a note is a soft delete. It disappears from the feed, search, calendar and map
  but keeps its attachments; an **Undo** toast restores it immediately. **Trash** (linked from
  Settings → Data and the feed) lists deleted notes with restore and permanent-delete actions.
  Restore and permanent delete are limited to the author or the space owner; permanent delete also
  removes the note's media. Trashed notes are retained until restored or permanently deleted; there
  is no automatic purge.
- **Markdown toolbar**: the composer has selection-aware bold, italic, strikethrough, headings,
  quote, lists, code, and link buttons (plus Ctrl/Cmd+B/I/K).
- **Feed pagination**: choose 10, 25, or 50 notes per page, with Prev/Next controls and a total
  count. Selection mode adds bulk pin/unpin, AI re-run, and delete actions.
- **Search and filters**: the sidebar contains full-text search, multi-tag autocomplete (AND),
  date range, and Voice/Media/Needs review filters that drive the feed directly. Mobile uses a
  filter sheet. Pagination and pinned notes stay in the feed.
- **Multiple recordings and editing media**: record several voice clips before posting; each has
  its own preview and can be removed. The note edit modal can attach more images, audio, or
  documents, remove existing attachments, format the body with the markdown toolbar, and re-run
  summary, tags, or transcription independently.
- **Images**: uploads are normalised to WebP (max 2048 px, quality 82) with 480 px thumbnails.
  Feeds show at most three images plus a blurred fourth tile with a `+N` overlay; the lightbox
  opens the full set.

### Export and import

**Settings → Data** exports the personal journal or one selected space as a ZIP archive (a
`data.json` plus the referenced media), JSON (media inlined as base64 when the export budget
allows), or Markdown (notes with a machine-readable metadata comment and no media).

The API accepts `GET /api/v1/export?format=zip`, `format=json`, `format=markdown`, and an
optional `space_id`.

Import (`POST /api/v1/export/import`, or **Settings → Data**) accepts the ZIP or JSON produced by
this app; the API also accepts Markdown. Import **adds new notes** — it never merges or overwrites
existing notes. Choose the personal journal or a space where you are editor/owner. ZIP imports
restore attachments; the uploaded file is subject to `MAX_UPLOAD_MB`, and imports are capped at 500
notes and 1,000 attachments.

## Calendar, map, and locations

- Every note has an `entry_date` (user timezone by default).
- `/date` directives are parsed deterministically: `YYYY-MM-DD [HH:MM] [label]`,
  `today|tomorrow|yesterday [label]`, `next|last <weekday> [label]`, and
  `"natural phrase" [label]` (quoted phrases use `dateparser`).
- Notes without an explicit location snapshot the account default when
  **Auto-attach default location** is enabled; changing the default later does not rewrite old
  notes.
- Place search proxies Nominatim with a configurable User-Agent (`GEOCODE_USER_AGENT`), a 1 req/s
  throttle, and a 10-minute cache. Set a User-Agent that identifies this deployment and includes a
  contact address, as required by the public Nominatim usage policy, for example
  `GEOCODE_USER_AGENT="Daily Journal self-hosted (admin@example.com)"`.
- The map uses the standard **OpenStreetMap** raster tiles
  (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`) with the required
  “© OpenStreetMap contributors” attribution. Dark mode applies a CSS filter to those same tiles;
  it is not a separate CARTO basemap. Public OSM tiles are subject to the
  [tile usage policy](https://operations.osmfoundation.org/policies/tiles/); avoid heavy traffic
  on the public tile service.

## Accounts, sessions, and administration

- The first registered account becomes an administrator. Additional signups are controlled by
  `ALLOW_REGISTRATION` / the runtime admin toggle; when registration is closed, a valid invite is
  required.
- **Change password** is in **Settings → Profile**: current password, new password (minimum 8
  characters) and confirmation. The current session stays signed in; all other sessions are
  revoked, and outstanding reset links are invalidated. There is no email delivery.
- **Active sessions** lists signed-in browsers with the current one marked; revoke one session or
  **Revoke others**. Sessions are 30-day opaque tokens stored as SHA-256 hashes; at most 10 are kept
  per user (oldest trimmed).
- **Forgot password**: an administrator generates a one-time reset link from
  **Administration → Users**. It expires after 24 hours, is invalidated when a new one is issued,
  and revokes all of the user’s sessions when used. The link is shown once for copying.
- **Administration → Users**: table of email/username/status/role; enable or disable accounts
  (disabling revokes their sessions and blocks login), promote/demote administrators, delete an
  account, and generate a reset link. Deletion preserves other users’ content by reassigning
  shared-space ownership; the deleted account's own notes and media are removed. The last active
  administrator cannot be demoted, disabled or deleted.
- **Administration → Registration invites**: create an invite with up to 100 uses and a 1–90 day
  expiry (default 7 days), copy its registration link, see uses/expiry/status, or revoke it.
- **Administration → Allow registration**: runtime toggle persisted in the database, overriding the
  environment default until changed again.
- **Administration → Backup** downloads a consistent snapshot ZIP (see below). Stats show users,
  notes, storage, database size and job counts.

## Telegram bot

Bots can be configured **per user** from the web UI; `TELEGRAM_BOT_TOKEN` is an optional
server-wide fallback.

1. Each user creates their own bot with [@BotFather](https://t.me/BotFather) and pastes the HTTP API
   token in **Settings → Telegram → Your bot**. The token is Fernet-encrypted, validated with
   `getMe`, and never returned in plaintext. Multiple users can run distinct bots in the same
   instance; duplicate tokens are rejected.
2. Alternatively, set `TELEGRAM_BOT_TOKEN` in `.env` as a server-wide bot, then run
   `docker compose up -d`; long polling starts inside the app and no inbound ports are opened.
   With more than one app replica, a Postgres advisory lock ensures only one polls.
3. Generate a 10-minute code. The app shows an **Open Telegram** deep link
   (`https://t.me/<bot>?start=<code>`); press **Start** and the account links automatically.
   `/link <code>` still works as a manual fallback. Pairing codes are bound to the bot that owns
   them.
4. Commands: `/unlink`, `/spaces`, `/space <slug|personal>`, `/status`. Removing a user's bot stops
   its poller and unlinks that Telegram account.

Text, voice/audio, photos, documents, and location pins create notes in the active space (personal
or a space where you are editor/owner). Replying to a bot confirmation appends a comment; replying
with a location updates that note. Telegram's Bot API caps bot downloads at 20 MB, and the app
enforces its own `MAX_UPLOAD_MB`; bot replies never echo note content.

## HTTPS and reverse proxies

`MediaRecorder` and Geolocation require a secure context: `http://localhost` works, but LAN/WAN
access needs HTTPS. Put Caddy, Traefik, or another TLS terminator in front of the app, forward `/`
to the app port, set `COOKIE_SECURE=true`, and tell the app which proxy addresses may supply
forwarded headers.

The proxy body limit must cover a note composed with several files: roughly
`MAX_UPLOAD_MB × MAX_FILES_PER_NOTE` plus multipart overhead (300 MB at the defaults). A low limit
will reject valid uploads before they reach the app. For a single-file request the app enforces
`MAX_UPLOAD_MB` itself.

### Caddy

Caddy obtains certificates automatically and sets `X-Forwarded-For` / `X-Forwarded-Proto`.

```caddyfile
{
    email admin@example.com
}

journal.example.com {
    encode zstd gzip
    request_body {
        # 350 MB ≈ 25 MB × 12 files + overhead
        max_size 350MB
    }
    # Caddy sets X-Forwarded-For / X-Forwarded-Proto automatically.
    reverse_proxy 127.0.0.1:8080
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
    }
}
```

With the app bound to `127.0.0.1:8080`, Caddy on the host can reach it directly. The app sees the
Docker bridge gateway as the proxy address, so set:

```dotenv
COOKIE_SECURE=true
FORWARDED_ALLOW_IPS=172.16.0.0/12
```

Use the proxy's actual IP/CIDR when it differs; `*` is acceptable only when the published app port
is reachable solely from the trusted proxy (the default localhost bind).

### Traefik (v3, file provider)

Traefik also sets the `X-Forwarded-*` headers and supports a request-body cap through the buffering
middleware.

```yaml
http:
  routers:
    journal:
      rule: Host(`journal.example.com`)
      entryPoints: [websecure]
      middlewares: [journal-body]   # Traefik forwards X-Forwarded-* automatically.
      service: journal
      tls:
        certResolver: letsencrypt   # requires a configured resolver

  middlewares:
    journal-body:
      buffering:
        maxRequestBodyBytes: 367001600   # 350 MiB
        memRequestBodyBytes: 2097152

  services:
    journal:
      loadBalancer:
        servers:
          - url: http://127.0.0.1:8080
```

```dotenv
COOKIE_SECURE=true
FORWARDED_ALLOW_IPS=172.16.0.0/12
```

If Traefik runs as a container on the same Docker network, use that network's subnet or the
Traefik container IP instead. A mismatched value means rate limiting and generated absolute links
see the proxy address rather than the client, and `https` scheme information is ignored.

## Container, health checks, and resources

- The runtime image runs as non-root UID/GID **10001**, with `no-new-privileges` enabled. If you
  bind-mount `MEDIA_DIR`, the directory must be writable by that UID.
- The image builds its dependencies from lockfiles: `npm ci` with `frontend/package-lock.json` for the
  SPA and `uv sync --frozen` with `backend/uv.lock` for Python. Dev dependencies and tests never
  enter the runtime image; static `ffmpeg`/`ffprobe` are copied in separately.
- The container entrypoint applies Alembic migrations under a Postgres advisory lock before
  starting Uvicorn, then executes the single `uvicorn --workers 1` process.
- `GET /api/v1/health` checks PostgreSQL (`SELECT 1`) and media-directory writability, returning
  `200` with `{"status":"ok"}` or `503` with per-check details. Compose runs this every 30 seconds
  (`start_period` 30 s, 3 retries). It also uses `restart: unless-stopped`.
- Compose applies `APP_MEM_LIMIT` (default `1g`) and `APP_CPU_LIMIT` (default `2.0`) to the app;
  PostgreSQL is not published on the host.
- Keep one Uvicorn process per container. `WORKER_CONCURRENCY` controls the number of in-process
  Postgres job loops (default 2), not Uvicorn processes. Each loop claims a job with
  `FOR UPDATE SKIP LOCKED`; if you run multiple app replicas, each replica runs its own loops,
  while migrations and the Telegram poller are serialized by Postgres advisory locks.

## Data, backup, and restore

- `pg_data`: PostgreSQL data.
- `media_data`: uploads (images stored as WebP) and generated thumbnails under `/data/media`.

For full disaster recovery, back up both volumes (or `pg_dump` plus the media volume). The admin
**Backup** button (`GET /api/v1/admin/backup`) produces a ZIP whose `data.json` comes from a
consistent PostgreSQL snapshot (users without password hashes, spaces, members, notes, date
references, tags, comments, attachments, processing jobs, app settings; sessions, reset
tokens and invites are not included) and includes every media file. Note bodies, titles,
summaries, and transcripts are stored in plaintext to power PostgreSQL full-text search;
encrypt the host disks (LUKS/ZFS/BitLocker) if at-rest encryption is required.

### Database and media snapshots

Use `pg_dump` for a complete database copy that retains password hashes:

```bash
docker compose exec -T postgres pg_dump -U journal -d journal -Fc > journal-$(date +%F).dump
```

Restore a dump with the app stopped so no writes race the restore. `pg_restore --clean` drops and
recreates existing objects, so take a fresh dump first:

```bash
docker compose stop app
docker compose exec -T postgres pg_restore -U journal -d journal --clean --if-exists --no-owner \
  < journal-2026-12-08.dump
docker compose start app
```

Substitute your `POSTGRES_USER` / `POSTGRES_DB` if they differ. Archive the media volume while the
app is stopped:

```bash
docker compose stop app
docker compose run --rm -T --no-deps --entrypoint sh app \
  -c 'tar -czf - -C /data media' > media-$(date +%F).tgz
docker compose start app

# Restore media (app stopped again):
docker compose stop app
docker compose run --rm -T --no-deps --entrypoint sh app \
  -c 'tar -xzf - -C /data' < media-2026-12-08.tgz
docker compose start app
```

### Restoring an admin ZIP

The admin ZIP omits password hashes by design, so it is a content archive rather than a complete
disaster-recovery backup; for a full recovery use the `pg_dump` commands above. Restoring the
ZIP requires the `backend/scripts/restore_backup.py` CLI. It validates archive paths and media,
refuses unsafe entries, and writes nothing without `--yes`:

```bash
# From the repository root, with the stack's Postgres running and the app stopped.
docker compose stop app

# Validate and print the plan (never writes to the DB or media):
docker compose run --rm -T --no-deps --entrypoint python \
  -v "$PWD/backend/scripts:/app/scripts:ro" \
  -v "$PWD/journal-backup.zip:/tmp/journal-backup.zip:ro" \
  app /app/scripts/restore_backup.py /tmp/journal-backup.zip --dry-run

# Apply into empty tables:
docker compose run --rm -T --no-deps \
  -v "$PWD/backend/scripts:/app/scripts:ro" \
  -v "$PWD/journal-backup.zip:/tmp/journal-backup.zip:ro" \
  app python /app/scripts/restore_backup.py /tmp/journal-backup.zip --yes

# Existing tables/media must be cleared or explicitly overwritten:
docker compose run --rm -T --no-deps \
  -v "$PWD/backend/scripts:/app/scripts:ro" \
  -v "$PWD/journal-backup.zip:/tmp/journal-backup.zip:ro" \
  app python /app/scripts/restore_backup.py /tmp/journal-backup.zip \
  --yes --replace --overwrite-media

docker compose start app
```

The apply commands keep the normal entrypoint, so Alembic migrations run under the advisory lock
before the CLI starts. `--dry-run` overrides the entrypoint and never opens a database connection.

- `--dry-run` (or omitting `--yes`) validates member paths, media and row structure without a
  database connection.
- `--replace` clears the journal tables plus transient auth state (sessions, reset tokens, invites)
  in one transaction before inserting; without it, restore refuses a non-empty target.
- `--overwrite-media` allows replacing existing files; otherwise collisions abort the restore.
- `--media-dir` overrides `MEDIA_DIR` for the target.
- Restored users get an unusable password hash. If another administrator can still sign in, issue
  reset links; after a full replacement nobody can sign in to create those links, so use the
  `pg_dump` path for disaster recovery.

Run the CLI directly on a development checkout (it reads `DATABASE_URL` / `MEDIA_DIR`, and the
repository `.env` when started from `backend/`):

```bash
cd backend
uv run python scripts/restore_backup.py /path/to/journal-backup.zip --dry-run
```

## Self-hosting on Proxmox (GitOps & prebuilt image)

Pushing to `main` (or tagging `vX.Y.Z`) builds and publishes a `linux/amd64` container image to
GitHub Container Registry at `ghcr.io/kipshidzenikoloz/mnemo` via
`.github/workflows/docker.yml`.

On a Proxmox VM or Docker-enabled LXC, deploy without cloning or building from source using
`docker-compose.prod.yml`:

```bash
mkdir -p /opt/mnemo && cd /opt/mnemo
curl -fsSLO https://raw.githubusercontent.com/KipshidzeNikoloz/mnemo/main/docker-compose.prod.yml
curl -fsSLO https://raw.githubusercontent.com/KipshidzeNikoloz/mnemo/main/.env.example
cp .env.example .env
# Edit .env: set ENVIRONMENT=production, APP_SECRET_KEY, POSTGRES_PASSWORD, DATABASE_URL,
# and COOKIE_SECURE=true (if behind HTTPS) or COOKIE_SECURE=false (for LAN/Tailscale HTTP).

docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

- **Manual upgrades:** `docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d`.
- **Automatic GitOps updates (optional):** include the `auto-update` profile to run Watchtower
  (polls GHCR every 5 minutes and updates only containers labeled `com.centurylinklabs.watchtower.enable=true`):

  ```bash
  docker compose -f docker-compose.prod.yml --profile auto-update up -d
  ```

- **Pinned releases & rollbacks:** set `MNEMO_IMAGE=ghcr.io/kipshidzenikoloz/mnemo:v1.0.0` (or
  `:sha-<commit>`) in `.env` and run `docker compose -f docker-compose.prod.yml up -d`.
- **Bind mounts:** if you replace `media_data:/data/media` with a host path (e.g., `/mnt/pve/media:/data/media`),
  run `chown -R 10001:10001 /mnt/pve/media` so the unprivileged container user can write uploads.

## Development

```bash
# Backend
cd backend
uv sync --python 3.12
uv run alembic upgrade head          # needs DATABASE_URL
uv run uvicorn app.main:app --reload --port 8080

# Frontend (separate terminal; Vite proxies /api to :8080)
cd frontend
npm ci
npm run dev

# Tests (integration tests need PostgreSQL; ffmpeg is required for the worker test)
cd backend
TESTING=1 TEST_DATABASE_URL=postgresql://journal:journal@localhost:5432/journal uv run pytest
```

`MEDIA_DIR` defaults to `/data/media`; set it to a writable directory when running outside Docker.
Tests set `AI_ALLOWED_HOSTS=127.0.0.1,localhost` so the local mock provider can be reached.

## Security notes

- Argon2id password hashes, server-side sessions stored as SHA-256 hashes, `HttpOnly` /
  `SameSite=Lax` cookies, 30-day expiry, at most 10 sessions per user, explicit logout and session
  revocation.
- Login and registration are rate-limited per IP+account; `COOKIE_SECURE=true` and a correct
  `FORWARDED_ALLOW_IPS` are required for HTTPS deployments.
- Personal resources are always scoped to the author; shared resources require active membership.
  Unauthorized personal lookups return 404 to prevent ID enumeration. Disabled accounts are
  rejected at login and their sessions are revoked.
- Uploads are MIME-whitelisted and magic-byte checked; SVG and HTML are rejected. Optional
  per-user quotas are enforced before writing. Files are only served through authenticated
  attachment routes with `X-Content-Type-Options: nosniff`.
- AI provider URLs are SSRF-checked; private/loopback/metadata destinations require an explicit
  `AI_ALLOWED_HOSTS` entry. Stored AI keys and Telegram bot tokens are Fernet-encrypted with
  `APP_SECRET_KEY` and masked in API responses.
- API docs are disabled unless `DOCS_ENABLED=true`. Password reset is admin-issued and single-use;
  no email is sent, and using a reset link revokes all sessions.
- The app runs as an unprivileged user, with `no-new-privileges`; the database is not exposed on a
  host port by default.
- The app runs one Uvicorn process per container by design. `WORKER_CONCURRENCY` controls
  concurrent Postgres job loops inside that process, not Uvicorn processes.
