## What and why

<!-- One or two sentences: the change and the problem it solves. -->

Closes #

## Root cause

<!-- For fixes: why the old behaviour happened. Write "n/a" for features. -->

## Changes

<!-- Bullet per file or area, so a reviewer can follow the diff. -->

## Verification

Paste the commands you ran and their result — not a claim that it works.

```text
$ cd backend && uv run ruff check .
$ cd backend && uv run pytest
$ cd frontend && npm run lint && npm run build && npm run test:run
```

- [ ] Backend lint and tests pass (`ruff check`, `pytest`)
- [ ] Frontend lint, build and unit tests pass
- [ ] Stack verified end to end (`docker compose -f docker-compose.yml -f compose.dev.yml up -d --build`) when Docker, compose, entrypoint or migrations changed
- [ ] Docs updated (`README.md`, `docs/`) when behaviour, config or deployment changed
- [ ] No secrets, tokens or personal data in the diff or the logs pasted above

## Risk and rollback

<!-- What could break for existing deployments: migrations, env vars, volume layout, API shape. How to undo. -->
