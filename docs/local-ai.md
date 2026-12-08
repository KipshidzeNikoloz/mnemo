# Local AI and providers

Text generation and audio transcription are configured independently in **Settings → AI
Providers**. Provider names are validated; keys are Fernet-encrypted and masked in API
responses. Per-user settings override the `DEFAULT_TEXT_*` / `DEFAULT_AUDIO_*` fallbacks in
`.env` (see [Configuration](configuration.md)).

## Text providers

- **OpenAI-compatible** (`openai_compatible`): works with `llama.cpp` (`llama-server`), Ollama,
  vLLM, LM Studio, LocalAI, OpenAI, OpenRouter, Groq and other `/v1`-style servers.
- **Anthropic** (`anthropic`): native Messages API with `x-api-key` and `anthropic-version`
  headers. The base URL may be blank (defaults to `https://api.anthropic.com/v1`); set the model
  ID explicitly. Anthropic is available for text only.

OpenAI-compatible notes:

- Base URL example: `http://host.docker.internal:8000/v1`.
- The API key is optional; blank omits the `Authorization` header for keyless local servers.
- Model is free text; **Fetch models** calls `GET <base_url>/models` (type the model manually if
  the server has no such endpoint).
- JSON mode: `auto` tries `response_format: {"type":"json_object"}` and retries once without it
  on HTTP 400/422; `prompt_only` never sends it; `json_object` always sends it.

A host-run `llama-server` must listen on `0.0.0.0` (not `127.0.0.1`) so the container can reach it:

```bash
llama-server -m model.gguf --host 0.0.0.0 --port 8000
```

## Audio providers

- **OpenAI-compatible audio** (`openai_compatible_audio`): posts multipart `file`, `model` and
  optional `language` to `<base_url>/audio/transcriptions`. Works with `audio.cpp`, the
  whisper.cpp server, faster-whisper, LocalAI, OpenAI Whisper, Groq and similar servers.
- **whisper.cpp native** (`whisper_cpp`): posts multipart `file` to `<base_url>/inference`.
- Host-run example: `whisper-server -m model.bin --host 0.0.0.0 --port 8081`, base URL
  `http://host.docker.internal:8081`, with `host.docker.internal` allowlisted.
- Every upload is transcoded to 16 kHz mono WAV first, so browser WebM/MP4 and Telegram OGG work.

Use **Test Text Connection** / **Test Audio Connection** to see HTTP status, latency and
discovered models. Diagnostics never echo the upstream response body. `AI_HTTP_TIMEOUT`
(default 180 seconds) bounds each call; raise it for slow local models.

## Local AI containers (optional example)

Inference servers are not started by the default compose file. To run models in containers on
the same Docker network, add services like these to your compose file (or run them separately):

```yaml
services:
  ollama:
    image: ollama/ollama:0.40.21
    restart: unless-stopped
    volumes:
      - ollama_data:/root/.ollama

  whisper:
    image: fedirz/faster-whisper-server:0.5.0-cpu
    restart: unless-stopped
    volumes:
      - whisper_data:/root/.cache/huggingface

volumes:
  ollama_data:
  whisper_data:
```

Allowlist the service names and recreate the app (`docker compose up -d`):

```dotenv
AI_ALLOWED_HOSTS=ollama,whisper
```

- Ollama (text): `http://ollama:11434/v1`, model e.g. `llama3.2`; pull it with
  `docker compose exec ollama ollama pull llama3.2`.
- faster-whisper (audio): `http://whisper:8000/v1`, model e.g. `Systran/faster-whisper-small`.

## Outbound endpoint policy (SSRF)

Custom provider URLs are checked before every save, test and model fetch. Loopback, link-local,
private, reserved, multicast and cloud-metadata addresses are rejected unless the host name, IP
or CIDR block is listed in `AI_ALLOWED_HOSTS`. Redirects are not followed; the default is
fail-closed, so intentionally local providers must be allowlisted:

```dotenv
# llama.cpp / whisper.cpp running on the Docker host
AI_ALLOWED_HOSTS=host.docker.internal

# Local Ollama / Whisper containers on the Docker network
AI_ALLOWED_HOSTS=ollama,whisper

# LAN inference server by IP or subnet
AI_ALLOWED_HOSTS=192.168.1.50,10.0.0.0/8
```

Host names are matched exactly (no wildcards); IP literals and resolved addresses are checked
against CIDR entries. Compose adds `host.docker.internal` via `extra_hosts` on Linux. Recreate
the app after changing this setting; remote providers should use HTTPS.

## Pipeline and review

New notes enqueue durable `processing_jobs` rows in PostgreSQL. `WORKER_CONCURRENCY` (default 2)
worker loops claim jobs with `FOR UPDATE SKIP LOCKED`, so one slow model does not stall other
users. Jobs retry transient 408/429/5xx/timeout failures up to three attempts, fail fast on
401/403/404, and chain `transcribe → enrich` once all audio clips finish. Each voice recording
gets its own transcription job; document attachments (`.txt`, `.md`, `.csv`, `.docx`) are read
and passed to enrichment. Image-only notes skip the LLM instead of inventing a summary. Titles
and summaries are always generated in English regardless of the source language; tags stay in
the note's language. In **Review before applying** mode, proposals land in
`notes.pending_suggestion` and appear in the review queue; auto-apply never overwrites a
manually written title. The composer's **Queue AI processing** toggle defers processing — use
**Run AI** later.
