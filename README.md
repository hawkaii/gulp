# GULP

A parody chat toy: type an AI prompt, watch the model estimate its water bill, and watch cartoon CEOs drink it.

## What it does

- **No sidebar.** One chat thread. A top scoreboard shows the running water score, drops and prompts.
- **Big drinkers.** Once the chat starts, Ram and Dario grow to 30vw and the chat column narrows to 540px. They may overlap old chat.
- **Tap pipes.** Two steel pipes with a brass tap manifold, brass collars and flared nozzles run from the tap to just above each mouth. The water travels sideways through the pipes and falls into the open mouths. On small screens the pipes are hidden and the drops arc from the tap.
- **Wall of Thirst leaderboard + daily challenge + streaks.** The game: drink as much water as you can in one session. On your first visit Gulp opens the username form right away (you can skip; skipped players get an anonymous pill/logo and post as Anonymous with a per-browser anon id). When the finish bill opens, Gulp posts the score automatically under the saved @handle or as Anonymous. One best score per handle or anon browser id, ranked by mL; top 10 get a shout-out and link to their X profile. D1 `0004_daily_streaks.sql` adds `daily_scores` (best single session per UTC day) and `player_streaks` (current/longest consecutive UTC days with a posted session). `/leaderboard/` has **Today / All-time / Streaks** tabs, and Today shows a 14-day SVG median graph with today's `#1` marker and a `you` marker. The header shows your saved @handle or anonymous pill, `today #N`, a `N-day streak` pill and the all-time `#1` score. The finish bill shows `today #N` and streak chips. Page: `/leaderboard/`.
- **Session import.** A big card in the chat opens an import sheet. Drop Claude Code or Codex JSONL exports, or paste an `opencode export` JSON. Files stay in the browser. Tokens and thinking turn into water, Wh, CO₂ and glasses. Cached input counts at 0.25× by default with a full-rate toggle. Imports are report-only.
- **Agent upload + simulation link.** The import sheet has a copyable prompt. Paste it into Claude Code, Codex or OpenCode. The agent runs the Node CLI `gulp-upload` through `npx` (packed at `/agent/gulp-upload-1.0.0.tgz`, source in `packages/gulp-upload/`): no Python, cached after first run, streams Claude Code and Codex JSONL, reads OpenCode's local SQLite database directly (Node 22.5+, falling back to `opencode session export`), extracts user prompt text (1000-char cap), posts token totals, per-prompt counts and prompt text to `POST /api/simulate`, and prints a `/s/<id>` link. That link opens Gulp in replay mode: the real prompt text is injected into the chat one by one at about a 1-second delay, using the real per-prompt token data for water, drops, belly growth and blasts. The replay bar has a `2×` speed toggle, `finish` to jump to the end and `receipt` to open the full bill, plus provider/model logos. Replay links wait behind a `play with sound` button because browsers block autoplay; normal play unlocks sound on the first pointer or key gesture. Tool output, assistant replies and file attachments are not uploaded. The legacy Python helper remains at `/agent/upload.py`.
- **One compact slip per prompt.** No full receipt in the chat.
- **Finish & bill.** The finish button opens a session receipt with totals for every prompt. Details are collapsed behind a **show full details** button.
- **Glass UI.** The end bill shows one small glass per full 250 mL glass (up to 600 icons, then a +N note), a big glass count, and a percentage note for the partial glass.
- **Shareable bill.** Share on X, copy link or native share creates a `/s/<id>` link storing token totals, per-prompt token counts and prompt text. `/s/<id>` serves Open Graph title/description from D1 so the link previews with the session millilitres and glass count.
- **Belly balloons.** Each character has three generated art stages: flat, a round belly, and a huge hippo-sized belly. The shirt rides up with a smooth scale transition as the belly grows. At 20 mL the bellies are full, they blast off with water jets firing from their legs, bounce around the page as balloons with water splashes, then glide back at normal flight speed and land with a cartoon squash while the belly deflates. Replay uses the same full-speed flight as normal prompts. Click a flying character to kick it.
- **Model picker.** GPT-6.3 Astra is the default. GPT-6.1 Terra, GPT-6 Luna, Claude Fable/Opus/Sonnet, Gemini 4 Neon/Hydrogen are included. Effort can be `auto`, or each model's supported reasoning level.
- **Model data** comes from a local snapshot of [models.dev](https://models.dev) (MIT). Prices are USD per 1M tokens.
- **Task-size estimate.** A quick question, a plain website request, a code task, a research job or a full multi-part build get different bills. A bare "make a website" is a small build. A long build job needs concrete parts such as auth, a database and tests. Effort changes thinking and answer tokens, not the number of steps. Image and video requests add a rough media cost.

## Numbers

The base anchor is OpenAI's July 2026 median query from [the inference study](https://openai.com/index/how-much-water-and-electricity-does-ai-use/):

| Measure (median query) | Amount |
|---|---|
| Electricity | 0.33 Wh |
| Water at the data center | 0.002 mL |
| Water to generate the electricity (U.S.) | 0.91 mL |
| CO₂e (U.S.) | 0.15 g |

The toy treats about **1,210 active tokens** as one median query. Active tokens are uncached input + thinking + answer tokens. Input text is counted with `gpt-tokenizer` (`o200k_base`). Output and thinking tokens are predicted from task type and effort.

These are estimates for a joke, not measurements. The exact bill depends on the real model, site, grid and cooling system.

This is a parody. Not affiliated with OpenAI, Anthropic, Google, or the people caricatured.

## Run

```sh
bun install
bun run dev
```

```sh
bun run test
bun run build
bun run preview
```

## Hosting

Live at https://gulp.gradientdescent.wiki/ on Cloudflare Worker `gulp`: static assets from `dist/` plus a small Worker script for the leaderboard API (`/api/leaderboard`) backed by D1 database `gulp-leaderboard`.

```sh
npx wrangler d1 migrations apply gulp-leaderboard --remote
bun run build
CLOUDFLARE_ACCOUNT_ID=be81ede150ef513d9cca95557a5ef702 npx wrangler deploy
```

Local full stack (Worker + D1 + built site): `bun run build`, then `npx wrangler dev`.

## Files

- `index.html` — shell, chat, scoreboard, session bill, glass and belly overlays
- `src/style.css` — risograph / alt-comic look
- `src/main.ts` — canvas drops, gulps, score, chat, finish bill, glass and belly hooks
- `src/belly.ts` — belly fullness and belly art crossfade weights
- `src/pipe.ts` — bent tap pipes and the nozzle above each mouth
- `src/flight.ts` — balloon flight: 2D physics, wall and pair bounces, kicks
- `src/estimate.ts` — task-size and token → water/power/CO₂ estimate
- `src/models.ts` — models.dev snapshot with efforts and prices
- `src/session-parse.ts` — Claude Code, Codex and OpenCode session parsers + token usage and prompt events
- `src/main.ts` — also runs `/s/<id>` replay mode on the main page
- `src/water.ts` — shared token → water/Wh/CO₂ math (browser and Worker)
- `public/agent/upload.py` — Python agent helper: finds newest session, sends totals, prints link
- `migrations/0003_simulations.sql` — D1 table for simulation links
- `worker/index.ts` — leaderboard API (GET/POST `/api/leaderboard`)
- `migrations/` — D1 schema for `scores` and the write rate limit
- `leaderboard/index.html`, `src/leaderboard.ts`, `src/leaderboard.css` — Wall of Thirst page
- `faq/index.html`, `src/faq.ts`, `src/faq.css` — FAQ page
- `wrangler.jsonc` — Worker `gulp`, static assets, D1 binding, custom domain
- `public/art/` — generated characters at three belly stages (`sam-0..2.webp`, `dario-0..2.webp`) and the cartoon campus backdrop
- `public/brand/` — Gradient Descent marks
