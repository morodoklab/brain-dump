# Brain Dump Handover

**Project:** `/home/kimhor/Projects/brain-dump`
**Target:** Zepp OS 2026 Global Online Hackathon, Connectivity track, closes 2027-01-15. Primary goal: working tool on Amazfit Bip 6 (iPhone host).
**Design spec:** `docs/superpowers/specs/2026-12-20-brain-dump-design.md`
**Implementation plan:** `docs/superpowers/plans/2026-12-20-brain-dump-implementation-plan.md`

## Done

- **Design decisions:** BYOK only (no server Groq key, no API token), fixed `BACKEND_URL` compiled into the app, title and summary only as JSON from the LLM, English only, audio deleted after success, watch keeps pending notes until the backend returns the note, Settings App holds the Groq key and note list, watch opens directly on the Record screen.
- **Task 3 probe passed on the Bip 6:** 6 s recording = 18000 bytes, 6 chunks of 3072 bytes, backend decoded to 6.56 s WAV. Fixture at `backend/test/fixtures/sample.opus`.
- **Backend Tasks 4-7 plus review fixes:** SQLite store, Groq Whisper plus chat JSON summary client with retries, `POST /notes` and `GET /notes`, idempotency on `clientNoteId`, BYOK `X-Groq-Key`, per-IP rate limit, 3 MB audio cap, failed audio under `data/failed/`, startup crash recovery, `trustProxy: '127.0.0.1'`, bounded `clientNoteId`, temp audio recovery, redaction test, optional `HOST` override for LAN testing.
- **App Tasks 8-12:** Side Service chunk reassembly and upload, notes mirror in `settingsStorage` (max 100), `onRun` refresh; watch Record entry with timer, auto-stop 60 s, Discard confirm, mic permission; pending queue and auto-sync; Notes list; Processing progress and Retry/Later/Discard; Note detail and result; Settings App Groq key field (`config = { groqApiKey }`) and notes cards.
- **Agents:** project-only in `.claude/agents/`: `manager`, `backend-dev`, `zepp-dev`, `spec-reviewer`. Global CLAUDE.md says subagents go in the project's `.claude/agents/`.
- **Tracker:** row 10 is v1 implementation, dates 2026-12-03 / 2026-12-20 / 2026-12-24. Next-step text needs updating when work resumes.

**Latest commits:** `9804bc8` HOST override, `01d0f9b` backend hardening, `bea067e` app Tasks 8-12, `4cb5079` plan update.
**Tests and build:** `cd backend && npm test` gives 55 pass, 1 skipped (live Groq). `cd app && npm test` gives 17 pass. `cd app && npm run build` succeeds.

## Open issue

Real Groq call with the fixture returned `502 GROQ_FAILED` after about 900 ms. Auth was not rejected (not 401), so check the Whisper model `whisper-large-v3`, the chat model `llama-3.3-70b-versatile`, or the Groq response body. The key is in `/home/kimhor/Projects/brain-dump/.env`; do not print or commit it.

## App review findings for commit `bea067e` (spec-reviewer, not yet fixed)

1. High: notes cache load from Side Service keeps the oldest 50 notes when more than 50 exist. `app/page/notes/index.page.ts:334-341` merges remote notes newest-first one at a time, so each older note prepends and trims the newest. Dedupe, sort newest first, then slice 50.
2. High/security: `app/shared/config.ts` is `http://192.168.0.100:3000` and `isHttpsUrl` is never enforced; Side Service would send `X-Groq-Key` in cleartext to any `BACKEND_URL`. Release must use HTTPS and enforce it before attaching the key; LAN HTTP only in an explicit dev build.
3. Medium: `AUDIO_DONE` uses the ZML default 60 s timeout (`app/utils/sync.ts:225-233`) while backend processing can exceed it; pass a longer timeout (for example 120000 ms).
4. Low/spec drift: background multi-note sync shows only "Sending i of N"; per-note chunk progress is not wired (spec 5.2 asks for it).
5. Low: `failStart` in `app/page/record/index.page.ts` does not stop the recorder on the 2.5 s timeout; a late START event leaves the recorder running while UI is idle.
6. Low/platform: `@zeppos/zml@0.0.43` needs API_LEVEL 3.6, while `app.json` declares `minVersion` 3.0. Bip 6 (4.2) works; decide whether to raise `minVersion` to 3.6. Also verify note page scroll with an 80-word summary on device.

## Local state and gotchas

- Local test backend may still be running on `127.0.0.1:3000` with `DATA_DIR=/tmp/brain-dump-e2e` (pid was 163195). Stop with `pkill -f "node src/server.js"` if still alive.
- Uncommitted: `README.md` (older user edits), `app/shared/config.ts` (temporary `BACKEND_URL = 'http://192.168.0.100:3000'` for LAN probe), `IMG_0923.PNG`, `IMG_0924.PNG` untracked. Local LAN IP is `192.168.0.100`.
- **Zeus 1.10.3 does not transpile TypeScript:** always run `cd app && npm run build` (tsc then `zeus build`). Use `npm run build:js` before `zeus dev`.
- `zeus dev` overwrites `app/.gitignore` with its template and writes `sim-debug.log` into `app/`. Restore `app/.gitignore` after using it.
- **ZML BasePage drops top-level custom properties on `this`.** Store per-page fields in the BasePage `state` object and mutate fields (`this.state.model`, `this.state.widgets`), never reassign `this.state`. Update widgets with full `hmUI.prop.MORE` options (geometry, style, text); partial `MORE` and `prop.TEXT` did not refresh.
- App metadata: `appId: 1143038`, `vender: miralabkh`, permission `device:os.mic` required for Recorder.
- Simulator debugging: start `/opt/simulator/simulator --no-sandbox`, run `zeus dev -t "Amazfit Bip 6"` to push a build, then kill `zeus dev` to stop its rebuild loop. Device screen is the qemu X window (`DISPLAY=:0 import -window <id> ...`). Simulator Recorder API is unavailable, so recording must be tested on the real watch. XTest clicks did not reach the qemu window.
- iPhone reached the laptop backend over plain LAN HTTP during the probe. Backend needs `HOST=0.0.0.0` for LAN access; default is `127.0.0.1`.

## Next steps

1. Debug the `502 GROQ_FAILED` with a direct Groq call, fix model name or request, run the opt-in live test with `TEST_GROQ_API_KEY`.
2. Get or rerun `spec-reviewer` on app commit `bea067e`; fix blocking findings.
3. End-to-end device test: start backend with `HOST=0.0.0.0 DATA_DIR=/tmp/brain-dump-e2e npm start` in `backend/`; `cd app && npm run build`; run `zeus preview -t "Amazfit Bip 6"`; enter the Groq key in Brain Dump settings inside the Zepp app; record a note and verify Processing, title and summary on watch and in the Settings App notes list. Then test offline pending sync, mid-upload airplane mode, auto-stop, discard, missing or invalid key.
4. Task 13: deploy backend on VPS with systemd and HTTPS reverse proxy, set `BACKEND_URL` in `app/shared/config.ts` to the hosted HTTPS URL, rebuild and reinstall.
5. Task 14: full device checklist, measure timings, rewrite `README.md` to match the spec (fix old TransferFile, PWA, action items, tags, and BYOK wording), update tracker row and next step.
