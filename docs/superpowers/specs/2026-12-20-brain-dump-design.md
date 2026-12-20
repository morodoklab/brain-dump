# Brain Dump: Design Spec

**Date:** 2026-12-20
**Status:** agreed design, ready for implementation plan
**Target:** Zepp OS 2026 Global Online Hackathon, Connectivity track (closes 2027-01-15), with real daily use on an Amazfit Bip 6 as the primary goal.

## 1. Problem and goals

You have a thought while away from your phone: walking, driving, in the shower, before sleep. Reaching for the phone is enough friction that the thought is lost. Brain Dump turns the watch into a one-tap capture device: speak for up to a minute, and later, when the phone is near, the note is uploaded, transcribed, summarized, and readable on the watch and inside the Zepp app.

**Goals**

- Record short notes (10 to 60 seconds) on the watch with no phone nearby.
- Keep the audio on the watch until the backend has returned a finished note. Never lose a recording.
- Produce a short title and a 2 to 4 sentence summary in English.
- Read notes on the watch and in the Mini Program's Settings App inside the Zepp app.
- Keep all API keys out of the Mini Program and Side Service bundles.
- Support bring-your-own-key (BYOK): any user can paste their own Groq API key in the Settings App and use the hosted backend without the operator paying for their notes. The operator's server key is the fallback for personal use and the demo.

**Non-goals for v1** (see section 12)

- Khmer transcription or Khmer UI.
- Background sync without opening the watch app.
- Web/PWA list, action items, tags, editing, deletion, multi-user accounts.

## 2. Constraints from the platform

These are fixed by Zepp OS and shape every decision below.

- The watch has no HTTP client. Network access belongs to the Side Service, which runs inside the Zepp app on the phone. The phone must be connected over Bluetooth and have internet for upload.
- The Mini Program runs only in the foreground. The App Service is limited to 600 ms per execution and cannot stream BLE for the length of a note. Therefore upload starts only when the watch app is open (on launch, or on BLE reconnect while open).
- The watch Recorder produces OPUS at 16 kHz, mono, 16-bit PCM in a custom container: per packet, a 4-byte big-endian payload length, a 4-byte header, then the payload. It is not Ogg and `ffmpeg` cannot read it directly.
- `TransferFile` cannot be used for upload. It delivers a file to the Side Service, but the Side Service has no filesystem API and cannot read the bytes. Audio is streamed from the watch as base64 chunks over BLE messaging (ZML).
- The Side Service has no fs API but has persistent `settingsStorage`, shared with the Settings App. The Settings App is a fixed component tree rendered inside the Zepp app, not a webview: no clipboard API, no network, no custom HTML.
- Reference device: Amazfit Bip 6, Zepp OS 5.0, API_LEVEL 4.2, 390 x 450 square, 2 buttons. The build targets `minVersion` 3.0 (Recorder, ZML, Settings App).
- Pin `@zeppos/zml` to `0.0.43`; `0.0.50` does not compile with the bundled `qjsc` in zeus-cli 1.10.3.

## 3. Scope

**In v1**

- Watch Mini Program: record, timer, auto-stop, send progress, result, note list and detail, pending queue, local note cache.
- Side Service: chunk reassembly, backend upload with user-configured URL and token, notes mirror in `settingsStorage`, refresh from backend.
- Settings App: backend URL and token form; list of notes with title, date, summary.
- Backend on the user's VPS: Node service with Fastify, SQLite, OPUS decode with `opusscript`, Groq Whisper transcription, Groq chat model for title and summary, idempotent `POST /notes`.
- Tests, deployment unit, and manual device checklist.

**Out of v1**

- Khmer notes and Khmer text display. The database keeps a `language` column set to `en`.
- PWA or any web list.
- Action items and tags. The LLM returns title and summary only.
- Background or closed-app sync.
- Editing or deleting notes from watch or phone.
- Multi-user accounts, note sharing, per-user usage dashboards. Only the fallback rate limit is in v1.
- App Marketplace submission. Developer preview installs (`zeus preview`) are enough for the hackathon.

## 4. Architecture

```
app/                     Zepp OS Mini Program (TypeScript, Zeus CLI)
  app.json
  app.js
  page/home/             Record button, recent notes, sync banner
  page/record/           Running timer, REC indicator, Stop, Discard
  page/processing/       Chunk progress, then "Transcribing..."
  page/note/             Title, date/time, summary; result and retry states
  app-side/index.js      Side Service: chunks, upload, notes mirror
  setting/index.js       Settings App: config form, notes list
  shared/                message shapes, constants, note types
  utils/                 recorder, pending queue, api client
  assets/                per-target icons and images

backend/                 Node 20+ service
  src/server.js          Fastify app, auth, routes
  src/audio.js           custom OPUS container parse and decode to WAV
  src/groq.js            Whisper and chat calls with retries
  src/store.js           SQLite access, idempotency
  test/                  unit and route tests
  data/                  runtime: brain-dump.db, tmp/, failed/ (gitignored)

docs/superpowers/specs/  design specs
```

One repository, two deployables: the Mini Program (`zeus build` or `zeus preview`) and the backend (systemd service on the VPS behind an HTTPS reverse proxy).

### 4.1 Watch app

**Pages**

1. **Home.** Title, big **Record** button, sync banner when sending pending notes, and a list of recent notes newest first. Ready notes show title and local time, for example `Dec 20, 21:40`. Pending notes appear at the top with a "Waiting for phone" label. Tapping a note opens the note page; tapping Record goes to the record page and starts recording immediately. On page show: render `notesCache` immediately, request `GET_NOTES` from the Side Service if reachable and update the cache from the reply, then scan the pending queue and start sending oldest first.
2. **Record.** Elapsed timer `00:00` counting up every second, red REC indicator, big **Stop** button, smaller **Discard** with a confirm tap, hint "Auto-stops at 1:00". Auto-stop at 60 seconds. If the page is destroyed mid-recording (back gesture, navigation), treat it as Stop and save. Stop writes `data://note-<timestamp>.opus`.
3. **Processing.** Phase 1 shows "Sending N / M" with a progress bar while chunks go over BLE. Phase 2 shows "Transcribing..." while the backend runs. On success, replace with the note page. On retryable error, show "Retry" and "Later". On offline, show "Saved. Will send when phone is near" and return Home. Leaving the page does not cancel the upload; the Side Service finishes and saves the note, and the watch shows it on next open.
4. **Note.** Title, recorded date and time, summary in a scrollable text area. In result mode, a **Done** button; on failure, **Retry** and **Later**, or **Discard** for permanent errors. In list mode, a back button. Read-only.

**Recording control**

Tap Start and Stop on screen only. No hardware button binding in v1.

**Storage on the watch**

- `LocalStorage` key `pendingNotes`: array of `{ clientNoteId, path, recordedAt }`, cap 20 entries. At the cap, Record is disabled with a message to sync or discard pending notes.
- `LocalStorage` key `notesCache`: array of the last 50 ready notes (`id`, `clientNoteId`, `recordedAt`, `title`, `summary`) so the list works with the phone away.
- Audio files live in `data://`. A file is deleted only after the backend returns the finished note (or the user confirms Discard).
- `clientNoteId` is generated at stop time as `note-<epochMs>-<4 random hex chars>` and reused on every retry.

**Permissions**

Request microphone permission (Recorder) before the first recording and declare the required codes in `app.json`, including local storage and device info. If permission is denied, Home shows a clear message and Record stays disabled. Exact permission codes are confirmed during implementation against the runtime error.

**Layout**

Design against a 390 x 450 square canvas using `px()`. Per-shape layout files for square targets (`s`). Round targets (`r`) can be added after the Bip 6 flow works. Body text 22 to 30 px, titles 30 to 40 px, per the Zepp OS sizing guidance.

### 4.2 Side Service

Runs as a ZML `BaseSideService` inside the Zepp app.

**Configuration**

Stored in `settingsStorage` key `config` as JSON `{ "backendUrl": "https://...", "apiToken": "...", "groqApiKey": "..." }`, written by the Settings App. `groqApiKey` is optional. Nothing secret is compiled into the bundle.

**User-supplied Groq key.** When `groqApiKey` is non-empty, the Side Service sends it as the `X-Groq-Key` header on `POST /notes` only, over HTTPS. The backend uses it for that request's Whisper and chat calls and never stores or logs it. When it is empty, the backend falls back to its own `GROQ_API_KEY` environment value if one is configured. The Side Service keeps the key in `settingsStorage` on the user's phone; it never appears in URLs, logs, or the watch messages.

**Request handlers (from the watch)**

| Method | Params | Behaviour |
|---|---|---|
| `AUDIO_CHUNK` | `clientNoteId`, `seq`, `total`, `data` (base64) | Reassemble in memory. `seq === 0` starts or resets the entry. Validate `total` and chunk length. Reply `{ ok: true }`. |
| `AUDIO_DONE` | `clientNoteId`, `recordedAt`, `total` | Concatenate chunks; reject if missing or mismatched. POST to backend `POST /notes`. On success, update `settingsStorage.notes`, reply `{ note }`, and push one-way `NOTE_READY` to the watch. On failure, reply `{ error: { kind, message } }` and keep no state. |
| `GET_NOTES` | none | Reply `{ notes }` from `settingsStorage.notes`, newest first. |

**Lifecycle**

- `onRun`: if `config` is set, call `GET /notes?limit=100` and replace `settingsStorage.notes` when it succeeds. This keeps the Settings App list complete even if the watch cache was cleared. If offline, keep the existing list.
- Stale in-memory reassembly entries (no activity for 5 minutes) are discarded.
- Maximum assembled audio size: 3 MB, matching the backend limit. Larger uploads are rejected before concatenation and the note is marked failed.

**Notes mirror**

`settingsStorage.notes` holds up to 100 ready notes as JSON. Every successful `AUDIO_DONE` inserts or replaces the note by `clientNoteId` and trims to 100. The Settings App reads the same key and re-renders automatically on change.

### 4.3 Settings App

Rendered inside the Zepp app for the Mini Program. Two sections:

1. **Backend.** `TextInput` fields for Backend URL, API token, and optional **Groq API key**, and a Save button that writes `config` to `settingsStorage`. The Groq key hint reads "Optional. Leave empty to use the server's key." Show a plain hint when Backend URL or API token is missing. The field is a standard plain-text `TextInput`; the Settings App component set has no masked input.
2. **Notes.** Cards newest first, each with title, date and time, and summary text. Plain vertical `View` with bottom padding so the page scrolls. No edit or delete controls.

No network calls happen here. The Settings App only reads and writes `settingsStorage`.

### 4.4 Backend

Node 20+, Fastify, `better-sqlite3`, `opusscript`, `wav`. Deployed on the operator's VPS under systemd behind HTTPS (existing reverse proxy or Caddy). Environment variables: `GROQ_API_KEY` (optional server fallback key), `API_TOKEN`, `PORT`, `DB_PATH`, `GROQ_LLM_MODEL`, `DATA_DIR`, `FALLBACK_RATE_LIMIT` (notes per hour per IP when the server fallback key is used, default 30). `.env` is gitignored.

**Groq key selection per request**

1. If the `X-Groq-Key` header is present and non-empty, use it for both Groq calls in that request. Do not trim or log it; discard it after the response.
2. Otherwise use the `GROQ_API_KEY` environment value, and apply the fallback rate limit.
3. If neither exists, return `428` with code `GROQ_KEY_MISSING`.
4. If Groq rejects the chosen key (Groq returns 401), return `401` with code `GROQ_KEY_INVALID`.

**Endpoints**

- `GET /health`: no auth, returns `{ "ok": true }`.
- `POST /notes`: bearer auth. Body `{ clientNoteId, recordedAt, audioBase64 }`. Returns `201 { note }` on first success or `200 { note }` for a duplicate.
- `GET /notes?limit=100`: bearer auth. Returns `{ notes }` newest first.

**Processing pipeline for `POST /notes`**

1. Validate auth, body shape, and `clientNoteId` format. Reject payloads over 3 MB of decoded audio.
2. Idempotency: look up `clientNoteId`. If `status = ready`, return the existing note. If a row is `processing` for the same `clientNoteId`, wait for that in-flight promise and return its result; a concurrent duplicate never triggers a second Groq call.
3. Insert a `processing` row.
4. Decode the custom container: loop reading 4-byte big-endian payload length, skip the 4-byte header, take the payload, decode each packet with `opusscript` at 16 kHz mono. Concatenate PCM and wrap as 16-bit mono WAV.
5. Call Groq Whisper (`whisper-large-v3`, `language=en`) with the WAV. Timeout 30 s, up to 2 retries on 429 or 5xx with short backoff.
6. Call the Groq chat model (`GROQ_LLM_MODEL`) asking for strict JSON `{ "title": string, "summary": string }` from the transcript. Prompt requires: title at most 8 words and 60 characters; summary 2 to 4 sentences and at most 80 words; English only; no invented facts. Parse and validate; if invalid, retry once, then fail the job.
7. Update the row to `ready` with `title`, `summary`, `transcript`, `language = en`, `createdAt`. Delete the temp audio. Return the note.
8. On any processing failure: mark the row `failed`, keep the raw upload at `data/failed/<clientNoteId>.opus`, return the mapped error. A later retry with the same `clientNoteId` reprocesses the failed row.

**Error mapping**

| Condition | Status | Side Service class |
|---|---|---|
| Missing or wrong bearer token (code `AUTH_FAILED`) | 401 | Config error: keep pending, show "Backend auth failed. Check settings" |
| Groq key rejected (code `GROQ_KEY_INVALID`) | 401 | Config error: keep pending, show "Groq API key rejected. Check settings" |
| No Groq key from user or server (code `GROQ_KEY_MISSING`) | 428 | Config error: keep pending, show "Add Groq API key in Zepp app settings" |
| Malformed body | 400 | Permanent: watch offers Discard |
| Audio over 3 MB | 413 | Permanent: watch offers Discard |
| Undecodable audio or no speech transcript | 422 | Permanent: watch offers Discard |
| Groq failure after retries | 502 | Retryable: watch offers Retry or Later |
| Anything unexpected | 500 | Retryable |

**Data model (SQLite table `notes`)**

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT primary key | Server UUID |
| `client_note_id` | TEXT unique not null | From the watch |
| `recorded_at` | TEXT not null | ISO 8601 from the watch |
| `created_at` | TEXT | ISO 8601 set by the server |
| `title` | TEXT | Set when ready |
| `summary` | TEXT | Set when ready |
| `transcript` | TEXT | Set when ready |
| `language` | TEXT | `en` |
| `status` | TEXT | `processing`, `ready`, or `failed` |

API responses map snake_case columns to camelCase fields: `id`, `clientNoteId`, `recordedAt`, `createdAt`, `title`, `summary`, `transcript`, `language`, `status`.

**Privacy**

Audio is processed in memory plus a temporary file and deleted after success. Failed uploads stay under `data/failed/` for debugging. Logs include `clientNoteId`, timings, and error codes, never transcript text, audio, or any `X-Groq-Key` value. User-supplied Groq keys are never written to SQLite or disk.

## 5. End-to-end flows

### 5.1 Online capture (phone in range)

1. User taps Record on the watch. Recorder starts writing `data://note-<timestamp>.opus`; timer runs.
2. User taps Stop, or recording auto-stops at 60 s. `clientNoteId` is generated and the pending entry is written to `LocalStorage` before any network activity.
3. Watch streams the file in 3072-byte chunks (about 55 chunks for a 60 s note). Each `AUDIO_CHUNK` request awaits its reply, which paces BLE traffic.
4. Watch sends `AUDIO_DONE`. Side Service concatenates chunks and calls `POST /notes`.
5. Backend decodes, transcribes, summarizes, stores, and returns the note.
6. Side Service writes the note to `settingsStorage.notes`, replies to the watch, and sends `NOTE_READY`.
7. Watch deletes the `.opus`, removes the pending entry, inserts the note into `notesCache`, and shows the Note page.

### 5.2 Offline capture and later sync

1. Phone is away or Bluetooth is off. Recording and stopping work exactly as above.
2. The watch tries to reach the Side Service, fails or sees no BLE connection, and leaves the note pending. Home shows it with "Waiting for phone".
3. Later the user opens the watch app with the phone nearby. The app lists pending notes oldest first and sends them one at a time, showing "Sending 1 of 3" and per-note progress.
4. If the BLE link drops mid-note, the current note returns to pending and the remaining notes wait.
5. While the app is open, a BLE connection-status listener starts the queue automatically when the phone reconnects.

### 5.3 Retry after failure

The watch keeps the `.opus` and `clientNoteId`. Retry resends from chunk 0. If the backend had already finished the note, the idempotent lookup returns it without a second transcription.

## 6. Error handling summary

- **Recording:** permission denied, recorder start failure, or empty file discards the recording with a clear message on Home.
- **Chunking:** sequential requests; a failed chunk stops sending and marks the note pending. Side rejects `AUDIO_DONE` when chunks are missing or totals differ.
- **Upload:** failure returns a classified error. Retryable and config errors keep the file pending; permanent errors mark the note failed with Discard only.
- **Side Service suspension:** if iOS suspends the Side Service mid-request, the watch keeps the file and resends on next open; idempotency prevents duplicates.
- **Watch storage:** pending cap 20. Leaked `.opus` files are cleaned on app start if they have no pending entry.
- **Backend:** Groq retries with backoff; in-flight dedupe per `clientNoteId`; failed rows reprocess on retry; temp audio cleanup in a `finally` block.

## 7. Security

- The operator's fallback Groq key lives only in the VPS environment. A user's own Groq key is entered in the Settings App, stored in `settingsStorage` on their phone, and sent per request over HTTPS in the `X-Groq-Key` header. It is used in memory for that call only and never persisted or logged on the server.
- The bearer token for the Side Service is entered in the Settings App and stored in `settingsStorage`; neither token nor key is compiled into the bundle.
- HTTPS is required for the backend URL; the Side Service rejects a non-HTTPS URL except localhost during development.
- `.gitignore` covers `.env`, `backend/data/`, `node_modules/`, `dist/`, and build caches before the first implementation commit.
- Request body limit 5 MB; decoded audio limit 3 MB.

## 8. Deployment

- Backend on the existing VPS: Node 20+, systemd unit running `node src/server.js`, `Restart=on-failure`, environment file outside git, listening on localhost, HTTPS terminated by the existing reverse proxy.
- SQLite database and `data/failed/` live under `DATA_DIR`. A simple nightly `sqlite3 .backup` copy is optional and can be added later; it is not required for v1.
- Mini Program installs on the Bip 6 through `zeus preview` QR in developer mode for development and for the hackathon demo.

## 9. Testing

**Backend**

- Unit: custom container parser with valid, truncated, and garbage input; Opus decode to WAV against a real recorded `.opus` fixture and a WAV header check.
- Routes with mocked Groq: first `POST /notes` creates; second with same `clientNoteId` returns the same note without a second Groq call; concurrent duplicate waits; validation failure returns 422; oversized audio returns 413; wrong token returns 401 `AUTH_FAILED`; missing Groq key returns 428; invalid Groq key maps to 401 `GROQ_KEY_INVALID`; `X-Groq-Key` overrides the env fallback and is absent from logs; fallback rate limit triggers; `GET /notes` ordering and limit.
- One opt-in live Groq test behind an environment flag, not run by default.
- `curl` smoke test against the VPS: `/health`, auth rejection, and one real note.

**Mini Program**

- Simulator (`zeus dev`): all pages and states with fake data: recording, sending, processing, result, pending list, error variants, empty note list, settings form. Recorder and BLE are mocked or exercised only on device.
- Real Bip 6 via `zeus preview`, manual checklist:
  1. First-run microphone permission, allow and deny.
  2. Record 15 s with phone near: timer counts, upload progress, summary appears, file deleted.
  3. Record 60 s: auto-stop fires and the note completes.
  4. Record with phone away or Bluetooth off: saved pending; bring phone near and open app: auto-send works.
  5. Turn on airplane mode mid-upload: note stays pending, resend succeeds, no duplicate note.
  6. Stop the backend: Retry or Later shown, Retry succeeds after restart.
  7. Settings App: save backend URL and token; notes list fills; list survives watch cache clear after Side Service refresh. Enter a personal Groq key in Settings App, record a note, and confirm the server fallback key is not used (test with a backend whose env key is unset); then clear the field and confirm the fallback works.
  8. Kill the Zepp app mid-processing, reopen: note appears, no duplicate.
  9. Discard flow with confirm.

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| iOS suspends the Side Service in the background | Idempotent retry from the watch; real-device test early; Android and foreground Zepp app are reliable fallbacks |
| BLE chunk transfer slower than expected | 3 KB chunks with acknowledgements; progress UI; test a 60 s note on Bip 6 early and measure |
| Recorder custom OPUS container quirks | Decode fixture recorded on the real Bip 6 before building further; unit tests cover parser |
| ZML 0.0.50 build failure with zeus-cli | Pin `@zeppos/zml@0.0.43` from the start |
| Groq model names or JSON output change | Whisper and LLM model names come from env; response parsing validates and retries once |
| Settings storage growth | Mirror limited to 100 notes; audio never stored on phone or watch after success |

## 11. Milestones

1. Prove the risky path first: watch records a real note, streams chunks to a stub Side Service, backend decodes to WAV. This is the go or no-go for the architecture.
2. Backend with Groq transcription and summary, tested against the recorded fixture.
3. Full watch flow: Home, Record, Processing, Note, pending queue and retry.
4. Settings App: config form and notes list.
5. Deploy to the VPS, complete the device checklist, then polish UI for the hackathon demo video.

## 12. Future work after v1

- Delete notes on watch and phone, and backend delete endpoint.
- Khmer transcription: populate `language`, show English summary on watch, keep transcript for the phone.
- Action items and tags as optional LLM fields.
- Round-target layouts for other watches.
- Web archive if the Settings App list becomes too limited.
