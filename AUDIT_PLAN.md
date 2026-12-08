# Self-Hosted Journaling App — Full Audit & Prioritized Improvement Plan

**Audit date:** 2026-12-08  
**Live target:** `http://127.0.0.1:18080`  
**Repository:** `C:\Users\kipsh\journaling-docker-3`  
**Audit mode:** read-only source inspection plus live browser/API testing by six independent personas: one Testing Specialist, three UI/UX Experts, and two Self-Hosting Users.

No repository source, configuration, or existing user data was modified during the audit. Test data created in the live app is explicitly labeled and listed in Appendix B.

## 1. Executive summary

The application has a strong functional core: note creation, Markdown, tags, comments, attachments, voice/audio attachment handling, calendar references, map pins, spaces, review/trash workflows, export/import, admin controls, and a substantial backend test suite are present and generally work. The live UI is coherent and responsive on the tested desktop/mobile viewports, and the audit found no confirmed remote code execution, authentication bypass, or data exposure through the tested public routes.

The main risks are operational and data-integrity related rather than catastrophic: runtime settings can silently override deployment hardening, user deletion can orphan shared-space ownership, imports can partially commit while reporting failure, custom AI headers are stored in plaintext, and the admin backup is easy to mistake for a complete disaster-recovery snapshot. Several UX paths also fail silently or mislead users: AI queueing is enabled without a configured provider, `/date` parsing can consume ordinary Markdown links, and map/search filters can return misleading empty states.

### Top five issues

1. **High — Deleting a user can orphan a shared space.** `backend/app/api/v1/admin.py:347-368` reassigns `Space.created_by` but does not create an owner `SpaceMember`; the deleted owner membership cascades away. A sole-owner space can become unmanageable. Live deletion was not exercised because it is destructive; the code path is verified.
2. **Medium — Runtime registration override silently defeats `ALLOW_REGISTRATION=false`.** `/admin` showed registration enabled while `.env:9` says false; the database setting overrides the environment and the UI does not show the conflict. The first account is also unconditionally admin without a bootstrap token/CLI.
3. **Medium — Failed imports partially commit.** `backend/app/services/export_service.py:784-813` and `backend/app/services/notes_service.py:338` create notes one at a time; a later invalid note returned `422` while an earlier note remained in the journal.
4. **Medium — Custom AI headers can contain plaintext credentials.** `text_custom_headers`/`audio_custom_headers` are returned and stored verbatim in `users.ai_settings`, included in backups, and are not Fernet-encrypted or masked.
5. **Medium — Admin backup is presented as a complete backup but is not restorable as one.** It omits password hashes, sessions, reset tokens, and invites; restored users receive unusable password hashes, and there is no in-app restore flow.

## 2. Prioritized plan

Effort: **S** = less than 0.5 day, **M** = 0.5–2 days, **L** = more than 2 days.

### A. Critical bugs and security

| ID | Severity | Effort | Location | Finding / evidence | Suggested fix |
|---|---|---:|---|---|---|
| **SEC-01** | Medium | S/M | `/admin`; `.env:9`; `backend/app/services/auth_service.py:91-96`; `backend/app/api/v1/admin.py:211-227`; `frontend/src/features/admin/AdminPage.tsx:971-1021` | Runtime DB registration state overrides `ALLOW_REGISTRATION=false`. The admin checkbox was checked; an unauthenticated registration request reached conflict validation (`409`) instead of the disabled-registration gate. The UI does not show environment-vs-database state. | Show source and effective value separately; warn on mismatch; require explicit confirmation/audit log before changing runtime registration. Consider making environment authoritative unless an admin explicitly enables an override. |
| **SEC-02** | Medium | M | `backend/app/services/auth_service.py:191-214`; `README.md:31` | The first account is always created as admin, even with registration disabled. A fresh instance exposed before operator bootstrap can be claimed by the first visitor. Exploitation is conditional and **unverified** live. | Add a one-time bootstrap token, CLI admin creation, or loopback-only first registration; document the bootstrap procedure and invalidate the token after use. |
| **SEC-03** | Medium | S/M | `backend/app/services/ai_settings_service.py:35-36,162-190,237-239`; `frontend/src/features/settings/AIProvidersTab.tsx:569-578`; `backend/app/api/v1/admin.py` backup | Custom AI headers are arbitrary strings and are stored/returned verbatim, including in `users.ai_settings` and backup JSON. Values such as `Authorization` or `x-api-key` can therefore leak. | Encrypt sensitive header values at rest, mask them in responses, redact them in backups/logs, or explicitly prohibit credential-bearing headers and document the limitation. |
| **SEC-04** | High | M | `backend/app/api/v1/admin.py:347-368`; `backend/app/db/models.py:150-176`; `backend/app/services/spaces_service.py:68-72,194,241,258` | User deletion reassigns `Space.created_by` but does not promote the replacement to an owner `SpaceMember`. Owner-only operations rely on membership, so a sole-owner space can become orphaned. Live deletion was not exercised. | In the same transaction, create/update the replacement owner membership; reject deletion or require an explicit transfer when no replacement owner exists; add a regression test. |
| **SEC-05** | Medium | S | `.env:3-4`; `backend/app/config.py:79-115`; `backend/app/security/sessions.py:145-155`; `README.md:54` | This deployment runs `ENVIRONMENT=production` with `COOKIE_SECURE=false`; production validation does not warn. The cookie was observed as `HttpOnly`, `SameSite=Lax`, `Secure=false`. Exploitation is **unverified**; local HTTP makes the setting expected for this audit. | Emit a prominent startup warning (or fail in production unless an explicit local-development override is set); document that HTTPS deployments must use `COOKIE_SECURE=true`. |
| **SEC-06** | Medium | M | `backend/app/services/export_service.py:784-813`; `backend/app/services/notes_service.py:338`; `/api/v1/export/import` | A two-note JSON import with a valid first note and invalid second `entry_date` returned `422`, but the first note remained committed (`[AUDIT-USER2] partial-import probe 1`). | Make import one transaction or use a non-committing create path; validate the complete payload before writing; report created/skipped counts and roll back on failure. |
| **SEC-07** | Medium | M | `/admin`; `backend/app/services/server_settings.py:12,30`; `backend/app/api/v1/admin.py:184,219-220`; `frontend/src/features/admin/AdminPage.tsx:932-956` | `send_images_to_llm` is persisted but has no consumer in the AI/attachment pipeline. The UI promises future multimodal behavior and displays Save/unsaved state, but source grep found only admin read/write paths. Persistence after clicking Apply was **unverified**. | Either implement image forwarding in the provider/worker path or rename the control to “Reserved for future multimodal support” and remove claims that it currently controls behavior. Add explicit saved-state feedback. |
| **SEC-08** | Medium | M | `/admin` Backup; `frontend/src/features/admin/AdminPage.tsx:860-875`; `backend/app/api/v1/admin.py:490-517`; `README.md:454-498` | The UI calls the ZIP a backup for upgrades/moves, but it omits password hashes, sessions, reset tokens, and invites. Restored users get unusable password hashes and there is no in-app restore. | Rename it “content archive” unless it is expanded; provide a tested full DR workflow (`pg_dump`/volume snapshot plus media), restore CLI/UI, and clearly document password/account recovery limitations. |
| **BUG-01** | Medium | M | `backend/app/common/dateparse.py:15,55-68,117-135`; `frontend/src/components/notes/MarkdownBody.tsx:10,52-61`; `/calendar` | `/date` parsing consumes ordinary Markdown links after the date. Body `/date 2026-11-20 with an [external link](https://example.com)` rendered one calendar link containing the link text/URL and no external anchor. A separate test showed `/date 2026-12-20. #tag` produced no date ref. | Parse only a bounded date expression/label, stop at punctuation/Markdown link boundaries, preserve trailing text, and add parser/UI regression tests for links, punctuation, tags, and wikilinks. |
| **BUG-02** | Medium | M | `backend/app/common/notes.py:51-79`; note `[AUDIT-USER1] First daily entry (edited)` | Removing `#edited-tag` from the body and saving left the tag chip attached. `sync_note_derived()` inserts date refs/tags but does not remove stale manual `NoteTag` links. | Make body-derived tag sync remove manual links no longer present, while preserving explicitly attached/AI tags according to a documented source policy; test edit/remove/re-add behavior. |
| **BUG-03** | Low | S | `frontend/src/components/composer/Composer.tsx:493`; `backend/app/api/v1/notes.py:400`; `frontend/src/components/notes/NoteEditModal.tsx` | Empty note creation is blocked, but clearing the body in Edit and saving returned `200`, producing a title/tag-only note. | Apply the same content invariant to PATCH and the edit modal, or explicitly allow title-only notes with a visible rule. |
| **BUG-04** | Medium | M | `frontend/src/components/notes/NoteCard.tsx:232-239`; `/`; `/settings` AI Providers; `backend/app/services/job_service.py:95-96,125-126` | “Queue AI processing” is checked by default while both provider base URLs/models are empty. Four notes and a `Run AI` click produced no jobs; Jobs showed zero entries and no user-facing explanation. The exact no-job cause was **unverified** in the UI report. | Detect “AI not configured” before queueing; show a clear composer warning and post-click explanation; either disable queueing or create a visible “not configured” status. Add a setup link to AI Providers. |
| **BUG-05** | Medium | S/M | `frontend/src/features/map/MapPage.tsx:68-75,159-162,228-236`; `/map` | Inverted From/To dates sent `date_from=2026-12-20&date_to=2026-12-01`, returned zero notes, and displayed “Add a location to a note” despite located notes existing. | Validate `from <= to` before querying, show an inline error, and do not present a misleading empty state. Apply the same validation to feed/calendar filters. |
| **BUG-06** | Low | S | `frontend/src/features/settings/SpacesTab.tsx:40,80,181,360`; `/settings?tab=spaces` | Invalid join and invalid member-add errors remained simultaneously visible as unrelated banners. | Scope errors to the action that produced them and clear stale errors when a new operation starts. |
| **BUG-07** | Low | S | `frontend/src/features/settings/DataTab.tsx`; `/settings?tab=data` | Import picker is labeled “Export file”; success says “Imported 1 notes.” | Rename to “Import file” and pluralize counts correctly. |
| **BUG-08** | Medium | S/M | `backend/app/main.py:33`; `frontend/src/components/notes/MarkdownBody.tsx:18-30,83-90`; feed note `[AUDIT-UI2] Markdown formatting sample` | Markdown accepts remote images, but CSP `img-src` blocks them. The rendered image had `naturalWidth=0` and a request failure with no explanation. | Either support a documented allowlist/proxy for remote images with a fallback, or reject external image Markdown at authoring/render time with a clear message. Preserve CSP safety. |
| **BUG-09** | Low | S | `frontend/src/components/notes/NoteEditModal.tsx`; `/settings?tab=profile` | Change-password fields have no show/hide controls or individual accessible names, unlike login. | Add accessible show/hide toggles and explicit labels/autocomplete semantics. |
| **BUG-10** | Low | S | `frontend/src/components/notes/NotePage.tsx:17-23`; `/notes/<id>` | “Back to feed” resets scroll to top; browser Back restored the prior feed scroll. | Preserve feed scroll state or use history-aware restoration. |

### B. Unfinished features

| ID | Severity | Effort | Location | Finding / evidence | Suggested fix |
|---|---|---:|---|---|---|
| **UNF-01** | Medium | M | `/admin`; `backend/app/services/server_settings.py`; `frontend/src/features/admin/AdminPage.tsx:932-956` | Image-to-LLM setting is dead code with a persuasive UI. It should not be presented as an active privacy/control switch. | Implement the multimodal path or clearly mark it as reserved/future and remove active-control wording. |
| **UNF-02** | Medium | M/L | `/admin`; `backend/app/api/v1/admin.py:490-517`; `README.md:454-498` | Content archive is not a full DR backup and has no in-app restore. | Add a complete backup/restore workflow, or rename/reframe the current archive and document `pg_dump` + media-volume recovery. |
| **UNF-03** | Medium | M | `/`; `frontend/src/components/composer/Composer.tsx`; `backend/app/services/job_service.py` | AI queueing is enabled by default even when no provider is configured, and failures are silent. | Add provider readiness state, queue warnings, and visible job/not-configured outcomes. |
| **UNF-04** | Low | S/M | `/admin`; `frontend/src/features/admin/AdminPage.tsx:757-767`; `README.md:39-41,388-405,407-498` | Admin claims “server health” but shows no health status, logs, version, or upgrade/rollback procedure. `/api/v1/health` works but is not surfaced. | Add health/status/version cards, recent error/job summaries, and an upgrade/rollback runbook. |
| **UNF-05** | Medium | S | `/settings?tab=profile`; `frontend/src/features/settings/ProfileTab.tsx` | Sessions are listed but non-current devices are all labeled “Session” with no browser/device/IP context; two sessions had identical minute-level timestamps. | Store/display user-agent, approximate IP, device label, last-seen time, and a session fingerprint; allow renaming/revoking confidently. |
| **UNF-06** | Low | S | `/settings?tab=data`; `frontend/src/features/settings/DataTab.tsx` | Import UI and backup language are not fully aligned with actual restore/DR guarantees. | Add format/version metadata, preview/dry-run, conflict handling, and explicit account/password limitations. |

### C. Missing features

| ID | Severity | Effort | Location | Finding / evidence | Suggested fix |
|---|---|---:|---|---|---|
| **FEAT-01** | Medium | M | All routes/settings; source search found no reminder/notification implementation | No scheduled journaling reminder, prompt schedule, streak, or notification settings. The on-demand Prompt button works, but daily journaling has no nudge. | Add opt-in local/browser notifications or email/Telegram reminders, timezone-aware scheduling, quiet hours, and a visible disable control. |
| **FEAT-02** | Medium | M | `/settings?tab=profile`; `backend/app/security/sessions.py` | Users cannot identify which device a session belongs to. | Add device/browser/IP metadata and last activity; show current-session details and safe revoke confirmation. |
| **FEAT-03** | Medium | M/L | `/admin`; `backend/app/services/auth_service.py`; `README.md` | No safe bootstrap/CLI admin mechanism exists for a fresh internet-exposed instance. | Add one-time bootstrap token or CLI admin creation, with rotation and audit logging. |
| **FEAT-04** | Medium | M | `/admin`; `backend/app/api/v1/admin.py`; `README.md` | No complete restore path for the archive operators are encouraged to download. | Add verified restore tooling/UI, or make the archive explicitly non-DR and provide a separate full backup path. |
| **FEAT-05** | Low | M | `/`; `frontend/src/components/notes/MarkdownBody.tsx`; `backend/app/main.py` | Remote Markdown images are accepted but unsupported by CSP, with no authoring feedback. | Add an explicit remote-image policy, proxy/allowlist, or safe fallback/placeholder. |
| **FEAT-06** | Low | M | `/settings?tab=profile`; `frontend/src/features/settings/ProfileTab.tsx` | No visible session/device management beyond generic rows. | Add session labels, last-seen, revoke-all-others confirmation, and session creation history if useful. |

### D. UX improvements

| ID | Severity | Effort | Location | Finding / evidence | Suggested fix |
|---|---|---:|---|---|---|
| **UX-01** | Medium | S | `frontend/src/components/layout/Sidebar.tsx:77-84,95`; `/` | Space switcher does not close on Escape, keeps focus on trigger, and declares `aria-haspopup="listbox"` despite buttons/links. | Use a menu/dialog pattern, close on Escape, move focus into the popup, restore focus on close, and correct ARIA roles. |
| **UX-02** | Medium | S | `frontend/src/components/layout/Sidebar.tsx:271-279,299-306`; `frontend/src/index.css:49-50` | Search helper/placeholder contrast measured 2.40–2.52:1 light and 3.65–3.94:1 dark. | Increase contrast to at least 4.5:1 for body/helper text and avoid 10px low-contrast copy. |
| **UX-03** | Medium | S | `frontend/src/components/ui/Modal.tsx:41-54`; edit modal/lightbox | Dialogs set `aria-modal` but do not move focus inside on open; initial Tab goes to background controls. | Focus the dialog heading/close button, trap focus, restore trigger focus, and ensure background content is inert. |
| **UX-04** | Medium | M | `frontend/src/components/composer/MarkdownToolbar.tsx:78-82,98-107`; `frontend/src/components/composer/Composer.tsx:343-359` | Bold/italic actions nest markers instead of toggling; Ctrl+Z is lost after toolbar edits; Link leaves the URL placeholder unselected. | Implement toggle-aware formatting, preserve native undo/history where possible, and select the inserted URL placeholder reliably. |
| **UX-05** | Medium | S | `frontend/src/components/notes/NoteEditModal.tsx`; note `[AUDIT-UI2]` | Tag changes save immediately, so Cancel appears to discard edits but cannot roll them back. | Either make tag edits transactional with the modal or rename Cancel/close and explain immediate persistence; provide undo. |
| **UX-06** | Medium | S | `/settings?tab=profile`; `frontend/src/features/settings/ProfileTab.tsx` | Other sessions are indistinguishable and can be revoked accidentally. | Add device metadata and a confirmation naming the session. |
| **UX-07** | Medium | S/M | `/map`; `/`; filter components | Inverted dates produce misleading “no notes/located notes” copy; feed already has a date-range error but map does not. | Share one date-range validator and render “Invalid date range” with a Clear action. |
| **UX-08** | Low | S | `frontend/src/features/calendar/CalendarPage.tsx:105-127`; `/calendar` at 320px | Calendar header overflows by 2px and pushes Today outside the viewport. | Allow wrapping or reduce control widths at narrow breakpoints. |
| **UX-09** | Low | S | `frontend/src/components/layout/AppShell.tsx:11`; desktop 1440px | Main content is capped at 768px, leaving large unused gutters on wide screens. | Use a responsive max width for feed versus data-heavy calendar/map/admin pages; preserve readable line length. |
| **UX-10** | Low | S | `frontend/src/features/admin/AdminPage.tsx:300-301`; `/admin` at 320px | User table scrolls horizontally with no visible affordance; Actions are off-screen. | Add a mobile card layout or visible scroll cue/shadow and sticky action column. |
| **UX-11** | Low | S | `frontend/src/components/layout/ShortcutHelp.tsx:9-18,51-125`; sidebar/header | Shortcut dialog is only reachable via undocumented `?`; no visible help button. | Add a visible `?`/keyboard-help control and mention it in onboarding. |
| **UX-12** | Low | S | `frontend/src/features/attachments/AttachmentsPage.tsx:37-42,240`; `/attachments` | Audio cards span two columns, leaving half-row gaps; document cards stretch with dead space. | Use a responsive masonry/card layout or avoid forcing full-width audio cards in a two-column grid. |
| **UX-13** | Low | S | `frontend/src/features/settings/DataTab.tsx:132-138`; `/settings?tab=data` | Import picker says “Export file.” | Rename and use consistent import/export terminology. |
| **UX-14** | Low | S | `frontend/src/features/settings/ProfileTab.tsx`; `/settings?tab=profile` | Change-password inputs lack visibility toggles and explicit accessible names. | Match login password controls and add confirmation feedback. |
| **UX-15** | Low | S | `frontend/src/components/composer/AudioRecorder.tsx:62-70,133-137`; `/` | Recorder permission request has no pending/permission/error state; managed Chromium `getUserMedia` remained pending. Recording itself is **unverified**. | Show requesting-permission, denied, unavailable, and error states; keep Stop/Discard visible once recording starts. |
| **UX-16** | Low | S | `frontend/src/components/layout/Sidebar.tsx:248-252,305`; search | Hint says Enter is required while results are debounced and update without Enter. | Make the hint accurate and show a clear Search/Clear affordance. |
| **UX-17** | Low | S | `frontend/src/components/composer/Composer.tsx:336-341` | Long entries become a nested 360px scroll area with no expand/fullscreen affordance. | Add an expand/fullscreen mode or adaptive height. |
| **UX-18** | Low | S | mobile bottom nav; `/` at 390px | Seven abbreviated labels and very small hit targets; touch interaction itself was **unverified** in emulation. | Increase target sizes, prioritize primary destinations, and use a More menu for secondary items. |
| **UX-19** | Low | S | `frontend/src/components/notes/NoteComments.tsx`; note detail | Comment toggle’s accessible name is only its count (`0`); edit-comment Cancel leaves edited text in the new-comment box. | Add `aria-label="Show comments (N)"`, reset edit state on Cancel, and announce count changes. |
| **UX-20** | Low | S | `/`; location search | English `Tbilisi` search returned a Georgian-only label (`თბილისი, საქართველო`) on the note card. | Prefer localized English/user-language display names or show both names. |
| **UX-21** | Low | S | `/`; note feed | Remote Markdown image failures show a broken icon with no explanation. | Add a safe fallback and an explicit external-image policy. |

### E. Code quality and refactoring

| ID | Severity | Effort | Location | Finding / evidence | Suggested fix |
|---|---|---:|---|---|---|
| **CODE-01** | Medium | M | `backend/app/services/export_service.py`; `backend/app/services/notes_service.py` | Import uses a committing create path per note, making atomicity difficult. | Introduce a transaction-scoped create/import service and validate all records before commit. |
| **CODE-02** | Medium | S/M | `backend/app/services/ai_settings_service.py`; backup/export code | Secret handling covers API keys but not custom headers. | Centralize secret classification/encryption/masking for all credential-bearing fields. |
| **CODE-03** | Medium | M | `backend/app/api/v1/admin.py`; `backend/app/services/spaces_service.py`; `backend/app/db/models.py` | User deletion and space ownership are split across reassignment and membership logic. | Encapsulate “transfer ownership/delete user” in one service with transaction and invariant tests. |
| **CODE-04** | Medium | M | `frontend/src/components/composer/MarkdownToolbar.tsx`; `Composer.tsx` | Formatting helpers are not toggle/history aware and selection restoration is fragile. | Extract a pure, tested markdown-edit utility with undo/selection semantics. |
| **CODE-05** | Medium | S | `frontend/src/components/ui/Modal.tsx`; Lightbox; edit modal | Focus management is inconsistent across dialogs. | Build one focus-trap/restore primitive and reuse it. |
| **CODE-06** | Low | S | `frontend/src/features/settings/SpacesTab.tsx` | Independent error states accumulate stale messages. | Use operation-scoped error state or a centralized mutation-error store. |
| **CODE-07** | Low | S | `frontend/src/features/settings/DataTab.tsx`; `ProfileTab.tsx` | Copy and labels diverge from backend behavior. | Add UI contract tests for labels, counts, and mutation outcomes. |
| **CODE-08** | Low | S | `frontend/src/components/notes/NotePage.tsx`; `frontend/src/App.tsx` | Route metadata/scroll behavior is not centralized. | Add route-level title/scroll restoration handling. |

### F. Deployment and documentation

| ID | Severity | Effort | Location | Finding / evidence | Suggested fix |
|---|---|---:|---|---|---|
| **OPS-01** | Medium | S | `.env:3-4`; `backend/app/config.py`; `backend/app/security/sessions.py` | Production can run with non-Secure cookies without a warning. | Add startup validation/warning and an explicit local-development override. |
| **OPS-02** | Medium | S/M | `/admin`; `.env:9`; `backend/app/api/v1/admin.py` | Environment registration policy and runtime DB policy can disagree silently. | Surface both values, show last modifier/time, and document precedence. |
| **OPS-03** | Medium | M | `/admin`; `backend/app/api/v1/admin.py`; `README.md:454-498` | Backup copy implies complete DR while omitting auth/session state and password hashes. | Provide a tested full backup/restore runbook and label the current ZIP accurately. |
| **OPS-04** | Low | S/M | `/admin`; `README.md:39-41,388-405,407-498` | Admin “server health” claim has no health/log/version UI; upgrade/rollback guidance is incomplete. | Add health/version/log summaries and an upgrade/rollback section. |
| **OPS-05** | Low | S | `docker-compose.yml`; README | Postgres image is not pinned to an immutable digest/tag in the observed deployment; external service tags and rollback behavior need documentation. | Pin image versions/digests and document tested upgrade/rollback steps. |
| **OPS-06** | Low | S | `.github/workflows/ci.yml`; `frontend/e2e/smoke.spec.ts` | E2E is opt-in and skipped without secrets/variable; default CI does not exercise login/feed. | Seed a deterministic test account in CI, unskip the authenticated smoke, and gate on `vars.RUN_E2E` only for environments that cannot run Docker. |
| **OPS-07** | Low | S | `README.md`; `frontend/e2e`; `backend/tests` | Documentation should explicitly distinguish verified live behavior, unverified microphone/AI/provider paths, and test-data cleanup. | Add an audit/operations appendix with environment assumptions and recovery steps. |

### G. Testing

| ID | Severity | Effort | Location | Finding / evidence | Suggested fix |
|---|---|---:|---|---|---|
| **TEST-01** | Low | M | `frontend/package.json`; `frontend/vitest.config.ts`; `frontend/src/**/*.test.tsx` | Frontend unit coverage is limited to three files: `MarkdownBody.test.tsx`, `TagChip.test.tsx`, and `AuthPage.test.tsx`. Composer, edit modal, comments, feed URL state, settings, Trash, admin, and export/import lack unit tests. | Add focused RTL tests for validation, keyboard behavior, mutation feedback, route state, dialogs, and accessibility. |
| **TEST-02** | Low | M | `frontend/e2e/smoke.spec.ts`; `.github/workflows/ci.yml` | Only two Playwright tests exist; the authenticated test skips without `E2E_EMAIL`/`E2E_PASSWORD`, and the whole job is opt-in. | Seed credentials in CI and add one full journey: login → note/attachment/tags → search/filter → calendar/map → review/jobs → export/import → trash/restore. Add mobile and console/network assertions. |
| **TEST-03** | Low | S/M | `backend/pyproject.toml`; `frontend/vitest.config.ts`; CI | No `pytest-cov` or `@vitest/coverage-v8`, no coverage thresholds, and no coverage report in CI. Backend has 14 test files/87 test functions, but actual critical-path coverage is unmeasured. | Add coverage tooling, publish reports, and set thresholds for auth, RBAC, uploads, imports, worker, admin, and key UI flows. |
| **TEST-04** | Medium | M | `backend/tests`; `backend/app/services/export_service.py`; `backend/app/api/v1/admin.py`; `backend/app/services/notes_service.py` | Existing tests do not cover the observed partial-import failure, user-delete/space-owner invariant, custom-header secret handling, map inverted dates, `/date` Markdown-link boundary, or session device metadata. | Add regression tests for every High/Medium finding before implementation changes. |
| **TEST-05** | Low | M | `backend/tests`; live browser | Voice capture/transcription, true 30-day session expiry, populated AI review flows, and destructive admin operations remain unverified in this environment. | Add browser/API fixtures with a fake audio device, fake AI provider, controllable clock/session expiry, and isolated admin test tenants. |

## 3. Suggested order of work

### Phase 0 — Immediate correctness and safety

1. Fix **SEC-04** user deletion/space ownership invariant.
2. Make **SEC-06** import atomic and add a rollback regression test.
3. Fix **SEC-01** registration precedence and show environment/runtime mismatch; add **SEC-02** bootstrap protection.
4. Encrypt/mask **SEC-03** custom AI headers and redact them from backups/logs.
5. Correct **BUG-01** `/date` boundaries and **BUG-02** stale hashtag removal.
6. Add **BUG-05** map/feed date-range validation and **BUG-03** edit-content consistency.
7. Make **BUG-04** AI readiness/no-op state visible; do not silently queue when no provider is configured.
8. Correct **SEC-05** production cookie warning and **SEC-08** backup wording.

### Phase 1 — High-value UX and accessibility

1. Fix Markdown toolbar toggling, undo, and link selection (**UX-04**).
2. Add shared dialog focus management (**UX-03**).
3. Fix space-switcher semantics/Escape and contrast (**UX-01/UX-02**).
4. Add session device metadata and safer revoke controls (**UNF-05/FEAT-02**).
5. Fix import labels/counts, password visibility, stale errors, comment semantics, and mobile layouts.
6. Add explicit external-image behavior (**BUG-08/FEAT-05**).

### Phase 2 — Data ownership and operations

1. Implement a complete, tested backup/restore path or clearly separate content archive from DR (**SEC-08/UNF-02/FEAT-04**).
2. Add health/version/log/status surfaces and upgrade/rollback documentation (**UNF-04/OPS-04**).
3. Add bootstrap/admin audit controls and runtime-setting provenance.
4. Add optional reminders/notifications (**FEAT-01**) only after core data and recovery paths are stable.

### Phase 3 — Test and documentation hardening

1. Add backend regression tests for all High/Medium findings.
2. Add frontend unit tests for composer, edit modal, comments, filters, settings, Trash, admin, and export/import.
3. Make authenticated Playwright smoke deterministic in CI; add mobile and console/network assertions.
4. Add coverage tooling/thresholds and publish reports.
5. Update README with exact deployment assumptions, restore procedures, test-data policy, and unverified external integrations.

### Dependencies

- **SEC-06** import atomicity should precede any UI promise of safe import.
- **SEC-04** ownership transfer should precede destructive admin-user tests.
- **SEC-03** secret classification should precede backup/export changes.
- **BUG-01** parser changes should precede calendar and Markdown regression tests.
- **SEC-08** backup semantics should precede upgrade/rollback documentation.
- **BUG-04** provider-readiness state should precede AI queue defaults and review-flow tests.
- **TEST-04/TEST-05** should be added alongside fixes, not after all implementation work.

## 4. Audit coverage and limitations

### Verified

- Live app loaded at desktop and mobile viewports.
- Login, session clearing, invalid cookies, invalid UUID/404/422 paths, rate limiting, filters, uploads, export/import, Trash, comments, calendar, map, settings, spaces, admin surfaces, and several API error paths were exercised.
- Source inspection covered the relevant frontend/backend files named in findings.
- No JavaScript exceptions were observed in the QA run; the only reported network failure was the CSP-blocked external image.
- `/api/v1/health` returned `200` with database/media checks; `/docs`, `/redoc`, and `/openapi.json` returned `404`.
- AI SSRF guard rejected loopback and metadata targets in the operator audit; login rate limiting returned `429` after repeated failures.

### Unverified

- Real microphone capture and transcription in managed Chromium.
- AI title/summary/tag generation and populated review application because no provider was configured for the audit account.
- True 30-day session expiry.
- Destructive admin actions, including user deletion, because they could affect pre-existing accounts/spaces.
- Full Telegram bot pairing with a configured bot.
- Live persistence of the image-to-LLM flag after clicking Apply.
- Complete production deployment/upgrade behavior beyond source/config inspection.

## Appendix A — Persona reports merged

| Persona | Main coverage |
|---|---|
| Testing Specialist | Every reachable page/API edge cases, huge/special input, rapid actions, invalid sessions, uploads, filters, tests/tooling, test strategy |
| UI/UX Expert 1 | Navigation, layout, themes, responsive behavior, route/deep links, states |
| UI/UX Expert 2 | Composer, Markdown, voice, attachments, feed, comments, edit modal, review, lightbox, accessibility |
| UI/UX Expert 3 | Calendar, map, settings, AI providers, Telegram, spaces, attachments, review/jobs, admin, Trash, data/privacy |
| Self-Hosting User 1 | Daily journaling, first run, writing/editing, search, tags, dates, media, export/import, privacy, reminders |
| Self-Hosting User 2 | Operator setup, auth/security, admin, AI, Telegram, backups, storage, health, upgrades, documentation |

## Appendix B — Test data created in the live app

All entries were labeled. No pre-existing data was modified or deleted. The following remains unless noted otherwise:

### UI/UX Expert 1

- Note `[AUDIT-UI1] Navigation layout probe` — `7d933555-c805-4782-bffe-f25b7aa948d4`
- Tag `#auditui1`

### UI/UX Expert 2

- Note `[AUDIT-UI2] Markdown formatting sample` — `d142dad1-138b-4901-b455-77a4ab794c17`
- Note `[AUDIT-UI2] Attachment and lightbox test` — `75949136-c416-4370-b425-f1a73e03adab`
- Comment `[AUDIT-UI2] Comment interaction check`
- Tag `#auditui2-cancel`
- Uploaded files: existing screenshot `omp-sshots-15ecdeb3a33cd46f.png` and existing `README.md`

### UI/UX Expert 3

- Note `[AUDIT-UI3] Calendar reference note` — `3b81334a-5294-4a21-9172-ae65dd660c61`
- Note `[AUDIT-UI3] Map location note` — `f3bc72c8-93ef-4972-9436-a9e000392204`
- Note `[AUDIT-UI3] Untitled reference to [[note:…|Linked Note]]` — `8703266d-259a-43a0-bd0f-9005e306cb59`
- Note `[AUDIT-UI3] Trash restore test` — `053373ea-5b77-4c9b-86a7-514185f88057` (restored and active)
- Space `[AUDIT-UI3] Spaces Test` — `c230ecde-0eb9-42ba-964d-b17e76a3f3a7`
- Tag `#auditui3`

### Testing Specialist

- Note `[AUDIT-QA] Edge case review` — `c84faeab-524e-4447-a3fd-71a53d15f7d6`
- Two comments on that note
- Note `[AUDIT-QA] Location & attachment note` — `579c2049-1a2b-4539-9a96-f14b2ca1e4f2`
- Space `[AUDIT-QA] Shared Space` — `61331c08-d058-4b33-aa82-522db874ba1b`
- Note `[AUDIT-QA] Space note` — `59f72f96-3d36-4677-9e26-fbd8d49be7d6` (moved to Trash and restored)
- Note `[AUDIT-QA] Disposable entry` — `212d8504-cea0-4578-a651-70f75917ba43` (moved to Trash and permanently deleted)
- Imported note `[AUDIT-QA] Space note` — `b048fbea-0f5d-4ea6-b0ea-452a6c1d3f09`
- Tags `#auditqa`, `#hugeaudit`, `#specials`
- Rejected probes were not persisted.

### Self-Hosting User 1

- Note `[AUDIT-USER1] First daily entry (edited)` — `dc8bf01b-43fe-4183-9f5c-b75822c4f753`
- Note `[AUDIT-USER1] Backdated markdown check` — `ef96882d-a9fd-476f-8c17-b1b94bef1fb9`
- Note `[AUDIT-USER1] Photo and voice entry` — `12170dd2-0f75-42d2-bc18-d6fa4ccdd990`
- Note `[AUDIT-USER1] Location note` — `a77020db-4fbe-4d1e-8799-9409317aeb19`
- Imported duplicate `[AUDIT-USER1] First daily entry (edited)` — `f6141b87-ffdd-41a8-a13a-afa567c8607e`
- One comment on the location note
- Tags `#audit-user1-tag`, `#calm`, `#productive`, `#outings`, `#edited-tag` (the stale tag was intentionally left to document BUG-02)
- Temporary files were created outside the repository for upload/import testing.

### Self-Hosting User 2

- Registration invite `68uY6oRniGNpgVz5Ajk6GGUKO9MipGeaUtg-vjyGaM8` — created and revoked
- Note `[AUDIT-USER2] partial-import probe 1` — `cb8459a6-f907-4f52-bd36-51357e866283` — created by the failed-import probe, then moved to Trash and permanently deleted
- No other live test data remained from this persona.
