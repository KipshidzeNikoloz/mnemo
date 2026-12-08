# Configuration

Settings are read from the environment. Compose loads `.env` automatically; any extra keys in
that file are also passed into the app container. Start from `.env.example`:

```bash
cp .env.example .env
```

`ENVIRONMENT=production` validates required values at startup and refuses placeholders, short
secrets or missing settings. The bundled `.env.example` is a production profile
(`ENVIRONMENT=production`, `COOKIE_SECURE=true`); use `false` only for local HTTP.

For TLS setup, see [Reverse proxy](reverse-proxy.md); for AI providers and local models, see
[Local AI](local-ai.md).

## Required in production

| Variable | Requirement |
| :--- | :--- |
| `ENVIRONMENT` | `production` enables strict validation. |
| `APP_SECRET_KEY` | At least 32 characters, not a placeholder. Generate a Fernet key with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. Keep it stable: changing it makes stored AI keys and Telegram tokens undecryptable. |
| `DATABASE_URL` | Explicit PostgreSQL DSN whose password is not a weak/default value; Compose derives it from `POSTGRES_PASSWORD` when unset, e.g. `postgresql://journal:<strong-password>@postgres:5432/journal`. |
| `POSTGRES_PASSWORD` | Strong password for the bundled database; an explicit `DATABASE_URL` must use the same password. |
| `COOKIE_SECURE` | `true` for HTTPS (the app default is `false`; `.env.example` sets `true`). Use `false` only for local HTTP. |
| `ALLOW_REGISTRATION` | `false` blocks public signup after the first account; invite links still work. An administrator can override this at runtime in the admin area. |

## Other settings

| Variable | Purpose |
| :--- | :--- |
| `APP_BIND` | Host interface for the published port (default `127.0.0.1`). |
| `APP_PORT` | Host port mapped to the app (default `8080`). |
| `POSTGRES_USER` / `POSTGRES_DB` | Database user/name (default `journal`). |
| `MAX_UPLOAD_MB` | Per-file upload limit (default `25`). |
| `MAX_FILES_PER_NOTE` | Attachments allowed on one note (default `12`). |
| `STORAGE_QUOTA_MB` | Per-user storage quota; `0` disables it. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | Login/registration attempts per IP+account per minute (default `10`; `0` disables). |
| `WORKER_CONCURRENCY` | Concurrent Postgres job loops (default `2`), not Uvicorn processes. |
| `FORWARDED_ALLOW_IPS` | Comma/space-separated proxy IPs/CIDRs allowed to set `X-Forwarded-*` (empty means trust none). See [Reverse proxy](reverse-proxy.md). |
| `DOCS_ENABLED` | Expose `/docs`, `/redoc`, `/openapi.json` (default `false`); leave off on public deployments. |
| `LOG_LEVEL` | `DEBUG`, `INFO`, `WARNING`, `ERROR` or `CRITICAL`. |
| `AI_HTTP_TIMEOUT` | Timeout in seconds for provider enrichment/transcription calls (default `180`). |
| `AI_ALLOWED_HOSTS` | Comma-separated host names, IPs or CIDRs allowed as private/local AI endpoints. Defaults to loopback, RFC1918 and ULA ranges; link-local metadata remains blocked. Empty disables the private allowance. See [Local AI](local-ai.md). |
| `GEOCODE_USER_AGENT` | User-Agent sent to Nominatim (default `DailyJournalApp/1.0 (self-hosted)`); set a contact address for public use. |
| `MEDIA_DIR` | Media root inside the container (default `/data/media`). |
| `TELEGRAM_BOT_TOKEN` | Optional server-wide Telegram bot; empty keeps per-user bots available. |
| `DEFAULT_TEXT_*` | Boot/deploy text fallback: `PROVIDER`, `BASE_URL`, `API_KEY`, `MODEL`, `JSON_MODE`. |
| `DEFAULT_AUDIO_*` | Boot/deploy audio fallback: `PROVIDER`, `BASE_URL`, `API_KEY`, `MODEL`, `LANGUAGE`. |

Administrators configure the live providers in **Administration → AI providers**; those values
override the environment fallbacks. Users configure only automation, review mode and custom AI
instructions in **Settings → AI**. `MNEMO_IMAGE` in
`.env` selects the prebuilt application image (default `:latest`); pin a tag or a
`:sha-<commit>` value for reproducible upgrades.

## Accounts and registration

The first registered account becomes an administrator. Later signups follow `ALLOW_REGISTRATION`
unless the administrator creates an invite (up to 100 uses, 1–90 day expiry) in
**Administration → Registration invites**. The runtime registration toggle in the admin area
overrides the environment value until it is changed again. There is no email delivery:
an administrator issues single-use reset links from **Administration → Users**.
