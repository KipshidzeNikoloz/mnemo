# Reverse proxy and HTTPS

`MediaRecorder` and Geolocation require a secure context: `http://localhost` works, but LAN/WAN
access needs HTTPS. Put Caddy, Traefik or another TLS terminator in front of the app, forward `/`
to the app port, set `COOKIE_SECURE=true` in `.env`, and list the proxy addresses that may supply
`X-Forwarded-*` headers in `FORWARDED_ALLOW_IPS`.

The app port is published on `127.0.0.1` by default (`APP_BIND`), so a proxy on the same host can
reach it directly. If the proxy runs in Docker, use its container IP or the Docker network's
subnet. An empty `FORWARDED_ALLOW_IPS` trusts none; `*` is acceptable only when the published port
is reachable solely from the trusted proxy.

The proxy body limit must cover a note composed with several files: roughly
`MAX_UPLOAD_MB × MAX_FILES_PER_NOTE` plus multipart overhead (about 350 MB at the defaults).
A low limit rejects valid uploads before they reach the app; for a single file the app enforces
`MAX_UPLOAD_MB` itself.

## Caddy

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

With the app bound to `127.0.0.1:8080`, set in `.env` (use the proxy's actual address when it
differs):

```dotenv
COOKIE_SECURE=true
FORWARDED_ALLOW_IPS=172.16.0.0/12
```

## Traefik (v3, file provider)

Traefik also sets the `X-Forwarded-*` headers and supports a request-body cap through the
buffering middleware.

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
Traefik container IP. A mismatched value means rate limiting and generated absolute links see
the proxy address rather than the client, and the `https` scheme is ignored.

Recreate the app (`docker compose up -d`) after changing forwarded-address settings. See
[Configuration](configuration.md) for the full variable list.
