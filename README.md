# Brain Dump

A Zepp OS app for Amazfit watches: press once, brain-dump a voice note, and get a transcript plus an AI summary synced to your phone and watch. Built and tested against the Amazfit Bip 6, but not tied to it — any Zepp OS watch that meets the API_LEVEL and hardware requirements below can run it.

**Status:** concept — not built yet. This README is a first pass and will be revised.

**Target:** Zepp OS 2026 Global Online Hackathon, Connectivity track (submissions close 2027-01-15).

## Device compatibility

Zepp OS Mini Programs target an **API_LEVEL**, not a specific watch. The build declares a minimum in `apiVersion.minVersion`; it runs on any device whose firmware API_LEVEL is greater than or equal to that. Screen layouts and assets are adapted per device with `targets` in `app.json`.

- **Reference device:** Amazfit Bip 6 — Zepp OS 5.0, latest API_LEVEL **4.2**, 390×450 square, 2 buttons, microphone and speaker supported.
- **APIs used:** Recorder (`@zos/media`) and BLE TransferFile both start at **API_LEVEL 3.0**.
- **Other candidates:** Bip 5 Unity (3.0), Active Edge (3.5), Active 3 (3.6), GTR 4 (3.6), Balance 2 (4.2) — test each for microphone support and screen fit.
- The App Marketplace only offers a Mini Program to devices whose API_LEVEL meets its `minVersion`.

## How it works

1. The watch records OPUS audio to the Mini Program's data directory.
2. The device app hands the file to the **Side Service** — a JS/TS component that runs inside the Zepp phone app — using the BLE TransferFile API.
3. The Side Service calls the backend with `fetch`; the backend decrypts/converts the audio, transcribes it with Groq Whisper, then asks an LLM for structured output: title, summary, action items, and tags.
4. The result returns to the Side Service, then to the watch over the Messaging API; the Side Service also stores it for the phone-side list.
5. A web/PWA list gives you the notes outside the Zepp app.

**Important:** there is no direct HTTP API on the watch. Network requests are a Side Service capability, so the phone must be connected over Bluetooth for upload and sync.

```mermaid
flowchart LR
    W[Watch app<br/>record OPUS] -->|BLE chunks| S[Side Service<br/>inside Zepp phone app]
    S -->|fetch| B[Backend]
    B --> A[Groq Whisper<br/>transcribe]
    A --> L[LLM<br/>summary + action items]
    L --> B
    B --> S
    S -->|Messaging API| W
    S --> P[(Phone notes list / PWA)]
```

## Why a backend

The ASR API key must not live on the watch. The backend also handles retries, OPUS-to-provider-format conversion, length limits, and storage. The watch stays a thin recorder and viewer; the Side Service is a thin relay.

## Planned stack

- **Watch app:** Zepp OS Mini Program (TypeScript, Zeus CLI); `@zos/media` Recorder; `@zos/ble/TransferFile`
- **Side Service:** JS/TS running inside the Zepp phone app; uses `fetch`, queues uploads, delivers transcripts
- **Backend:** FastAPI (Python) or a small Node service; Postgres/SQLite; object storage for audio
- **ASR:** Groq Whisper (`whisper-large-v3`), English notes in v1; the watch's OPUS container must be repacked or decoded server-side first
- **LLM:** Groq-hosted model for structured summary output (title, bullets, action items, tags) as JSON
- **Phone list:** Side Service storage plus a web/PWA fallback

## Constraints and open questions

- Phone must be in Bluetooth range; the Bip 6 has no Wi-Fi or LTE, so the watch cannot upload on its own.
- The watch records OPUS; check whether the ASR provider accepts it or transcode server-side with ffmpeg.
- API key stays on the backend — never in the watch app or Side Service bundle.
- iOS may suspend the Side Service in the background; test upload behavior with the app closed.
- Offline queue: record now, transcribe when the phone is reachable.
- English notes only in v1; Khmer transcription and on-watch Khmer text are out of scope.
- Note length, file size, and battery cost.
- Which devices to officially target in `app.json` (minimum API_LEVEL, screen targets).

## Notes

- The project name is a working choice; rename freely.
