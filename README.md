# Together — watch movies in sync

A two-person "watch together" site: create a room, share the code, pick a
movie or show, and watch it in real time with synced play/pause/seek and a
built-in chat — all playing in-page, no third-party tab.

## Stack

- TanStack Start (React 19) on Cloudflare Workers, via `@cloudflare/vite-plugin`.
- A Durable Object (`Room`) per room code holds the two WebSocket
  connections, the selected movie, playback state, and chat log — and
  closes the room for both sides the instant either person disconnects.
- Movie catalog + streaming via the BERA Tech API (`api.beratech.loc.cc`),
  browsed through TMDB-backed `discover` (Netflix/MUBI/Crunchyroll
  catalogs) and played back through a same-origin signed-token proxy
  (`/api/stream`) so the browser never talks to the upstream host directly.

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in BERA_API_KEY
npm run dev
```

## Deploy (Cloudflare Workers)

```bash
npx wrangler secret put BERA_API_KEY
npm run deploy
```

`BERA_API_KEY` is only ever a Cloudflare **secret** (`wrangler secret put`,
encrypted at rest, never written to `wrangler.jsonc` or git) — it is never
declared under `vars` in `wrangler.jsonc`. Locally, `.dev.vars` (gitignored)
plays the same role; the Cloudflare Vite plugin loads it automatically.

## Notes on the movie API

BERA's `subjectId`-based detail/download/stream routes (the ones its
search/trending/lists endpoints point to) are currently returning 502s
upstream, including BERA's own documented example in `/docs`. This app
therefore browses via `/api/movies/discover?type=movie|tv&provider=8|11|283`
(the only providers with non-empty TMDB-backed catalogs) and resolves
detail/stream exclusively through TMDB ids (`/api/movies/movie/:tmdbId`,
`/api/movies/stream/movie/:tmdbId`, etc.), which are reliable end-to-end.
