# TV-OS — Lumn for YouTube Music

Ambient OLED YouTube Music player with an Apple Liquid-Glass interface, WebGL2 screen-edge rim lighting, synced Verci lyrics overlays, and a secure loopback OAuth 2.0 BFF.

## Features

1. **WebGL2 Rim Shader & Smart Styles** (`src/rim/rimShader.ts`, `src/rim/smartRimStyle.ts`): enhanced GLSL ES 3.00 port of Lumn's `Lumn.Rim.hlsl` with an incandescent inner edge highlight, OLED anti-banding dither, 10 styles (`Ambient`, `Aurora`, `Prism`, `Horizon Glow`, `Corner Halos`, `Orbit`, `Dual Orbit`, `Pulse`, `Side Curtains`, `Wave`), and automatic per-track style selection.
2. **Hi-Res Album Art & Liquid Wave Backdrop** (`src/rim/dominantColors.ts`, `src/backdrop/mirroredArtShader.ts`, `src/components/MotionArtworkView.tsx`): fetches up to `2000x2000` Apple catalog covers, `1200x1200` YouTube Music art, and `maxresdefault` fallbacks, rendered at up to 2x HiDPI with WebGL2 mipmaps, Contrast Adaptive Sharpening, and 4 animated backdrop modes (`Liquid Wave`, `Aurora Silk`, `Beat Pulse`, `Studio Crisp`).
3. **Real-Time Beat Sync** (`src/audio/beatDetector.ts`): Web Audio FFT bass onset detector with running median BPM estimation and drop-bloom envelope using browser tab/system audio (`getDisplayMedia`, never microphone).
4. **Synced Lyrics Overlay** (`src/components/VerciLyricsOverlay.tsx`, `src/lyrics/verciCatalog.ts`): fetches live LRC lyrics from `https://lrclib.net` and renders 16 animated styles across 4 families (`Aesthetic & Cinema`: Apple Glass, Cinema, Neon Aura, Vinyl Card; plus Kinetic Type, Motion Scenes, and iOS Screens) and 7 fonts with Bluetooth delay sync nudges.
5. **Liquid-Glass YouTube Music Browser** (`src/components/LibraryPanel.tsx`): album-tinted frosted glass drawer with instant search + live autocomplete, direct `music.youtube.com` / YouTube URL resolution, curated mood mixes, Listen Again history, Now Playing spotlight, Quick Picks radio, Up Next queue with Shuffle/Repeat/Endless Autoplay, and Google-connected Liked Songs & Playlists.
6. **Dual Control Layouts** (`src/App.tsx`, `src/components/MacSettingsPopover.tsx`): switch between horizontal bottom controls and a MacBook Lockscreen vertical liquid-glass control rail with a vertical volume capsule.
7. **Secure Google OAuth 2.0 + PKCE BFF** (`server/oauth.ts`, `server/tokenStore.ts`):
   - Authorization Code Flow with PKCE (`S256`) and constant-time CSRF `state` validation.
   - Binds strictly to `127.0.0.1` loopback (RFC 8252).
   - Stores OAuth tokens server-side only, encrypted at rest with **AES-256-GCM** (`.data/sessions.enc`), using an `HttpOnly; SameSite=Lax` session cookie.
   - Least-privilege scope (`youtube.readonly openid profile`), automatic token refresh, and remote revocation on sign-out.

## Keyboard Shortcuts

Shortcuts work while TV-OS is focused, outside text inputs and dropdowns. `O`, `M` and `Alt + Shift + M` also work in the floating player.

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` | Seek backward 15 seconds |
| `→` | Seek forward 15 seconds |
| `L` | Toggle full-screen synced lyrics overlay (expands artwork if collapsed) |
| `E` | Expand / collapse full-bleed album artwork |
| `M` | Open / close YouTube Music, starting on the queue |
| `S` | Open / close TV-OS Settings popover |
| `O` | Open or close the floating player |
| `Shift + O` | Toggle horizontal controls vs. vertical MacBook Lockscreen rail |
| `Alt + Shift + M` | Switch between compact and expanded floating player |
| `R` | Cycle WebGL2 Rim Light style across all 10 styles and `Auto` |
| `Y` | Cycle synced lyrics style across all 16 styles and `Auto` |
| `N` | Show or hide the next two lyric lines (future lyrics) |
| `B` | Cycle full-screen artwork animation (`Liquid Wave`, `Aurora Silk`, `Beat Pulse`, `Studio Crisp`) |
| `F` | Toggle browser fullscreen |
| `Esc` | Dismiss overlays in order: Volume → Settings → YouTube Music → Full-bleed artwork |

### Drawer & Focused Controls

| Shortcut | Context | Action |
| --- | --- | --- |
| `/` | YouTube Music popup open | Focus the search / link input |
| `↑` / `↓` | Search input focused | Navigate search suggestions and preview in the box |
| `Enter` | Search input focused | Fill selected suggestion in the box and search |
| `Esc` | Search input focused | Close autocomplete and blur input |
| `←` / `↓` or `→` / `↑` | Seek or Settings slider focused | Step slider value down / up |
| `Home` / `End` | Seek or Settings slider focused | Jump to minimum / maximum value |
| `↑` / `→` or `↓` / `←` | Vertical volume pill focused | Increase / decrease volume by 5% |
| `M` | Vertical volume pill focused | Mute / unmute |
| `Shift + Click` | Settings timing `-` / `+` buttons | Nudge lyrics sync by ±1.00s (normal click: ±0.25s) |

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
3. **YouTube Music OAuth (optional, needed for Liked Songs and Playlists)**:
   - Open Google Cloud Console → **APIs & Services → Library** → enable **YouTube Data API v3**.
   - Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID** (Web application).
   - Add authorized redirect URI: `http://127.0.0.1:4174/api/auth/callback`.
   - Paste `GOOGLE_CLIENT_ID` (and `GOOGLE_CLIENT_SECRET` if using a Web client) into `.env`.
4. **Spotify OAuth (optional, enables Spotify switcher & library in Settings)**:
   - Open [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) → **Create app**.
   - Add Redirect URI: `http://127.0.0.1:4174/api/auth/spotify/callback` (Spotify requires `127.0.0.1`, not `localhost`).
   - Paste `SPOTIFY_CLIENT_ID` into `.env` (no client secret needed; TV-OS uses PKCE `S256`).
   - Open **Settings (`S`)** inside TV-OS to connect your account and switch the `(M)` player between **YouTube Music** and **Spotify**.
5. Run the web app in dev:
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173`.

## Windows Desktop App (`.exe`) & Auto-Updates

TV-OS packages as a Windows NSIS installer (`TV-OS-Setup-<version>.exe`) using Electron and `electron-builder`. The desktop app runs the Express BFF in-process, stores encrypted sessions in `%APPDATA%\TV-OS\data`, supports system-browser OAuth for Google and Spotify, and checks GitHub Releases automatically for updates.

Run locally in Electron:
```bash
npm run desktop
```

Build a local Windows `.exe` installer (output in `release/`):
```bash
npm run dist:win
```

### How to Publish Updates

Installed TV-OS apps automatically check `https://github.com/rohan-bhaskaran/TV-OS/releases/latest/download/latest.yml` on launch and every 4 hours, then prompt users to download and restart.

**One-time GitHub setup**: In your GitHub repo go to **Settings → Secrets and variables → Actions** and add:
- `SPOTIFY_CLIENT_ID`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET` (if using a Google Web OAuth client)

**Publish a new version** (triggers `.github/workflows/release.yml` automatically):
```bash
npm version patch              # bumps package.json (e.g. 1.0.0 -> 1.0.1) and creates tag v1.0.1
git push origin main --follow-tags
```
GitHub Actions builds `TV-OS-Setup-<version>.exe`, `.blockmap`, and `latest.yml` on `windows-latest` and publishes the GitHub Release automatically.

**Alternative local publish** (without GitHub Actions):
```powershell
$env:GH_TOKEN = "<your-github-personal-access-token>"
npm run release:win
```

## Landing page

`npm run landing` builds the page in `landing/` and serves it at `http://localhost:4190`. Visit and download counts are at `/stats`. The name, download link and demo songs are set in `landing/site.ts`.

To host it, run `landing/server.mjs` on Node 22.13 or later with `STATS_KEY` set to a stats password and `DATA_DIR` on a disk that persists. Set `TRUST_PROXY=1` when it is behind a proxy.

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run build
```
