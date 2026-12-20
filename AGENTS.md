# AGENTS.md

Technical reference and working conventions for coding agents contributing to **TV-OS (`lumn-ytmusic`)**.

## 1. Stack and Runtime Topology

- **Frontend**: React 19, TypeScript 5.8, Vite 6 (`http://localhost:5173`), custom WebGL2 (GLSL ES 3.00) shaders, `lucide-react` icons, single stylesheet (`src/styles.css`).
- **Backend (BFF)**: Express 5 (`server/index.ts`) bound strictly to `http://127.0.0.1:4174` (loopback only per RFC 8252). Vite proxies `/api/*` to `127.0.0.1:4174` in dev (`vite.config.ts`).
- **Audio playback**: Hidden YouTube IFrame Player API (`src/player/YouTubePlayer.tsx`). Must be opened via `http://localhost:5173` (YouTube blocks embedded playback on `127.0.0.1` with error `150`).
- **Tests / Tooling**: Vitest 3 (`vitest run`), ESLint 9 flat config (`eslint.config.js`), dual `tsconfig.json` (client) + `tsconfig.server.json` (Node ESM output in `dist-server/`).

## 2. Commands

Run all four verification checks before finishing any change:

```bash
npm run lint       # eslint src server
npm run typecheck  # tsc --noEmit && tsc -p tsconfig.server.json --noEmit
npm test           # vitest run
npm run build      # tsc --noEmit && vite build && tsc -p tsconfig.server.json
```

Development and production servers:

```bash
npm run dev        # concurrently: tsx watch server/index.ts + vite
npm start          # node dist-server/index.js (serves built dist/)
```

## 3. Repository Map

### Server (`server/`)
- `server/index.ts` — Express BFF entry point: OAuth routes, YouTube Data API v3 proxy, YouTube Music InnerTube routes, LRCLIB proxy, multi-source artwork catalog route, HLS-to-MP4 motion video route, and CORS-safe `/api/artwork` image proxy.
- `server/ytMusicPublic.ts` — Pure `music.youtube.com` (`WEB_REMIX`) InnerTube client: Songs-only search, autocomplete, `RDAMVM` Up Next radio, Related-tab shuffle discovery (`MPTRt_...`), and curated mood queries.
- `server/motionArtwork.ts` — Multi-source artwork aggregator (Apple Music 2000px + motion HLS video, iTunes 2000px masters/editions, YouTube Music 1200px square, MusicBrainz + Cover Art Archive 1200px, YouTube `maxresdefault` still), asset deduplication, SSRF URL allowlist, and CMAF HLS-to-MP4 stitcher.
- `server/oauth.ts` — Google OAuth 2.0 + PKCE (`S256`), constant-time CSRF state comparison, token exchange/refresh/revocation.
- `server/tokenStore.ts` — AES-256-GCM encrypted session store persisted in `.data/sessions.enc` using `.data/master.key` or `TOKEN_ENCRYPTION_KEY`.

### Client (`src/`)
- `src/App.tsx` — Root state orchestrator: playback, queue, autoplay, YouTube Music Related shuffle, artwork source cycling, smart style auto-picking, keyboard shortcuts, bottom dock, and vertical lockscreen rail.
- `src/types.ts` — Shared TypeScript interfaces (`Track`, `ArtworkCandidate`, `CatalogArtwork`, `LumnSettings`, `RimStyle`, `BackdropStyle`, `LyricsStyle`, `LyricsFont`).
- `src/styles.css` — Complete Liquid-Glass OLED design system, animated rail transitions, dock, popovers, library drawer, and lyrics styles.
- `src/backdrop/mirroredArtShader.ts` — WebGL2 full-bleed mirrored artwork shader (up to 2x DPR, mipmaps, CAS sharpening, 13-tap wing blur, GPU crossfade, OLED dither, 8 studio FX modes).
- `src/backdrop/smartBackdropStyle.ts` — Studio-quality Artwork FX auto-selector (`chooseSmartBackdropStyle`) + style labels/order.
- `src/backdrop/artworkDedupe.ts` — Non-blocking client-side perceptual artwork deduplication (`64-bit dHash` + `4x4 RGB` grid over tiny 2–15 KB thumbnails with LRU cache).
- `src/rim/rimShader.ts` — WebGL2 GLSL ES 3.00 port of Lumn's screen-edge rim shader (10 rim styles).
- `src/rim/smartRimStyle.ts` — Per-song Rim Style auto-selector (`chooseSmartRimStyle`).
- `src/rim/dominantColors.ts` — Canvas dominant palette extraction (`hot`, `deep`, `balance`, 3 UI accents) + RGB/HSV/Hex helpers.
- `src/lyrics/verciCatalog.ts` — 17 lyrics styles across 4 families, 7 fonts, and `chooseSmartLyricsStyle`.
- `src/lyrics/lrcParser.ts` — LRC and enhanced word-tag parser, interlude detection, and YouTube URL/ID extractor.
- `src/audio/beatDetector.ts` & `src/audio/musicSyncClock.ts` — Tab/system audio (`getDisplayMedia`) FFT bass onset detector, median BPM tracker, and animation clock.
- `src/components/MirroredArtBackdrop.tsx` — Drives `MirroredArtRenderer` at 60 FPS with damped speed/bloom/dim and image-to-video GPU crossfade.
- `src/components/MotionArtworkView.tsx` — Album cover card rendering static artwork and optional looping Apple motion MP4.
- `src/components/RimOverlay.tsx` — Full-viewport WebGL2 rim overlay canvas.
- `src/components/VerciLyricsOverlay.tsx` — Full-screen synced lyrics renderer.
- `src/components/LibraryPanel.tsx` — YouTube Music Liquid-Glass drawer (Home/Moods, Queue/Autoplay/Shuffle, Liked, Playlists, Search + autocomplete).
- `src/components/MacSettingsPopover.tsx` — Settings popover (Rim, Color Override, Lyrics, Motion/Artwork FX, Volume, Beat Sync).
- `src/player/YouTubePlayer.tsx` — Hidden 200x200 YouTube IFrame controller with progress polling and track-switch guard.

## 4. API Endpoints

| Route | Upstream | Auth | Purpose |
| --- | --- | --- | --- |
| `GET /api/auth/status` | Local session store | Cookie | Reports OAuth config and sign-in state |
| `GET /api/auth/login` | Google OAuth 2.0 | None | Starts PKCE S256 login flow |
| `GET /api/auth/callback` | Google OAuth 2.0 | State | Exchanges code, stores encrypted session, cross-loopback handoff to `localhost` |
| `GET /api/auth/finish` | Local handoff map | Token | Binds `HttpOnly` cookie on `localhost` |
| `POST /api/auth/logout` | Google revoke | Cookie | Revokes remote token and clears session |
| `GET /api/ytmusic/search?q=` | `music.youtube.com/youtubei/v1/search` | None | Songs-only YouTube Music search |
| `GET /api/ytmusic/autocomplete?q=` | `music.youtube.com/youtubei/v1/music/get_search_suggestions` | None | Music search autocomplete |
| `GET /api/ytmusic/suggestions?v=&title=&artist=` | `music.youtube.com/youtubei/v1/next` (`RDAMVM`) | None | Up Next / Autoplay radio queue |
| `GET /api/ytmusic/shuffle?v=&title=&artist=&exclude=` | `music.youtube.com` `next` + Related `browse` (`MPTRt_`) | None | Artist-varied shuffled related songs |
| `GET /api/ytmusic/explore?mood=` | `music.youtube.com` search (`maxDurationSec=720`) | None | Curated mood feeds filtered to single songs |
| `GET /api/ytmusic/oembed?v=` | `youtube.com/oembed` + watch page | None | Resolves pasted YouTube / YouTube Music URLs |
| `GET /api/ytmusic/liked` | YouTube Data API v3 (`myRating=like`) | OAuth | User liked music (prefers `categoryId === '10'`) |
| `GET /api/ytmusic/playlists` | YouTube Data API v3 (`mine=true`) | OAuth | User-owned playlists |
| `GET /api/ytmusic/playlist-items?playlistId=&title=` | YouTube Data API v3 (`playlistItems` + `videos`) | OAuth | Tracks inside a playlist (skips deleted/private) |
| `GET /api/lyrics?track=&artist=&album=&duration=` | `lrclib.net` | None | Synced/plain lyrics (1h cache) |
| `GET /api/artwork/catalog?track=&artist=&album=&v=&ytArt=` | Apple Music, iTunes, MusicBrainz+CAA, YTM, YT `maxres` | None | Parallel ranked artwork candidates + motion URL (6h cache) |
| `GET /api/artwork/motion-mp4?url=` | Apple HLS CDN | None | Stitches CMAF HLS segments into MP4 (1h LRU cache) |
| `GET /api/artwork?url=` | Allowlisted HTTPS image hosts | None | CORS-safe image proxy for Canvas & WebGL2 |

## 5. Key Architectural Invariants

1. **Ephemeral Per-Song Overrides**: `manualRimStyle`, `manualBackdropStyle`, `manualLyricsStyle`, `manualLyricsFont`, and `artworkIndex` live in React state only. They MUST NOT be persisted to `localStorage` and MUST reset when `currentTrack?.id` changes.
2. **Bottom-to-Side Control Rail Animation**: `.mac-lockscreen-rail` and `.mac-transport-wrap` in `src/App.tsx` stay mounted whenever `displayTrack` exists, toggling `.is-visible` / `.is-docked-side`, `aria-hidden`, and `inert`. Do not conditionally unmount them, or the bottom-to-side spring glide will regress into a hard pop.
3. **Zero-Lag Multi-Source Artwork**: Render `currentTrack.artworkUrl` immediately on track selection. `resolveCatalogArtwork` fetches Apple Music, iTunes editions, Cover Art Archive, and YouTube `maxresdefault` in parallel via `Promise.allSettled` with strict timeouts (1.5s–2.6s) and caches for 6 hours. Deduplicate URLs/asset IDs on the server via `artworkAssetKey`, then collapse visually identical cross-site covers asynchronously on the client via `deduplicateArtworksVisually` using tiny thumbnails (~2–15 KB) so the toggle only cycles distinct artworks. When the user cycles away from index `0` to a non-Apple artwork, suppress Apple motion video so the chosen static cover is actually displayed.
4. **YouTube Music Shuffle Discovery**: `RDAMVM` `next` with `params: 'wAEB'` or `AUTOMIX_SETTING_DISCOVER` returns empty on public `WEB_REMIX`. Always use `AUTOMIX_SETTING_NORMAL` to obtain both `Up next` tracks and the `Related` tab's `MPTRt_...` `browseId`, then call `youtubei/v1/browse` and apply `shuffleTracksWithVariety` while excluding `playedShuffleIdsRef`.
5. **Bottom Dock Layout (7 controls)**:
   1. Orientation toggle (`O`) — animates controls between bottom and left vertical rail.
   2. Lyrics Style cycle (`Y`).
   3. Artwork FX cycle (`B`) — cycles 8 WebGL2 studio FX + `Auto`.
   4. Settings pill (`S`) — includes Rim Glow switch, Volume slider, Lyrics, Artwork FX, Beat Sync.
   5. YouTube Music Library drawer (`M`).
   6. Artwork source switcher (`A`) — cycles ranked artwork variants from Apple Music, iTunes, YouTube Music, Cover Art Archive, and YouTube video still.
   7. Rim Style cycle (`R`).
6. **WebGL2 Shader Standards**: Keep the center album tile sharp with Contrast Adaptive Sharpening (`sampleCrispCenter`) and weight distortion/effects by `wingFactor` so album artwork and overlaid lyrics stay legible. Preserve the sub-pixel OLED dither at the end of the fragment shader.

## 6. Security Rules

- Never commit `.env`, `.data/master.key`, or `.data/sessions.enc`.
- Keep the BFF bound strictly to `127.0.0.1`.
- Never expose OAuth tokens to the frontend; keep them encrypted server-side behind the `HttpOnly` `lumn_sid` cookie.
- Every URL fetched by `/api/artwork` or `/api/artwork/motion-mp4` MUST pass `isAllowedMediaUrl` (HTTPS only, explicit host allowlist), including post-redirect `imgRes.url` checks to prevent SSRF.

## 7. Known Constraints

- **YouTube Data API v3 Playlists**: `playlists?mine=true` only returns playlists owned by the signed-in user, not third-party albums or playlists saved to a YouTube Music library.
- **Deezer API**: Geo-restricted on some residential/regional IPs (returns empty `data: []`); do not add Deezer as a required artwork provider.
- **Audio Capture**: Live Beat Sync uses `getDisplayMedia` (tab/system audio) rather than microphone access, which requires an explicit user gesture in a Chromium browser.
