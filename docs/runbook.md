# Runbook

Symptom-first troubleshooting for a running deployment. Each entry says how to confirm the
cause and how to fix it. If the answer is not here, open a
[new issue](https://github.com/KipshidzeNikoloz/mnemo/issues/new/choose) with the output below.

Start with these three commands:

```bash
docker compose ps                  # is the app "healthy" or "unhealthy"?
docker compose logs --tail=100 app
docker compose exec app python -c "import urllib.request,json;print(json.load(urllib.request.urlopen('http://127.0.0.1:8080/api/v1/health')))"
```

## `Health check: media directory not writable: [Errno 13] Permission denied`

The health probe writes a temporary file into the media root (default `/data/media`). `[Errno 13]`
means the directory exists and is readable, but the app's uid cannot create files in it.

### Confirm

```bash
docker compose exec app id
docker compose exec app ls -ld /data/media
```

The image runs as a non-root user (`10001:10001` unless `PUID`/`PGID` say otherwise). A **bind
mount** does not inherit that ownership — the host directory's owner and mode apply, and Docker
creates a missing bind source as `root:root`, which the app cannot write.

### Fix

Match the host directory to the container user:

```bash
sudo chown -R 10001:10001 /path/to/your/media
```

or run the container as the directory's existing owner by setting `PUID`/`PGID` in `.env`:

```bash
sudo chown -R 1000:1000 /path/to/your/media
# .env
PUID=1000
PGID=1000
```

For the named volume `media_data` rather than a bind mount:

```bash
docker compose run --rm --user 0 --entrypoint chown app -R 1000:1000 /data/media
```

Then `docker compose up -d` (or just wait ~30s; the probe re-runs every health interval).
Rootless Docker, `userns-remap` and NFS/CIFS mounts remap or ignore uids — there, use the uid the
host actually reports, not `1000`.

## App container is `unhealthy` / health returns HTTP 503

Subscribe to the JSON body; it names the failing check:

```bash
curl -s localhost:8080/api/v1/health
# {"status":"unavailable","checks":{"database":"error","media":"ok"}}
```

- `database: error` — Postgres is unreachable or still starting: `docker compose logs postgres`,
  confirm `DATABASE_URL`/`POSTGRES_PASSWORD` agree. The probe times out after 5s.
- `media: error` — see the media section above.

An `unhealthy` container is **not** restarted by `restart: unless-stopped`; it keeps serving with
reduced function. Alert on the endpoint (Uptime Kuma, or an `autoheal` sidecar) rather than
assuming Docker will recycle it.

## Login succeeds but the session does not stick

`COOKIE_SECURE=true` over plain HTTP: browsers silently drop `Secure` cookies. Serve HTTPS via a
reverse proxy ([Reverse proxy](reverse-proxy.md)) or set `COOKIE_SECURE=false` for local HTTP
only. Behind a proxy, also set `FORWARDED_ALLOW_IPS` to the proxy address, otherwise the app
ignores `X-Forwarded-Proto` and treats the request as HTTP.

## Uploads are rejected

- **413** — file over `MAX_UPLOAD_MB`, or the user is over `STORAGE_QUOTA_MB`.
- **415** — MIME type outside the whitelist (images, PDF, text/markdown/CSV, DOCX, common audio),
  or the bytes do not match the declared type.
- **422** — a note already has `MAX_FILES_PER_NOTE` attachments, or the upload was empty.

All three are logged by the app with the request path.

## Jobs never finish (AI summaries, transcripts)

Check the admin **Jobs** area, then `docker compose logs app | grep -i worker`. `WORKER_CONCURRENCY`
sets the number of in-process Postgres job loops. A job stuck on an unreachable AI endpoint
blocks for `AI_HTTP_TIMEOUT` (default 180s) — see [Local AI](local-ai.md) for endpoint and
`AI_ALLOWED_HOSTS` checks.

## Telegram bot not answering

`Telegram polling lock is held by another app replica` in the logs means a second worker or
container owns the advisory lock; only one replica polls. Per-user bots need no inbound ports;
a missing or failed server-wide `TELEGRAM_BOT_TOKEN` disables only the server bot.

## Making a change

Open an issue with the bug template, branch from `main`, and send a pull request (the template
asks for root cause and verification evidence). `main` is protected: CI — backend tests, ruff,
frontend build/tests and the Playwright smoke — must pass before merge.
