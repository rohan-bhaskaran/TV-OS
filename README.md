# Lumn for YouTube Music

Recreation of **Lumn** (`ARKProprietary.Lumn` v1.1.2.0) built as a local Web App + secure loopback OAuth 2.0 BFF, ready to wrap into a native Windows desktop app.

## Features

1. **Exact WebGL2 Rim Shader** (`src/rim/rimShader.ts`): 1:1 GLSL ES 3.00 port of Lumn's reverse-engineered `Lumn.Rim.hlsl` (three-harmonic liquid wobble, cosine two-color balance blend, drop-bloom amplification, and 3-layer analytical Gaussian blur via Abramowitz-Stegun `Phi`).
2. **Album Art Color Sync** (`src/rim/dominantColors.ts`): extracts two dominant colors (`Hot`, `Deep`) and loop `Balance` from YouTube Music covers via a strict allowlisted `/api/artwork` proxy.
3. **Real-Time Beat Sync** (`src/audio/beatDetector.ts`): Web Audio FFT bass onset detector with running median BPM estimation and drop-bloom envelope using browser tab/system audio (`getDisplayMedia`, never microphone).
4. **Synced Lyrics** (`src/components/LyricsPanel.tsx`): fetches live LRC lyrics from `https://lrclib.net` with click-to-seek and ±0.25s Bluetooth delay sync nudge.
5. **Secure Google OAuth 2.0 + PKCE BFF** (`server/oauth.ts`, `server/tokenStore.ts`):
   - Authorization Code Flow with PKCE (`S256`) and constant-time CSRF `state` validation.
   - Binds strictly to `127.0.0.1` loopback (RFC 8252).
   - Stores OAuth tokens server-side only, encrypted at rest with **AES-256-GCM** (`.data/sessions.enc`), using an `HttpOnly; SameSite=Lax` session cookie.
   - Least-privilege scope (`youtube.readonly openid profile`), automatic token refresh, and remote revocation on sign-out.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
3. Create a Google Cloud OAuth 2.0 Client (to browse Liked Songs, Playlists, and Search YouTube Music):
   - Open Google Cloud Console → **APIs & Services → Library** → enable **YouTube Data API v3**.
   - Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID** (Web application).
   - Add authorized redirect URI: `http://127.0.0.1:4174/api/auth/callback`.
   - Paste `GOOGLE_CLIENT_ID` (and `GOOGLE_CLIENT_SECRET` if using a Web client) into `.env`.
4. Run the app:
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173` (use `localhost` rather than `127.0.0.1` so YouTube Music embeds allow playback). Featured tracks and pasting any `music.youtube.com` URL work immediately even before adding OAuth credentials.

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run build
```
