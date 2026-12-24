# Movies 4U — watch movies in sync

A two-person "watch together" site: link up with a partner, pick a movie or
show, and watch it in real time with synced play/pause/seek, a built-in
chat, and shared watch history — all playing in-page, no third-party tab.

## Features

- **No sign-up, no room codes to remember.** Pick a display name once (saved
  to this browser) and either create a room or use an invite link. A room
  code still exists under the hood for the first invite, but routine
  return visits use a one-tap **Reconnect** from the home screen instead of
  typing/showing a code.
- **Partner-gated playback.** You can't start watching alone — the server
  itself refuses `start-watching` unless both seats are connected.
- **Synced playback.** Play, pause, and seek on either side mirror to the
  other within ~1–2s.
- **Shared watch history.** Every title you've watched together shows up as
  "Continue watching together" with a resume point, kept per room
  indefinitely (not just for a session).
- **Live partner-browsing glimpse.** While either of you is browsing the
  catalog, the other can see what you're hovering over in the chat panel.
- **Related videos.** Under the player, a genre-matched "More like this"
  row (FRAMEX/BERA have no dedicated recommendations endpoint, so this is
  sourced from the same category as the currently playing title).
- **Persistent chat**, scoped to the room, synced live between both sides.

## Stack

- TanStack Start (React 19) on Cloudflare Workers, via `@cloudflare/vite-plugin`.
- A Durable Object (`Room`) per room code holds both participants' seats
  (keyed by a stable per-browser `viewerId`, not by WebSocket), the
  selected movie, playback state, chat log, and watch history — all
  persisted indefinitely. A disconnect only marks that seat offline; the
  room and its history are always there to reconnect to later, by design.
- Movie catalog + streaming via the **FRAMEX API** (`framex.wolvarex.com`)
  as the primary source — one TMDB-wide catalog (Popular/Latest/Upcoming),
  real full-text search, genre categories, and signed HLS playback — with
  the **BERA Tech API** (`api.beratech.loc.cc`) kept as an automatic
  fallback if FRAMEX is unreachable, rate-limited, or out of tokens.
  Either way, playback is served through a same-origin signed-token proxy
  (`/api/stream`) so the browser never talks to an upstream host directly.

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in FRAMEX_API_KEY and BERA_API_KEY
npm run dev
```

## Deploy (Cloudflare Workers)

```bash
npx wrangler secret put FRAMEX_API_KEY
npx wrangler secret put BERA_API_KEY
npm run deploy
```

`FRAMEX_API_KEY` and `BERA_API_KEY` are only ever Cloudflare **secrets**
(`wrangler secret put`, encrypted at rest, never written to `wrangler.jsonc`
or git) — neither is declared under `vars` in `wrangler.jsonc`. Locally,
`.dev.vars` (gitignored) plays the same role; the Cloudflare Vite plugin
loads it automatically.

## Notes on the movie API

**FRAMEX is primary.** Every title it returns (discover, trending, search,
categories) already carries the real TMDB id + type, so no extra matching
is needed to resolve a working stream. FRAMEX is token-metered (1 token = 1
request, including issuing a playback URL), so catalog/category/search/
detail responses are cached server-side; a title's playability is only
confirmed once, lazily, when it's actually picked to watch (by probing the
issued HLS URL — FRAMEX's own `/stream-url` returns 200 even for ids with
no real source, so a probe of the result is the only reliable signal).

**BERA is the fallback**, used automatically whenever FRAMEX throws, is
rate-limited, or reports `402 INSUFFICIENT_TOKENS`. BERA's `subjectId`-based
detail/download/stream routes (the ones its search/trending/lists endpoints
point to) are currently returning 502s upstream, including BERA's own
documented example in `/docs`. The fallback path therefore browses via
`/api/movies/discover?type=movie|tv&provider=8|11|283` (the only providers
with non-empty TMDB-backed catalogs) and resolves detail/stream exclusively
through TMDB ids (`/api/movies/movie/:tmdbId`,
`/api/movies/stream/movie/:tmdbId`, etc.), which are reliable end-to-end.
