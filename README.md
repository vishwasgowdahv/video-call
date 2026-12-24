# Cove — WebRTC video calls

Cove is a complete video-calling app: sign in with an email one-time code, call anyone you know by entering their email, answer incoming calls in the browser, and review recent calls and known emails on a clean dashboard.

The frontend is **React 18 written in plain JavaScript (JSX, no TypeScript)** with hand-written CSS design tokens and components in the style of **shadcn/ui** (neutral surfaces, indigo accent, light/dark themes). The backend is **Node.js + Express + MySQL/MariaDB + Socket.IO**, with native **WebRTC** for media.

---

## Features

- **Email OTP sign-in** — 6-digit code, hashed in the database, 10-minute expiry, 60-second resend cooldown, five-attempt limit, rate limiting.
- **Call by email** — enter a verified email, the other person gets an incoming-call screen with a ringtone, and can accept or decline.
- **Real WebRTC video** — camera + microphone, trickle ICE, offer/answer signalling, connection status and live duration.
- **In-call controls** — mute/unmute microphone, camera on/off, screen sharing with camera restore, full screen, end call.
- **Device picker** — choose microphone and camera, with a live preview before joining a call.
- **Dashboard** — recent calls with direction, status, time and duration; known emails with online status, one-click calling, add and remove.
- **Presence** — online/offline dots driven by authenticated Socket.IO connections.
- **Call lifecycle handling** — decline, caller cancel, ring timeout, busy handling, disconnect grace period and cleanup.
- **Polish** — responsive down to 360 px, light/dark theme, keyboard-friendly OTP boxes, accessible labels, toasts, reduced-motion support, visible build stamp in the footer.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React 18, Vite 6, plain JavaScript/JSX, hand-written CSS (shadcn-inspired tokens), lucide-react icons |
| Realtime | Socket.IO 4 (signalling + presence), native `RTCPeerConnection` |
| Backend | Node.js 20+, Express 4, Socket.IO, Zod, Helmet, express-rate-limit |
| Database | MySQL 8.0+ or MariaDB 10.6+, `mysql2/promise` |
| Auth | Email OTP + JWT stored in an `httpOnly`, `SameSite=Lax` cookie |
| Email | Nodemailer over SMTP |

---

## Project layout

```text
cove/
├── client/                     React app (plain JS/JSX)
│   ├── src/
│   │   ├── components/         Avatars, video surface, call overlays, device dialog, OTP input
│   │   ├── context/            Auth, calls/WebRTC, toasts, theme
│   │   ├── hooks/              Ringtone, body scroll lock
│   │   ├── lib/                API wrapper, formatters, media helpers
│   │   ├── pages/              AuthPage, DashboardPage
│   │   ├── App.jsx
│   │   └── styles.css          Design tokens + all component styles
│   ├── index.html
│   └── vite.config.js          Dev proxy to :4000 + build stamp
├── server/
│   ├── migrations/001_init.sql
│   ├── scripts/migrate.js
│   ├── src/
│   │   ├── config.js           Env validation
│   │   ├── app.js              Express app, security headers, static serving
│   │   ├── index.js            HTTP + Socket.IO entry point
│   │   ├── db.js               MySQL pool + transaction helper
│   │   ├── mail.js             Nodemailer OTP email
│   │   ├── middleware/auth.js  Session cookie → user
│   │   ├── realtime/callGateway.js  Socket auth, presence, call state, signalling relay
│   │   ├── routes/             auth, calls, contacts
│   │   ├── services/calls.js   Call state transitions in MySQL
│   │   └── lib/                Errors, validation, tokens, serializers
│   └── test/helpers.test.js    Unit tests (no database needed)
├── .env.example
├── package.json                npm workspaces + root scripts
└── README.md
```

---

## Requirements

- **Node.js 20 or newer** and npm 10+
- **MySQL 8.0+ or MariaDB 10.6+**
- A modern browser with WebRTC (Chrome, Edge, Firefox, Safari)
- Camera/microphone access requires **HTTPS or `localhost`**. Testing from a phone on your LAN needs HTTPS (use a tunnel such as Cloudflare Tunnel/ngrok, or a local certificate).

---

## Quick start (local)

1. **Install dependencies** from the project root:

   ```bash
   npm install
   ```

2. **Create the database and user** (run as your MySQL admin):

   ```sql
   CREATE DATABASE cove CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'cove'@'localhost' IDENTIFIED BY 'change-me';
   GRANT ALL PRIVILEGES ON cove.* TO 'cove'@'localhost';
   FLUSH PRIVILEGES;
   ```

3. **Create your environment file**:

   ```bash
   cp .env.example .env
   ```

   Edit `.env` and set at least:

   ```dotenv
   DB_USER=cove
   DB_PASSWORD=change-me
   DB_NAME=cove
   JWT_SECRET=<output of: openssl rand -hex 32>
   ```

   The placeholder value from `.env.example` is rejected at startup, so replace it with a real random string. For local development leave `SMTP_HOST` empty. Cove then uses **development OTP mode**: the code is printed in the server log and shown in a clearly marked “Local development mode” box on the OTP screen. No email is sent. Production refuses to start without SMTP.

4. **Run the migration**:

   ```bash
   npm run db:migrate
   ```

   This creates the database if needed and applies `server/migrations/001_init.sql`.

5. **Start both apps**:

   ```bash
   npm run dev
   ```

   - Frontend (Vite): <http://localhost:5173>
   - API + Socket.IO: <http://localhost:4000> (proxied by Vite under `/api` and `/socket.io`)

6. **Try a call**:
   - Sign up as `maya@example.com` in your normal browser window.
   - Sign up as `arjun@example.com` in a private/incognito window (a separate browser profile also works).
   - As Maya, enter Arjun’s email and press **Start call**.
   - Arjun sees the incoming-call screen; press **Accept**.
   - Allow camera/microphone access when the browser asks.

> The browser will ask for camera/microphone permission the first time you press **Start call** or **Accept**. Use the settings icon in the dashboard header to pick devices and test your preview beforehand.

---

## Configure real email delivery (SMTP)

Set these values in `.env` (or your hosting provider’s environment settings):

| Variable | Example | Notes |
| --- | --- | --- |
| `SMTP_HOST` | `smtp.your-provider.com` | Required in production |
| `SMTP_PORT` | `587` | `465` with `SMTP_SECURE=true` is also common |
| `SMTP_SECURE` | `false` | `true` for implicit TLS on port 465 |
| `SMTP_USER` | `apikey` / your mailbox | Leave blank only for an unauthenticated relay |
| `SMTP_PASS` | app password / API key | Use an app-specific password if your provider requires one |
| `MAIL_FROM` | `Cove <no-reply@yourdomain.com>` | Must be a sender your SMTP provider allows |

When `SMTP_HOST` is set, OTP codes are **never** returned in the API response or shown in the UI. If delivery fails, the API returns a clear `MAIL_SEND_FAILED` error and the server logs the provider message.

Production guard: `NODE_ENV=production` without `SMTP_HOST` fails fast at startup so the app cannot silently run without sending codes.

---

## Production build and deployment

```bash
npm install
npm run build                 # builds client/dist
NODE_ENV=production npm start # Express serves API + Socket.IO + client/dist on PORT
```

Checklist:

- Put the app behind HTTPS (nginx, Caddy, a PaaS router, etc.). WebRTC and secure cookies expect it.
- Set `NODE_ENV=production`, `SMTP_HOST` and the SMTP credentials.
- Set `COOKIE_SECURE=true` explicitly if your proxy terminates TLS and you want to be certain. Default in production is `true`.
- If Express runs behind one reverse proxy, set `TRUST_PROXY=1` so rate limiting sees real client IPs.
- The app expects **one Node instance**. Socket rooms, ring timers and disconnect timers live in memory; running several instances requires a Socket.IO Redis adapter and shared call-state coordination, which is not included.
- `PORT` from the host environment overrides `.env`. If port 4000 is busy, set `PORT` in `.env`.
- If the frontend and API are on different origins, set `ALLOWED_ORIGINS` to a comma-separated list of exact browser origins (for example `https://cove.example.com`). The normal single-origin setup needs no value.
- The build footer shows the app version and build time in UTC, for example `Cove v1.0.0 · 2026-12-24 15:26 UTC`.

### TURN for real-world networks

Cove ships with a public STUN server by default. STUN is enough for many home networks, but **symmetric NATs, corporate networks and some mobile carriers need a TURN relay** for media to connect. Add one:

```dotenv
STUN_URLS=stun:stun.l.google.com:19302
TURN_URLS=turn:turn.yourdomain.com:3478?transport=udp,turn:turn.yourdomain.com:3478?transport=tcp
TURN_USERNAME=cove
TURN_CREDENTIAL=your-turn-password
```

Hosted TURN providers or a self-hosted coturn server both work; the values are sent to authenticated clients through `GET /api/config`. TURN credentials are visible to clients by design, so use short-lived credentials from your TURN provider where possible.

---

## How a call works

1. **Caller** presses Start call → `getUserMedia` → socket `call:initiate { email }`.
2. **Server** locks both user rows, checks that neither party is already in a `ringing`/`accepted` call, inserts a `calls` row with status `ringing`, auto-adds both people to each other’s known emails, starts a ring timeout (35 s by default), and emits `call:incoming` to every open tab of the callee.
3. **Callee** sees the incoming screen and presses Accept → `getUserMedia` → socket `call:accept { callId }`. The server moves the row to `accepted` with `answered_at`, clears the ring timer and emits `call:accepted` to both users.
4. **Caller** creates an `RTCPeerConnection`, adds local tracks, creates an offer and sends `webrtc:offer`.
5. **Callee** sets the remote offer, creates an answer and sends `webrtc:answer`. Both sides trickle ICE candidates with `webrtc:ice-candidate`. Candidates that arrive before the remote description are queued.
6. **Controls** work locally: mute/camera toggle `track.enabled`; screen sharing calls `getDisplayMedia` and swaps the video sender with `replaceTrack`, then restores the camera track when sharing stops.
7. **Ending** — caller hangup while ringing → `cancelled`; callee decline → `rejected`; unanswered ring timeout → `missed`; hangup after answer → `ended` with duration. A dropped socket gets a short grace period (8 s by default) so a brief reconnect can rejoin the same call; if the socket does not return, the call ends with reason `disconnected`.
8. **History** — call finalisation triggers a fresh fetch of recent calls and known emails on both sides. History shows Completed, Declined, Cancelled, No answer, Missed or Failed.

Socket signalling events are only relayed inside the call room of an accepted call; a socket that is not a participant cannot inject offers, answers or candidates.

---

## API reference

All endpoints are JSON. Authentication uses the `cove_session` cookie.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | No | Health check + database ping |
| `POST` | `/api/auth/request-otp` | No | Send a 6-digit code. Body: `{ email, name? }`. Returns `devOtp` only in local development mode. |
| `POST` | `/api/auth/verify-otp` | No | Verify code, create/update user, set session cookie. Body: `{ email, otp, name? }`. |
| `GET` | `/api/auth/me` | Cookie optional | Returns `{ user }` or `{ user: null }` |
| `POST` | `/api/auth/logout` | No | Clear the session cookie |
| `GET` | `/api/config` | Yes | ICE servers and call timing |
| `GET` | `/api/calls?limit=50` | Yes | Recent calls, newest first, with direction, status, duration and the other party |
| `GET` | `/api/contacts` | Yes | Known emails, linked `userId` when the email has a Cove account |
| `POST` | `/api/contacts` | Yes | Add a known email. Body: `{ email, name? }` |
| `DELETE` | `/api/contacts/:id` | Yes | Remove a known email |

### Socket.IO events

| Direction | Event | Payload |
| --- | --- | --- |
| Client → server (ack) | `call:initiate` | `{ email }` → `{ ok, call: { id, peer } }` |
| Client → server (ack) | `call:accept` | `{ callId }` |
| Client → server (ack) | `call:rejoin` | `{ callId }` — used after a socket reconnect |
| Client → server (ack) | `call:hangup` | `{ callId }` — cancel, decline or end depending on state |
| Client → server (ack) | `webrtc:offer` / `webrtc:answer` | `{ callId, sdp }` |
| Client → server (ack) | `webrtc:ice-candidate` | `{ callId, candidate }` |
| Server → client | `call:incoming` | `{ callId, from: { id, email, name }, createdAt }` |
| Server → client | `call:accepted` / `call:rejected` / `call:cancelled` / `call:timeout` | `{ callId, ... }` |
| Server → client | `call:ended` | `{ callId, durationSeconds, reason }` |
| Server → client | `webrtc:offer` / `webrtc:answer` / `webrtc:ice-candidate` | Relayed to the other participant |
| Server → client | `presence:snapshot` / `presence:update` | Online user ids |

---

## Database

`server/migrations/001_init.sql` creates four tables:

- **`users`** — email (unique), optional display name, verification timestamp, last seen.
- **`otp_codes`** — hashed code (HMAC-SHA256), expiry, attempts, consumed timestamp. Plain codes are never stored.
- **`contacts`** — known emails per owner, unique per owner + email. Calls auto-add both directions.
- **`calls`** — caller/callee ids and emails, status enum, timestamps, duration and end reason.

Call statuses: `ringing`, `accepted`, `rejected`, `missed`, `cancelled`, `ended`, `failed`.

On startup, calls left in `ringing` or `accepted` from a previous server process are closed as `failed` with reason `server_restart` (signalling state is in memory).

---

## Scripts

Run from the project root:

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs API (`node --watch`) and Vite dev server together |
| `npm run build` | Builds the React client to `client/dist` |
| `npm start` | Starts the API; serves `client/dist` when present |
| `npm run db:migrate` | Creates the database (if needed) and applies SQL migrations |
| `npm test` | Runs server unit tests (no database needed) |
| `npm run check` | Build + unit tests |

The Vite dev proxy follows `PORT` from the root `.env` (default 4000). If you need to point it somewhere else without editing `.env`, run `VITE_API_TARGET=http://127.0.0.1:5000 npm run dev`.

---

## Verification

The delivered build was exercised in a Linux sandbox with Chromium and a local MariaDB server:

- **Unit tests** — 9/9 passing (`npm test`).
- **Two-browser WebRTC flow** — two isolated browser profiles signed up via OTP, called by email, accepted, negotiated WebRTC (remote video 640×360, live audio + video tracks), muted/unmuted, toggled camera, shared and stopped the screen, entered/exited full screen, hung up, saw Completed history and each other in known emails, declined a second call, then repeated a call at a 390×844 mobile viewport with four visible controls and no horizontal overflow.
- **Signalling and call state** — 30/30 integration checks: cooldown, wrong-attempt lockout, busy/self/unknown-email errors, accept, offer/answer/ICE relay, outsider rejection, hangup, decline, cancel, timeout, disconnect grace, history and contacts.
- **OTP expiry** — expired code rejected with `OTP_EXPIRED`.
- **SMTP path** — 12/12 checks against a local SMTP server: Nodemailer verified, code delivered with configured sender/subject/body, no `devOtp` leaked in the response, delivered code verified the account.
- **UI screenshots** — desktop auth, OTP dashboard, incoming call, active call, dark theme, device settings, mobile auth, mobile dashboard, mobile incoming and mobile active call.

Not verified in the sandbox: a real third-party SMTP provider (credentials/domain reputation), a real TURN relay, physical phones/tablets, Safari/iOS, and calls across restrictive NATs. Those depend on your deployment environment.

---

## Security notes

- Passwords are not used. Accounts exist only after a successful OTP verification.
- OTPs are 6 digits from `crypto.randomInt`, stored as keyed HMAC hashes, expire after 10 minutes and are locked after five wrong attempts.
- Sessions are JWTs in an `httpOnly`, `SameSite=Lax` cookie, `Secure` in production. No token is stored in `localStorage`.
- OTP endpoints are rate-limited per IP; there is an additional per-email resend cooldown.
- Helmet sets a Content Security Policy that only allows same-origin scripts, styles, media and socket connections.
- Call initiation locks both user rows so two people cannot ring the same user at once.
- Socket.IO verifies the session cookie during the handshake and rejects foreign browser origins.
- Media is peer-to-peer and encrypted by WebRTC (DTLS-SRTP). TURN, when configured, relays encrypted packets and cannot read them.

---

## Known limitations / sensible next steps

- **Single server instance only** (in-memory rooms/timers). Multi-instance needs a Socket.IO adapter and shared call state.
- **One-to-one video calls only** — no group calls, chat, recording, virtual backgrounds or noise suppression beyond browser defaults.
- **No offline push notifications** — the callee must have Cove open in at least one tab to see and answer a call. If nobody answers, the caller sees “No answer” after the ring timeout.
- **No email link fallback** — verification is OTP-only.
- **No account deletion or profile editing UI** — the name is captured at first sign-in.
- **No password / social login** — OTP is the only sign-in method.

---

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| “Camera and microphone access was blocked” | Allow camera/mic for the site in browser settings, reload, and make sure the URL is `https://` or `http://localhost`. |
| Camera works but no video/audio with a remote person | A TURN relay is usually needed. Configure `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`. |
| OTP email never arrives | Check `SMTP_HOST`, port/secure combination, username/password and `MAIL_FROM`; inspect the server log for the provider error; check spam. |
| Login succeeds but requests return 401 | In production over plain HTTP the `Secure` cookie is not stored. Use HTTPS, or for a local production-mode test set `COOKIE_SECURE=false`. |
| `EADDRINUSE` on start | Another process is using the port. Set `PORT` in `.env` (or stop the other process). |
| “No Cove account uses that email yet” | The receiver must sign in once with that email to create a verified account. Add them to known emails and call after they sign up. |
| `ER_ACCESS_DENIED_ERROR` during migration | Check `DB_USER`/`DB_PASSWORD`; the user needs privileges on `DB_NAME` and permission to create that database. |
