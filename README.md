<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="logo/kit/variants/brain-dump-horizontal-white.svg">
  <img src="logo/kit/masters/brain-dump-horizontal.svg" alt="Brain Dump logo: a coral wave settling into a straight line beside the wordmark brain dump" width="520">
</picture>

**Voice notes for Amazfit watches: press once, speak, and get a clean title and summary on your watch and phone.**

[What it is](#what-it-is) · [How it works](#how-it-works) · [Install](#install) · [Quick start](#quick-start) · [Docs](#docs)

</div>

## What it is

Brain Dump is a Zepp OS Mini Program for Amazfit watches. When you have a thought on the go, press **Start**, speak, and press **Stop**. You get back a short note with a title and a one or two sentence summary, on the watch, in the Zepp phone app, and on a phone web page served by the backend.

The watch does not make HTTP requests. A Side Service that runs inside the Zepp phone app uploads the recording to your own backend, so the phone must be connected to the watch over Bluetooth and able to reach the backend.

You bring your own Groq API key. The backend stores no Groq key: each upload carries the key saved in the Brain Dump settings page in the `X-Groq-Key` header.

**Requires** a Zepp OS watch with API_LEVEL 3.6 or newer and a square screen (390 px design width; built and tested on the Amazfit Bip 6), the Zepp app on your phone, and a [Groq API key](https://console.groq.com/keys). Brain Dump is built for the Zepp OS 2026 Global Online Hackathon, Connectivity track.

## How it works

1. **Record on the watch.** Brain Dump records OPUS audio and stops by itself at 1:00. You can discard a recording before saving it.
2. **Send through the phone.** The Side Service in the Zepp app receives the file over Bluetooth in 3072-byte chunks, reassembles it, and sends it to the backend as `POST /notes` with `clientNoteId`, `recordedAt` and `audioBase64` in the JSON body.
3. **Transcribe and summarize.** The backend decodes the OPUS audio to WAV, transcribes it with Groq Whisper (`whisper-large-v3`), then asks the Groq chat model (default `openai/gpt-oss-20b`) for strict JSON with `title` and `summary`.
4. **Store and return.** The note is saved in SQLite and returned to the phone and watch. Audio is deleted once a note succeeds; failed uploads stay in `<DATA_DIR>/failed/` for debugging.
5. **Read it anywhere.** The watch shows a notes list and a note page. The Brain Dump settings page in the Zepp app lists saved notes. A phone browser can open the notes page at `/notes`.

Notes recorded while the phone is out of range stay in a queue on the watch and are sent when the app is open with the phone back in range.

## Install

Prerequisites:

- **Node.js 20 or newer** (includes npm). Download it from [nodejs.org](https://nodejs.org/en/download).
- **Zeus CLI** for the watch app. Install it globally with npm: `npm install -g @zeppos/zeus-cli`.
- A **Groq API key** from [console.groq.com/keys](https://console.groq.com/keys).
- A compatible watch paired with the Zepp app, and a phone on the same network as your backend (for local development).

Backend:

```sh
cd backend
npm install
```

Watch app:

```sh
cd app
npm install
```

## Quick start

### 1. Start the backend

```sh
cd backend
HOST=0.0.0.0 npm start
```

`HOST=0.0.0.0` lets a phone on your local network reach port 3000. The default bind address is `127.0.0.1`. Check it:

```sh
curl http://127.0.0.1:3000/health
```

Expected: `{"ok":true}`.

The backend reads these environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on. |
| `HOST` | `127.0.0.1` | Address to bind. Use `0.0.0.0` for phone or watch testing on a LAN. |
| `DATA_DIR` | `./data` | Folder for the SQLite file, temp audio and failed uploads. |
| `DB_PATH` | `<DATA_DIR>/brain-dump.db` | SQLite database file. |
| `GROQ_LLM_MODEL` | `openai/gpt-oss-20b` | Groq chat model that writes the title and summary. |
| `NOTES_TOKEN` | empty | Shared secret for reading notes. When empty, reads are open. |
| `RATE_LIMIT_PER_HOUR` | `20` | Per-IP limit on `POST /notes`. `0` turns the limit off. |

### 2. Point the app at the backend

Edit `app/shared/config.ts`:

```ts
export const BACKEND_URL = 'http://192.168.1.10:3000' // your computer's LAN address
export const IS_DEV_BUILD = true                       // allows http:// during development
export const NOTES_TOKEN = ''                          // same value as the backend's NOTES_TOKEN, if set
```

For a release build, use an `https://` URL and set `IS_DEV_BUILD` to `false`: the Side Service then refuses to send the Groq key over plain HTTP. The [deployment guide](backend/deploy/DEPLOY.md) covers a VPS setup with systemd and HTTPS.

### 3. Build and install on the watch

```sh
cd app
npm run build
zeus preview -t "Amazfit Bip 6"
```

Scan the QR code in the Zepp app's developer mode. Replace the target name if you use another supported device.

### 4. Add your Groq key and record a note

In the Zepp app, open the Brain Dump settings page, paste your Groq API key and save it. On the watch, open Brain Dump, press **Start**, speak, and press **Stop**. The watch shows sending progress, then the new note with its title and summary.

Open the phone notes page in a mobile browser at `http://<backend-host>:3000/notes?token=<NOTES_TOKEN>`. If `NOTES_TOKEN` is empty, any non-empty value works.

## Features

- **One-button recording**: Start and Stop on the watch, a live timer, auto-stop at 1:00, and a confirm dialog before discarding.
- **Offline queue**: notes recorded without a connection stay pending on the watch and sync when the phone is back.
- **Short, predictable summaries**: Groq Whisper transcription and a strict JSON summary validated to a title of at most 8 words (60 characters) and a 1 to 2 sentence summary of at most 30 words.
- **Bring your own key**: the Groq key is stored in the Brain Dump settings storage and sent only to your backend in the `X-Groq-Key` header.
- **Phone notes page**: served by the backend at `/notes` with the title, summary and full transcript, Copy and Copy all buttons, and light and dark themes.
- **Quiet with your data**: audio is deleted after a successful note; API keys and notes tokens are redacted from logs; failed audio stays only under `<DATA_DIR>/failed/`.
- **Limits**: 3 MB audio cap, 20 uploads per IP per hour by default, and deduplicated retries per `clientNoteId`.

## Docs

- [Backend deployment guide](backend/deploy/DEPLOY.md): systemd service, Caddy or nginx with TLS, updates and backups.
- **Logo and brand**: [usage guidelines](logo/kit/guidelines.md) and [handover notes](logo/kit/HANDOVER.md); files live under `logo/kit/`.
- **HTTP API**:

  | Endpoint | Purpose |
  |---|---|
  | `GET /health` | Health check; returns `{"ok":true}`. |
  | `POST /notes` | Upload a note: JSON `{clientNoteId, recordedAt, audioBase64}` with an `X-Groq-Key` header. Returns `{note}`. |
  | `GET /notes` | HTML notes page for browsers, or a JSON note list with `Accept: application/json` and a token (`?token=` or `X-Notes-Token`). |

- **Tests**:

  ```sh
  cd backend && npm test
  cd app && npm test
  ```

  The live Groq test is opt-in: `cd backend && TEST_GROQ_API_KEY=<key> npm run test:live`.
