# Movies 4U — watch together, solo or with a partner

Movies 4U is a browser-based watch room. A viewer can create or revisit a room, browse movies and series, inspect title details, and start playback alone. A partner can join later through the invite link and follow the room's selected title and synchronized playback.

## Features

- **Solo-first rooms.** A second person is not required to browse, select a title, or start watching. When a partner joins, playback state, room chat, and the selected movie or episode are shared.
- **Reconnecting seats.** Room membership is keyed by a stable browser viewer ID rather than a WebSocket connection. Returning participants reclaim their seat after reconnects; transient connection failures are retried instead of being treated as a full room.
- **Persistent room state.** Cloudflare Durable Objects store the room's selected title, playback state, participants, chat, and watch history. The app configures no room-expiration timer.
- **Series support.** Room details include season and episode selection, available season/episode counts when the catalog provides them, and a Netflix-style “Up next” prompt near an episode's end.
- **Player controls.** Synchronized play/pause/seek, 10-second skip, volume/mute, keyboard shortcuts, fullscreen, picture-in-picture, retry, and subtitle selection when tracks are available.
- **Room chat.** Chat messages remain scoped to the room. Drafts survive connection failures and the inline-to-player chat transition; server acknowledgments, rate-limit responses, and idempotent retries prevent silent loss or duplicate sends.
- **Same-origin media proxy.** HLS playlists and segments, MP4 range requests, and subtitle files are relayed through `/api/stream`. Short-lived AES-GCM encrypted tokens keep upstream URLs and provider credentials out of browser-visible query values. Only the FRAMEX and BERA provider hosts are allowed by default; add trusted playback CDNs explicitly.
- **Stronger room codes.** New room codes use 12 cryptographically random characters from a 32-character alphabet. Existing room links remain supported.

## Stack

- TanStack Start (React 19) on Cloudflare Workers, via `@cloudflare/vite-plugin`.
- One Cloudflare Durable Object per room.
- FRAMEX is the primary catalog and playback source; BERA remains the fallback.

## FRAMEX integration

Catalog browsing uses FRAMEX v1 trending, popular, latest, and upcoming routes; search tries `/api/v1/search` and falls back to `/api/v2/search`; title details try v1 and then v2. Category browsing uses `/api/v1/categories`, with `/api/v1/genres` as a fallback (and v2 genres if necessary).

Playback is resolved lazily after a viewer starts watching, not during browsing. The server tries `/api/play-links`, then `/api/v1/stream-url`, and then the FRAMEX CDN/BFF relays (`/api/cdn/stream`, `/api/bff/hls`, and `/api/bff/stream`) when earlier sources do not work. Subtitle tracks are requested from `/api/subtitles` only after playback begins. Credentials stay server-side and are never sent to third-party subtitle hosts; every initial media URL, playlist child, and redirect is checked before fetch. BERA remains available when FRAMEX is unavailable or returns no playable source.

FRAMEX is token-metered. API calls and issued playback links may consume tokens; HLS segments and media range follow-through are described by FRAMEX as free. The app caches catalog/detail data and resolves playback only when needed. Review FRAMEX's current documentation and account balance before production use: <https://framex.wolvarex.com/docs>.

## Local development

```bash
npm ci
cp .dev.vars.example .dev.vars
# Add your FRAMEX_API_KEY and BERA_API_KEY to the ignored .dev.vars file.
# Set STREAM_TOKEN_SECRET to a long random value for dedicated token encryption.
# Optionally set STREAM_ALLOWED_HOSTS to trusted media hosts beyond the built-in FRAMEX/BERA hosts
# (exact hosts or *.domain.tld) if FRAMEX returns media from a separate CDN.
npm run dev
```

Never commit `.dev.vars`, API keys, or stream URLs containing credentials.

## Deploy (Cloudflare Workers)

```bash
npx wrangler secret put FRAMEX_API_KEY
npx wrangler secret put BERA_API_KEY
npx wrangler secret put STREAM_TOKEN_SECRET
npm run deploy
```

Use Cloudflare secrets for credentials; do not add API keys to `wrangler.jsonc`, source files, or frontend variables. The app can derive its stream-token encryption key from a configured provider key if `STREAM_TOKEN_SECRET` is absent, but a dedicated random secret is recommended. The proxy allows `framex.wolvarex.com` and `api.beratech.loc.cc` by default; add only trusted playback CDN hosts to the server-side `STREAM_ALLOWED_HOSTS` variable (comma-separated exact hostnames or `*.domain.tld` entries). IP literals, single-label, localhost/private/reserved hosts, and nonstandard ports are always rejected. Rotate any key that has been pasted into chat, tickets, or other public/untrusted places before deployment.

## Checks

```bash
npm run typecheck
npm run build
```
