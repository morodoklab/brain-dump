# Deploying the Brain Dump backend

The backend runs as a Node 20+ systemd service on the VPS, listening on
`127.0.0.1:3000` behind an HTTPS reverse proxy. SQLite and runtime files live
under `/var/lib/brain-dump`.

Bring-your-own-key (BYOK): the backend holds no Groq API key. Each `POST /notes`
request must carry the user's key in the `X-Groq-Key` header. Never add
`GROQ_API_KEY` to `.env`.

The backend does hold one shared secret, `NOTES_TOKEN`, used to protect note
reads: `GET /notes` requires it (query `?token=` or `X-Notes-Token` header), and
the phone notes web page reads it from the URL. Set it in production. If it is
left empty, `GET /notes` is open to anyone who knows the domain.

Runtime files under `/var/lib/brain-dump`:

- `brain-dump.db`: SQLite database.
- `tmp/`: temporary audio while a note is processed.
- `failed/`: raw `.opus` uploads for failed notes, kept for debugging. No audio
  remains on disk after a note succeeds.

## Prerequisites

- A VPS with root or sudo access and SSH reachable from your machine.
- A domain whose DNS A or AAAA record points at the VPS.
- Ports 80 and 443 open in the firewall. Do not expose port 3000 publicly.
- Node 20 or newer.

Commands below use `<vps>` for the SSH host and `<domain>` for the real domain.
Replace both, and do not use `brain-dump.example.com` in production.

## 1. Install Node 20+ and basic tools

On the VPS (Debian or Ubuntu example):

```sh
sudo apt-get update
sudo apt-get install -y curl ca-certificates build-essential python3 rsync
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version
command -v node
```

`node --version` must print v20 or newer. `command -v node` should print
`/usr/bin/node`, because the systemd unit runs `/usr/bin/node`. If Node lives
elsewhere, adjust `ExecStart` in the unit.

`build-essential` and `python3` are only needed when `better-sqlite3` has no
prebuilt binary for the installed Node version.

## 2. Create the service user and data directory

```sh
sudo useradd --system --user-group --home-dir /var/lib/brain-dump --shell /usr/sbin/nologin braindump
sudo install -d -o braindump -g braindump -m 750 /var/lib/brain-dump
```

If the user already exists, skip `useradd` and just run `install -d`.

## 3. Copy the backend

From the repository root on your local machine:

```sh
rsync -az --exclude node_modules --exclude data --exclude .env ./backend/ <vps-user>@<vps>:/tmp/brain-dump-backend/
```

On the VPS:

```sh
sudo mkdir -p /opt/brain-dump/backend
sudo rsync -a --delete /tmp/brain-dump-backend/ /opt/brain-dump/backend/
sudo chown -R root:root /opt/brain-dump/backend
```

## 4. Install production dependencies

```sh
cd /opt/brain-dump/backend
sudo npm ci --omit=dev
```

## 5. Create `.env`

Generate a long random notes token (keep the output, you need it for the app
build and the phone bookmark):

```sh
openssl rand -hex 24
```

Write the environment file with the exact variables below. Replace
`<notes-token>` with the generated value. There is no Groq key.

```sh
sudo tee /opt/brain-dump/backend/.env >/dev/null <<'EOF'
PORT=3000
HOST=127.0.0.1
DATA_DIR=/var/lib/brain-dump
DB_PATH=/var/lib/brain-dump/brain-dump.db
GROQ_LLM_MODEL=openai/gpt-oss-20b
RATE_LIMIT_PER_HOUR=20
NOTES_TOKEN=<notes-token>
EOF
sudo chown root:braindump /opt/brain-dump/backend/.env
sudo chmod 640 /opt/brain-dump/backend/.env
```

`HOST=127.0.0.1` keeps port 3000 private to the reverse proxy. Use `HOST=0.0.0.0`
only for local LAN device testing, never in production. `RATE_LIMIT_PER_HOUR` is
the per-IP limit on `POST /notes`. `NOTES_TOKEN` protects `GET /notes` and the
phone notes page. The token is never written to logs: request URLs and headers
are redacted.

## 6. Enable the systemd unit

```sh
sudo cp /opt/brain-dump/backend/deploy/brain-dump.service /etc/systemd/system/brain-dump.service
sudo systemctl daemon-reload
sudo systemctl enable --now brain-dump
sudo systemctl status brain-dump --no-pager
curl -fsS http://127.0.0.1:3000/health
```

The last command should print `{"ok":true}`. Follow logs with:

```sh
sudo journalctl -u brain-dump -f
```

Logs include `clientNoteId`, timings, and error codes. They never include the
`X-Groq-Key` value, the notes token, transcript text, or audio.

## 7. Put TLS in front with a reverse proxy

Choose one option. If the VPS already runs a reverse proxy, add a site for the
domain and proxy to `127.0.0.1:3000` instead of installing another proxy.

### Option A: Caddy (automatic TLS)

On the VPS:

```sh
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update
sudo apt-get install -y caddy
sudo cp /opt/brain-dump/backend/deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
```

Replace `brain-dump.example.com` with the real domain, then:

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```

Caddy requests and renews the certificate once DNS points at the VPS and ports
80 and 443 reach it.

### Option B: nginx with existing certificates

Adapt this server block to the existing nginx setup:

```nginx
server {
    listen 443 ssl http2;
    server_name <domain>;

    ssl_certificate /etc/letsencrypt/live/<domain>/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/<domain>/privkey.pem;

    client_max_body_size 5m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

`client_max_body_size 5m` is required: base64 audio makes a full note body
larger than the nginx 1 MB default. `proxy_read_timeout 120s` allows time for
Groq transcription and summary. Add a port 80 server that redirects to HTTPS.

The backend trusts `X-Forwarded-For` only from `127.0.0.1`, so the reverse proxy
must run on the same host.

## 8. Smoke checks

From your local machine or the VPS:

```sh
curl -i https://<domain>/health
```

Expect `200` and `{"ok":true}`.

`POST /notes` without a key must be rejected with `428` and code
`GROQ_KEY_MISSING`:

```sh
curl -sS -o /tmp/brain-dump-smoke.json -w '%{http_code}\n' \
  -X POST https://<domain>/notes \
  -H 'Content-Type: application/json' \
  -d '{}'
cat /tmp/brain-dump-smoke.json
```

Expect the first line to be `428`, and the body to be:

```json
{"error":{"code":"GROQ_KEY_MISSING","message":"The X-Groq-Key header is required"}}
```

Confirm the notes API rejects requests without the token and accepts it with
the token (replace `<notes-token>`):

```sh
curl -sS -o /dev/null -w '%{http_code}\n' https://<domain>/notes
curl -sS -o /dev/null -w '%{http_code}\n' "https://<domain>/notes?token=<notes-token>"
```

Expect `401` then `200`. Confirm `.env` contains no Groq key and has the token:

```sh
sudo cat /opt/brain-dump/backend/.env
```

Open the phone notes page: `https://<domain>/?token=<notes-token>`. On the
phone, use Share then Add to Home Screen so it opens like an app.

## 9. Point the Mini Program at the backend (Task 13)

The app compiles `BACKEND_URL` into the Side Service bundle. On your machine,
edit `app/shared/config.ts`:

- Set `BACKEND_URL` to the HTTPS domain, for example `https://<domain>`.
- Set `IS_DEV_BUILD` to `false` for the release build. This enforces HTTPS before
  the Side Service sends the `X-Groq-Key` header.
- Set `NOTES_TOKEN` to the same `NOTES_TOKEN` value from the backend `.env` so
  the Side Service can refresh the phone notes mirror with `GET /notes`.

Then rebuild and reinstall on the watch:

```sh
cd app
npm run build
zeus preview -t "Amazfit Bip 6"
```

Scan the QR in developer mode. Because the URL is compiled in, moving the
backend to a different domain later requires a rebuild and reinstall.

On the Bip 6, open Brain Dump settings inside the Zepp app, paste your own Groq
API key, then record a short note with the phone nearby. Confirm the title and
summary appear on the watch and in the Settings App notes list. On success no
audio remains in `/var/lib/brain-dump/failed/`.

## Updating the backend later

From the repository root on your machine:

```sh
rsync -az --exclude node_modules --exclude data --exclude .env ./backend/ <vps-user>@<vps>:/tmp/brain-dump-backend/
```

On the VPS, keep the existing `.env` and its permissions:

```sh
sudo rsync -a --delete --exclude .env --exclude node_modules /tmp/brain-dump-backend/ /opt/brain-dump/backend/
cd /opt/brain-dump/backend
sudo npm ci --omit=dev
sudo systemctl restart brain-dump
curl -fsS http://127.0.0.1:3000/health
```

## Optional maintenance

Inspect or clear failed uploads:

```sh
sudo ls -l /var/lib/brain-dump/failed
sudo rm /var/lib/brain-dump/failed/<clientNoteId>.opus
```

Optional nightly SQLite backup (install `sqlite3` first):

```sh
sudo sqlite3 /var/lib/brain-dump/brain-dump.db ".backup '/var/lib/brain-dump/brain-dump-$(date +%F).db'"
```
