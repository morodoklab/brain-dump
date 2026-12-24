# Brain Dump: Implementation Plan

**Date:** 2026-12-20
**Design spec:** `docs/superpowers/specs/2026-12-20-brain-dump-design.md`
**Status:** ready to execute, task by task, in order

## Ground rules

- Read the design spec before starting. When code and spec disagree, stop and fix the spec or the code, not both silently.
- TDD for backend and for pure shared helpers: failing test first, minimal implementation, refactor.
- Never commit `.env`, audio recordings, or any Groq key. `.gitignore` already covers them.
- Commit messages: no `Co-Authored-By`, no Claude or Anthropic attribution.
- No em dashes in prose you write.
- Device steps are marked **[USER]**. The watch, the phone Zepp app, and the VPS need you; pause and ask when a task reaches one.
- ZML BasePage drops top-level custom properties on `this`: store page fields inside the `state` object in BasePage options and mutate them (`this.state.model`), never reassign `this.state`. Update widgets with full `hmUI.prop.MORE` options (geometry + style + text).
- Pinned versions: `@zeppos/zml@0.0.43`, `@zeppos/device-types` latest at install time. Node 20+ (local is v24.19.0, npm 12.0.2, `zeus` is installed, the Linux simulator is at `/opt/simulator`, ffmpeg is available).
- Zeus CLI 1.10.3 only bundles `.js` entries and does not transpile TypeScript. Always build the Mini Program with `npm run build` in `app/` (runs `tsc` to emit JS, then `zeus build`), and run `npm run build:js` before `zeus dev`. Generated `.js` files next to `.ts` sources are gitignored.

## Target file layout

```
backend/
  package.json
  .env.example
  src/
    config.js
    server.js
    app.js        Fastify app factory, routes, rate limit, error mapping
    audio.js      custom OPUS container parse + opusscript decode + WAV writer
    groq.js       Whisper and chat calls, retries, validation
    store.js      SQLite schema and queries, idempotency
  test/
    fixtures/sample.opus      real Bip 6 recording captured in Task 3
    health.test.js
    store.test.js
    audio.test.js
    groq.test.js
    notes.test.js
    live.test.js              opt-in, TEST_GROQ_API_KEY
  deploy/
    brain-dump.service
    Caddyfile.example
    DEPLOY.md

app/
  package.json
  app.json
  app.js
  tsconfig.json
  icon.png
  assets/default.s/icon.png
  shared/
    config.ts       BACKEND_URL constant
    messages.ts     ZML method names and payload types
    note.ts         Note type
    notes.ts        pure helpers: merge notes, error classification, message mapping
    pending.ts      pure helpers: pending queue add/remove/status, clientNoteId
    chunk.ts        pure helpers: chunk slicing and base64 encoding
  utils/
    storage.ts      LocalStorage wrappers (pendingNotes, notesCache)
    recorder.ts     Recorder lifecycle wrapper
    sync.ts         chunk sender, AUDIO_DONE, retry classification, sync queue
    format.ts       time formatting, note time labels
  page/
    home/
    record/
    processing/
    note/
  app-side/index.ts
  setting/index.ts
  test/             node:test for pure helpers (Node 24 TypeScript type stripping)
```

## Phase A: Scaffold (Task 1 and Task 2)

### Task 1: Backend scaffold and `/health`

**Files:** `backend/package.json`, `backend/src/config.js`, `backend/src/app.js`, `backend/src/server.js`, `backend/test/health.test.js`, `backend/.env.example`

**Steps**

1. Create `backend/package.json` with `"type": "module"`, scripts `"start": "node src/server.js"`, `"test": "node --test"`, `"test:live": "LIVE_GROQ=1 node --test test/live.test.js"`.
2. Install dependencies: `fastify better-sqlite3 opusscript wav`. No dotenv package; use `node --env-file=.env` for local dev and systemd `EnvironmentFile` on the VPS.
3. Write `test/health.test.js` first: build the app with `buildApp({ config: testConfig })` and `app.inject({ method: 'GET', url: '/health' })` expects `200` and `{ ok: true }`.
4. Implement `src/app.js` exporting `buildApp(deps)` (Fastify instance, routes registered, no listen). `src/server.js` reads config and listens on `PORT`. `src/config.js` reads env with defaults: `PORT=3000`, `DATA_DIR=./data`, `DB_PATH=${DATA_DIR}/brain-dump.db`, `GROQ_LLM_MODEL=llama-3.3-70b-versatile`, `RATE_LIMIT_PER_HOUR=20`. No `GROQ_API_KEY`, no `API_TOKEN`.
5. `backend/.env.example` lists those five variables with safe defaults and no secrets.

**Verify:** `cd backend && npm test` passes; `node src/server.js` plus `curl localhost:3000/health` returns `{"ok":true}`.

**Commit:** `feat(backend): scaffold Fastify service with health endpoint`

### Task 2: Mini Program scaffold and placeholder Home

**Files:** `app/package.json`, `app/app.json`, `app/app.js`, `app/tsconfig.json`, `app/icon.png`, `app/assets/default.s/icon.png`, `app/page/home/index.page.ts`, `app/page/home/index.page.s.layout.ts`, `app/shared/config.ts`, placeholder `app/app-side/index.ts` and `app/setting/index.ts`

**Steps**

1. Create the Zeus TypeScript layout. `app/package.json` dependencies: `"@zeppos/zml": "0.0.43"`; devDependencies: `@zeppos/device-types`, `typescript`.
2. `app/app.json`: `configVersion: v3`, app name "Brain Dump", `appType: "app"`, `apiVersion.minVersion: "3.0"` (compatible and target 3.0), permissions `["data:os.device.info", "device:os.local_storage"]` (microphone permission code added in Task 3 from the runtime error), target `default` with pages `["page/home/index.page"]`, `app-side` path `app-side/index`, `setting` path `setting/index`, `platforms: [{ "st": "s", "dw": 390 }]`, `designWidth: 390`. Set `appId` and `vender` before any device preview; use a placeholder until the Open Platform app exists.
3. Keep the icon at `app/icon.png` and copy it to `app/assets/default.s/icon.png`; the build fails if the shape folder icon is missing.
4. `app/shared/config.ts`: export `BACKEND_URL`. Use a localhost URL during development and a comment stating it is replaced with the hosted HTTPS URL in Task 13.
5. Placeholder Home page renders title "Brain Dump" and a disabled "Record" widget inside `try/catch` that shows the error message on screen (page errors are silent otherwise).
6. Minimal placeholder Side Service `AppSideService(BaseSideService({}))` and Settings App `AppSettingsPage({ build() { return View({}, [Text({}, 'Brain Dump')]) } })`.

**Verify:** `cd app && npm install`, `npm run build` succeeds, and `npm run build:js` then `zeus dev -t "Amazfit Bip 6"` (simulator running at `/opt/simulator/simulator`) shows the Home page. Pin the ZML version and stay on 0.0.43 if a newer release breaks `qjsc`.

**Commit:** `feat(app): scaffold Zepp OS Mini Program with placeholder home page`

## Phase B: Risk probe (Task 3, go or no-go)

### Task 3: Record on the watch, stream chunks, decode on the backend

**Goal:** prove the whole risky pipeline on real hardware before building screens: Bip 6 Recorder output, base64 chunk transfer over ZML, reassembly in the Side Service, custom container decode, WAV output.

**Files:** temporary probe page `app/page/record/` (becomes the real Record page later), temporary probe handler in `app/app-side/index.ts`, `backend/src/audio.js`, `backend/test/audio.test.js`, temporary dev route `POST /dev/capture` in `backend/src/app.js`, `backend/test/fixtures/sample.opus`

**Steps**

1. **Backend decode first (TDD).** `audio.js` exports:
   - `parseContainer(buffer)` returning an array of Opus payload buffers. Loop: read `UInt32BE` length at `pos`, skip 4-byte header at `pos + 4`, take payload at `pos + 8` of length `len`, advance `pos += 8 + len`. Throw `AudioFormatError` on truncated or zero-length packets.
   - `decodeToWav(buffer)`: `OpusScript(16000, 1, OpusScript.Application.AUDIO)`, decode each payload, concatenate PCM, wrap with `wav` Writer or a 44-byte RIFF header helper. Return `{ wav, pcmBytes, durationSec }`.
   Write unit tests using `opusscript` encoder output wrapped in the custom container (no device needed), plus truncated and garbage inputs that must throw `AudioFormatError`.
2. **Dev capture route.** Add `POST /dev/capture` only when `DEV_CAPTURE=1`: accepts `{ audioBase64 }`, writes bytes to `backend/test/fixtures/sample.opus`, returns `{ bytes }`. This route is removed at the end of this task.
3. **Generic chunk path.** Implement in the Side Service the real `AUDIO_CHUNK` reassembly and `AUDIO_DONE` that, during this task only, posts the assembled base64 to `/dev/capture` and replies with `{ bytes }` instead of calling Groq. On the watch, the probe page records on tap, stops on tap, reads `data://note-<ts>.opus` with `readFileSync`, converts to base64, and sends 3072-byte chunks sequentially with `this.request`.
4. **Permission probe.** On first record attempt, if the runtime throws "authorization not obtained", add the named permission code to `app.json.permissions` and rebuild. Record the final code in `app.json`.
5. **[USER] Device run.** Build with `zeus preview`, ask the user to scan the QR in developer mode, record a 5 to 10 second English test note speaking clearly ("testing one two three, this is a brain dump probe"), and stop. Confirm the backend saved the fixture with a plausible size.
6. **Decode the fixture.** Run `decodeToWav` on `sample.opus`; confirm WAV duration is close to the spoken length and PCM is non-empty. Add a fixture test to `audio.test.js` that decodes it and checks duration between 3 and 15 seconds.
7. **Measure and decide.** Record file size, chunk count, and total send time in the commit message. Decision rule: a 60 second note must transfer in under 60 seconds. If 3072-byte chunks are too slow or unreliable, try 4096, then 2048, and update the spec's chunk size before moving on.
8. Remove the `/dev/capture` route and the probe upload branch. Keep the fixture.

**Verify:** `npm test` passes including the fixture test; the recorded measurements are in the commit message.

**Commit:** `feat(backend): decode Zepp OPUS container to WAV with real device fixture`

## Phase C: Backend (Tasks 4 to 7)

### Task 4: SQLite store

**Files:** `backend/src/store.js`, `backend/test/store.test.js`

**Steps**

1. Tests first with a temp DB path: schema creates `notes` with the columns from the spec, `client_note_id` unique; `insertProcessing`; `findByClientNoteId`; `markReady`; `markFailed`; `list({ limit })` newest first by `created_at`; `resetStaleProcessing()` turns leftover `processing` rows into `failed`.
2. Implement `createStore({ dbPath })` with `better-sqlite3`, WAL mode, `CREATE TABLE IF NOT EXISTS`, and row mapping between snake_case columns and camelCase objects. API response objects omit nothing except internal fields; `status` is included.

**Verify:** `npm test -- test/store.test.js`.

**Commit:** `feat(backend): add SQLite notes store with idempotency queries`

### Task 5: Groq client

**Files:** `backend/src/groq.js`, `backend/test/groq.test.js`

**Steps**

1. Tests with an injected fake `fetch`:
   - `transcribe(wav, apiKey)`: multipart POST to `https://api.groq.com/openai/v1/audio/transcriptions`, model `whisper-large-v3`, `language=en`, header `Authorization: Bearer <key>`, 30 s timeout via `AbortSignal.timeout`. Retries up to 2 times on 429, 5xx, and network errors with 500 ms then 1500 ms backoff. Returns transcript text. Empty or missing text throws `NoSpeechError`.
   - Groq 401 throws `GroqAuthError`.
   - Other exhausted failures throw `GroqError`.
   - `summarize(transcript, apiKey)`: POST to `/openai/v1/chat/completions` with `GROQ_LLM_MODEL`, `response_format: { type: 'json_object' }`, temperature 0.2. Prompt asks for JSON `{ "title": string, "summary": string }` with title at most 8 words and 60 chars, summary 2 to 4 sentences and at most 80 words, English only, no invented facts. Parses and validates; on invalid JSON or validation failure retries once; then throws `InvalidSummaryError`.
2. Implement `createGroqClient({ fetchImpl = fetch, model, sleep })` so tests can inject a fake fetch and a no-op sleep. Never log the API key or request headers.
3. Add `test/live.test.js` guarded by `LIVE_GROQ=1` and `TEST_GROQ_API_KEY`: one short WAV of silence or a fixture, expects transcription plus valid summary. Skipped by default.

**Verify:** `npm test` passes; mocked tests never touch the network.

**Commit:** `feat(backend): add Groq Whisper and summary client with retries and validation`

### Task 6: Notes API

**Files:** `backend/src/app.js`, `backend/test/notes.test.js`

**Steps**

1. Tests first, with mocked Groq client, temp store, fixed clock, and `buildApp` injection:
   - `POST /notes` with valid body and `X-Groq-Key` returns 201 `{ note }` with title, summary, transcript, status ready; key passed to both Groq calls; decoded bytes match fixture audio; failure `data/failed/<clientNoteId>.opus` is absent on success.
   - Duplicate with same `clientNoteId` returns 200 and the same note without a second Groq call.
   - Concurrent duplicate waits for the in-flight promise and makes one Groq call total.
   - Failed row is reprocessed on retry with the same `clientNoteId`.
   - Missing `X-Groq-Key` returns 428 `GROQ_KEY_MISSING` and Groq is never called.
   - Groq 401 maps to 401 `GROQ_KEY_INVALID`; exhausted Groq errors map to 502 `GROQ_FAILED`; empty transcript maps to 422 `UNDECODABLE_AUDIO`; malformed body 400 `INVALID_BODY`; decoded audio over 3 MB 413 `TOO_LARGE`; invalid container 422.
   - Per-IP rate limit with `RATE_LIMIT_PER_HOUR=2`: third request returns 429 `RATE_LIMITED`; check happens after key presence and before decode.
   - Failed processing writes raw audio to `data/failed/<clientNoteId>.opus`; success writes no file.
   - `GET /notes?limit=` ordering, limit cap, and empty list.
   - Log capture test: the `X-Groq-Key` value never appears in logs. Configure Fastify logger with `redact: ['req.headers["x-groq-key"]']`. Register `trustProxy: '127.0.0.1'` (not `true`, which lets clients spoof the leftmost `X-Forwarded-For` value) so `req.ip` is the client address appended by the local reverse proxy. Prune expired rate-limit buckets.
2. Implement route handlers in `buildApp({ config, store, groq, clock, logger })`. Error body shape always `{ "error": { "code": string, "message": string } }`. Codes: `GROQ_KEY_MISSING`, `GROQ_KEY_INVALID`, `RATE_LIMITED`, `INVALID_BODY`, `TOO_LARGE`, `UNDECODABLE_AUDIO`, `GROQ_FAILED`, `INTERNAL`.
3. Rate limiter: in-memory fixed window keyed by `req.ip`, one hour, configurable count. Keep it in a small module inside `app.js` or `src/rateLimit.js`.

**Verify:** `npm test` passes.

**Commit:** `feat(backend): add idempotent notes API with BYOK and rate limiting`

### Task 7: Server startup and local smoke test

**Files:** `backend/src/server.js`, `backend/src/config.js`, `backend/.env.example`

**Steps**

1. `server.js`: run `store.resetStaleProcessing()` on start; build app with real store, Groq client, and config; listen on `0.0.0.0` (or `127.0.0.1`, see deploy) `PORT`.
2. Local smoke: start server with `node --env-file=.env src/server.js`, curl `/health`, curl `POST /notes` without key expecting 428, and with a fake key expecting 401 or 502.

**Verify:** commands produce the expected statuses; no key appears in stdout.

**Commit:** `feat(backend): add server entrypoint and env configuration`

## Phase D: Side Service (Task 8)

### Task 8: Side Service core

**Files:** `app/shared/messages.ts`, `app/shared/note.ts`, `app/shared/notes.ts`, `app/app-side/index.ts`, `app/test/notes.test.ts`, `app/test/pending.test.ts`

**Steps**

1. Pure helpers in `app/shared/notes.ts` with `node:test` tests (Node 24 runs erasable-syntax TS directly):
   - `parseConfig(raw)`: returns `{ groqApiKey }` or null when missing or empty.
   - `mergeNote(list, note, limit)`: replace by `clientNoteId` or prepend, trim to 100.
   - `classifyError(status, code)`: `config` for 401 `GROQ_KEY_INVALID`, 428 `GROQ_KEY_MISSING`; `retryable` for network, 408, 429, 5xx, 502; `permanent` for 400 `INVALID_BODY`, 413, 422. Also map to user-facing messages: config key missing "Add Groq API key in Zepp app settings", invalid key "Groq API key rejected. Check settings", rate limited "Too many notes right now. Try again later", generic retryable "Could not reach the backend. Try again.".
   - `isHttpsUrl(url)`: true for `https://`, plus `http://localhost` or `http://127.0.0.1` only when a dev flag is passed.
2. Side Service `BaseSideService` handlers:
   - `AUDIO_CHUNK`: reassemble in memory keyed by `clientNoteId`; store `{ total, received, chunks }`. `seq === 0` resets. Validate `seq < total`, `total > 0`, chunk base64 decodes. Track last activity; a 60 s timer or check on each request drops entries idle over 5 minutes. Reply `{ ok: true }`.
   - `AUDIO_DONE`: validate config first (`parseConfig`). If missing, reply error `{ kind: 'config', message }` so the watch keeps pending. Check assembled size ≤ 3 MB (413 equivalent, permanent). Check received chunks count equals total and every seq present. POST `${BACKEND_URL}/notes` with headers `Content-Type: application/json` and `X-Groq-Key: config.groqApiKey`, body `{ clientNoteId, recordedAt, audioBase64 }`. Use `fetch({ url, method, headers, body })` (ZML host form) or global fetch; verify on device. Always normalize reply body: `typeof res.body === 'string' ? JSON.parse(res.body) : res.body`.
   - On 200/201 `{ note }`: write `mergeNote(existing, note, 100)` to `settingsStorage` key `notes`, reply `{ note }`, and `this.call({ type: 'NOTE_READY', note })`.
   - On error: reply `{ error: { kind, code, message } }` from `classifyError`. Never log the key or body audio.
   - `GET_NOTES`: reply `{ notes }` parsed from `settingsStorage` key `notes` (default `[]`).
   - `onRun`: call `GET ${BACKEND_URL}/notes?limit=100`; on success replace `settingsStorage` `notes` with the list. Keep existing on failure.
3. Config shape in storage: key `config` = JSON `{ "groqApiKey": "..." }`. Read it fresh on each `AUDIO_DONE` so Settings App edits take effect without restart.

**Verify:** `cd app && node --test test/*.test.ts` passes; `npm run build` succeeds.

**Commit:** `feat(side-service): reassemble audio, upload with BYOK, mirror notes`

## Phase E: Watch app (Tasks 9 to 11)

### Task 9: Watch utilities and state helpers

**Files:** `app/shared/pending.ts`, `app/shared/chunk.ts`, `app/test/pending.test.ts`, `app/utils/storage.ts`, `app/utils/recorder.ts`, `app/utils/sync.ts`, `app/utils/format.ts`

**Steps**

1. Pure helpers with tests:
   - `newClientNoteId(now, randomHex4)` returns `note-<epochMs>-<4 hex>`.
   - Pending queue operations: `addPending(list, entry)`, `removePending(list, clientNoteId)`, `setPendingStatus(list, id, status)`, `pendingCount`, cap 20.
   - BLE chunking: `splitChunks(bytes, 3072)` and `chunkToBase64(chunk)`. Use the recipe's `Buffer.from(readFileSync({ path }))` approach; if `Buffer` is missing in the device runtime, add a small base64 encoder and test it.
   - `formatElapsed(seconds)` as `mm:ss`; `formatNoteTime(iso)` as `Dec 20, 21:40`.
2. Storage wrappers use `LocalStorage` from `@zos/storage`: keys `pendingNotes` (default `[]`), `notesCache` (default `[]`, max 50). Recorder wrapper owns `create(id.RECORDER)`, `setFormat(codec.OPUS, { target_file })`, start/stop event promises, and permission failure handling.
3. `utils/sync.ts`: `syncPending(page, { onProgress, onBanner })` loops pending notes with `status === 'pending'` oldest first. For each: check file exists with `statSync`, stream chunks with `this.request({ method: 'AUDIO_CHUNK', ... })`, then `AUDIO_DONE`. Map the reply: success removes pending, deletes the `.opus`, inserts the note into `notesCache`, returns it; permanent error sets status `failed`; config or retryable error leaves it pending and stops the queue for that note. A mutex flag prevents two sync runs at once.

**Verify:** `cd app && node --test test/*.test.ts` passes.

**Commit:** `feat(app): add pending queue, chunking, storage, and sync helpers`

### Task 10: Home and Record pages

**Files:** `app/page/home/index.page.ts`, `app/page/home/index.page.s.layout.ts`, `app/page/record/index.page.ts`, `app/page/record/index.page.s.layout.ts`, `app/page/processing/`, `app/app.js`

**Steps**

1. **Notes list (entry point decided in Task 11; app opens directly on the Record screen per user request):** sync banner text slot, note list rows (title + local time) from `notesCache`, pending rows on top with "Waiting for phone" or "Failed, tap to discard". On `onInit` (re-runs on every return) load `notesCache` into BasePage `state` fields (`this.state.model`; mutate fields, never reassign `this.state`), request `GET_NOTES` if a side reply comes, update cache, then call `syncPending` when pending notes exist. Tap a ready row pushes the note page in list mode. Record access: if pending count is 20, disable and show the cap message. Handle permission denial with a visible message.
2. **Record:** create recorder on page init; start on page entry (or via an explicit Start button on the page; keep tap-only control per spec: Home Record tap starts immediately on the record screen). Timer via `setInterval` updating a TEXT widget each second with `formatElapsed`; red REC dot; big Stop; smaller Discard with a confirm modal (`createModal` from `@zos/interaction`). Auto-stop at 60 s by calling the same stop routine. Stop: `recorder.stop()`, wait for STOP event, write pending entry (`newClientNoteId`, path, `new Date().toISOString()`, status `pending`) to LocalStorage before navigating, then push processing page with params. On `onDestroy` while recording or before navigation completes, stop the recorder and persist the pending entry (do not lose audio). Discard deletes the file with `rmSync` and returns to Home.
3. **app.js:** on `onCreate`, cleanup orphan `.opus` files in `data://` that have no pendingNotes entry (list directory with `readdirSync`, compare paths). Create a new unique filename per recording (`note-<timestamp>.opus`).
4. Use `px()` everywhere, wrap `build()` in `try/catch` showing the error on screen while developing, and keep widget options native-friendly (integers, no undefined handlers).

**Verify:** simulator shows Home and Record; timer counts; Stop writes pending entry; Discard confirm works. Then `zeus preview` on the Bip 6: record short note online and offline.

**Commit:** `feat(app): add home and record pages with timer, auto-stop, and pending queue`

### Task 11: Processing, Note pages, and sync integration

**Files:** `app/page/processing/index.page.ts`, `app/page/processing/index.page.s.layout.ts`, `app/page/note/index.page.ts`, `app/page/note/index.page.s.layout.ts`, `app/utils/sync.ts`

**Steps**

1. **Processing page:** receives `clientNoteId`, `path`, `recordedAt`, plus queue index and total when part of a multi-note sync. Runs the chunk send itself with progress updates: phase "Sending N / M" with a progress bar made of two `FILL_RECT` widgets (dynamic width via `setProperty`), then "Transcribing...". On success push the note page in result mode with the note (or read from cache by `clientNoteId`). On offline, show "Saved. Will send when phone is near" then return Home. On retryable or config error, show message plus Retry and Later buttons. On permanent error, show message plus Discard (confirm) only.
2. **Note page:** modes `result` and `detail`. Shows title, formatted recorded date/time, summary in a scrollable area (`SCROLL_VIEW` or page scroll; check on device that 80 words fit or scroll cleanly). Result mode: Done button returns to the Record screen or notes list as decided in Task 11. Detail mode: back button. On failure states, the retry/later/discard controls live here or on Processing; keep one implementation and route both through a shared renderer.
3. **Auto-sync on Home:** Home banner "Sending 1 of 3" while `syncPending` runs; each note streams via the Processing page or through a shared progress callback while Home stays up. Pick the simpler path that shows per-note progress on the watch and verify it on device.
4. **BLE reconnect:** while Home is open, subscribe to `@zos/ble` connection status changes; when connected and pending notes exist, start `syncPending` automatically. Unsubscribe in `onDestroy`.
5. **NOTE_READY:** handle `onCall` one-way message from the Side Service: if Home or Note is open, refresh the list from cache; ignore when page destroyed.
6. **Device checklist part 1 [USER]:** online capture 15 s; 60 s auto-stop; offline capture then sync on open; airplane mode mid-upload then resend without duplicate; backend stopped then Retry; kill Zepp app mid-processing then reopen; discard flow.

**Verify:** all part 1 device checks pass; fix any UI sizes or scroll issues found.

**Commit:** `feat(app): add processing and note pages with full sync and retry flow`

## Phase F: Settings App (Task 12)

### Task 12: Settings App

**Files:** `app/setting/index.ts`, optional helper in `app/shared/notes.ts`

**Steps**

1. `build(props)` reads `config` JSON from `props.settingsStorage` and `notes` JSON (default `[]`).
2. Card 1 "Groq API key": `TextInput` with `settingsKey: 'groqKeyDraft'` and explicit `subStyle` (height, width 100%, border, radius, padding, background), hint "Required. Use your own Groq API key." Save button reads `groqKeyDraft`, trims it, writes `config = JSON.stringify({ groqApiKey })`, and shows saved status via a `settingsStorage` key or the button label rendering. Show a warning Text when the saved config has no key. Do not write storage inside `build`.
3. Card 2 "Notes": map `notes` newest first to `View` cards with title, date/time from `recordedAt`, and summary text. Single vertical `View` with bottom padding; no delete or edit controls.
4. Keep the visual layout explicit: cards use `View` with background, borderRadius, padding. Section descriptions render after children, so do not rely on them.

**Verify:** `npm run build` succeeds. **[USER]** Open the Mini Program settings inside the Zepp app on the phone, save a Groq key, confirm the warning disappears, and confirm notes appear after a recording syncs; clear the key, record, confirm the pending add-key message, restore key, retry.

**Commit:** `feat(app): add settings app with Groq key form and notes list`

## Phase G: Deploy and finish (Tasks 13 and 14)

### Task 13: Deployment artifacts and VPS deploy

**Files:** `backend/deploy/brain-dump.service`, `backend/deploy/Caddyfile.example`, `backend/deploy/DEPLOY.md`, `app/shared/config.ts`

**Steps**

1. `brain-dump.service`: `WorkingDirectory=/opt/brain-dump/backend`, `ExecStart=/usr/bin/node src/server.js`, `EnvironmentFile=/opt/brain-dump/backend/.env`, `Restart=on-failure`, dedicated non-root user, `DATA_DIR=/var/lib/brain-dump` (DB and failed audio paths). Bind to `127.0.0.1:3000` so only the reverse proxy reaches it.
2. `Caddyfile.example`: `brain-dump.example.com { reverse_proxy 127.0.0.1:3000 }` with a comment to adapt to the existing reverse proxy (nginx snippet optional).
3. `DEPLOY.md`: install Node 20+, copy backend, `npm ci --omit=dev`, create `/var/lib/brain-dump` owned by the service user, create `.env` with `PORT=3000`, `DATA_DIR=/var/lib/brain-dump`, `GROQ_LLM_MODEL`, `RATE_LIMIT_PER_HOUR=20` (no key), enable systemd unit, TLS via reverse proxy, `curl https://<domain>/health`.
4. **[USER]** Confirm VPS host, domain, and SSH access. Deploy, set `BACKEND_URL` in `app/shared/config.ts` to the HTTPS domain, rebuild, reinstall via `zeus preview`.
5. Smoke on VPS: `/health` returns ok; `POST /notes` with no key returns 428; a real note from the Bip 6 with the user's Groq key returns a title and summary.

**Verify:** smoke checks pass from the VPS and a real device note completes end to end.

**Commit:** `feat(backend): add systemd and reverse proxy deployment files`

### Task 14: Full QA, docs, and tracker

**Steps**

1. Run the complete device checklist from spec section 9, including Settings App key tests and iOS/Android background behavior notes.
2. Measure and note actual timings: 15 s and 60 s note upload, transcription plus summary latency.
3. Update `README.md` to match the spec: replace the `TransferFile` step with base64 chunks over BLE, remove the PWA and action items/tags mentions, describe the Zepp app note list, BYOK setup, fixed backend URL, Settings App field, and the "open the watch app to sync" limitation. Fix the status line to match reality. Commit the README separately (`docs: update README to match brain-dump design`).
4. Tracker: move `/home/kimhor/Projects/PROJECT-TRACKER.md` to v1 implementation and set `start_date` at Task 1's first code commit (done in that turn). Update `last_commit_date` on every commit day and update the next step at the end of Task 14 to what remains (device QA, demo).
5. Final commit; report what passed, what was not tested on hardware, and any remaining risks.

## Suggested commit sequence

1. `feat(backend): scaffold Fastify service with health endpoint`
2. `feat(app): scaffold Zepp OS Mini Program with placeholder home page`
3. `feat(backend): decode Zepp OPUS container to WAV with real device fixture`
4. `feat(backend): add SQLite notes store with idempotency queries`
5. `feat(backend): add Groq Whisper and summary client with retries and validation`
6. `feat(backend): add idempotent notes API with BYOK and rate limiting`
7. `feat(backend): add server entrypoint and env configuration`
8. `feat(side-service): reassemble audio, upload with BYOK, mirror notes`
9. `feat(app): add pending queue, chunking, storage, and sync helpers`
10. `feat(app): add home and record pages with timer, auto-stop, and pending queue`
11. `feat(app): add processing and note pages with full sync and retry flow`
12. `feat(app): add settings app with Groq key form and notes list`
13. `feat(backend): add systemd and reverse proxy deployment files`
14. `docs: update README to match brain-dump design`

## Definition of done for v1

- Backend tests pass locally with mocked Groq; opt-in live test passes with a real key.
- On the Bip 6, a 15 s and a 60 s note recorded with the phone nearby produce title and summary on the watch and in the Settings App list.
- A note recorded with the phone away is saved pending, syncs automatically when the watch app is opened with the phone in range, and is not duplicated after a mid-upload disconnect.
- Missing key and invalid key show the right message and keep the note pending; permanent errors offer Discard only.
- The backend on the VPS has no Groq key in its environment; a note works using only the key entered in the Settings App.
- `.env` and any audio remain untracked in git.
