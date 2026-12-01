# Rollionaire

**Roll. Build. Rule the board.** — a 2.5D online property-trading board game for up to 4 players, built with Three.js, React and Node.

Classic property-trading rules (buy districts, collect rent, build houses → hotels, auctions, trading, mortgages, jail, bankruptcy) on an original board and brand: a floating-island city with eight districts, four transit lines, two utilities and two card decks (**Jackpot** and **Twist**).

---

## Quick start

Requirements: **Node 22.13+** (uses the built-in `node:sqlite`, no native modules).

```bash
npm install
npm run dev
```

Open http://localhost:5173. The Vite client proxies `/api`, `/uploads` and `/socket.io` to the game server on port 3001.

To test multiplayer on one machine, open a second window on http://127.0.0.1:5173 (a different origin keeps a separate guest login). Create a table in one, then either invite the other by the player ID shown on its home screen, or open the table's invite link in it.

### Admin panel

The admin panel lives at **`/admin`** (http://localhost:5173/admin in dev) and opens with an **access code**. Set the code once on the machine that runs the server. It is asked for twice and never shown:

```bash
npm run admin -- set-code     # set or change the access code (only a salted hash is stored)
npm run admin -- lock         # sign out every open panel session
npm run admin -- hash-code    # or: print a hash to put in the ADMIN_CODE_HASH env var instead
```

How the code is protected:
- The code is not in the source, the build or the database. The server keeps only a salted scrypt hash, in the database or in `ADMIN_CODE_HASH`.
- Unlocking gives the browser a random session in an HttpOnly, SameSite=Strict cookie. Sessions end after 12 hours, or 3 idle hours. Wrong codes are slowed down and limited to 5 tries per 15 minutes per IP, and every attempt is written to the audit log.
- The panel is a separate build (`client/admin.html`, `vite.admin.config.ts`). The public game bundle doesn't mention it. In production, without a session, `/admin` is only a bare code prompt and the panel's files (`/panel-assets/…`) return 404.
- Player accounts, even ones with a staff role, can't use the admin API. Only an unlocked panel session can.
- In the panel, **Settings → Panel access** changes the code and signs out other sessions.

The rest of the CLI manages player accounts: `npm run admin -- create <username> <password> [--role …]`, `role`, `password`, `list`.

### Production

```bash
npm run build      # game → dist/client, admin panel → dist/admin, server bundle → dist/server
npm start          # serves API + websockets + the built client on PORT (default 3000)
```

| Env var | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Production HTTP/WebSocket port |
| `SERVER_PORT` | `3001` | API port in `npm run dev` |
| `DATA_DIR` | `./data` | SQLite database (`rollionaire.db`) and admin uploads (`uploads/models`, `uploads/images`) |
| `CLIENT_DIR` | `dist/client` | Built game to serve in production |
| `ADMIN_DIR` | `dist/admin` | Built admin panel, served only after the access code is accepted |
| `ADMIN_CODE_HASH` | — | Optional. A hash from `npm run admin -- hash-code`; when set it replaces the code stored in the database |
| `PUBLIC_URL` | request host (dev: `http://localhost:5173`) | Public origin used in email links and Stripe return URLs, e.g. `https://play.example.com` |
| `STRIPE_SECRET_KEY` | — | Enables real gem-pack purchases through Stripe Checkout |
| `STRIPE_WEBHOOK_SECRET` | — | Signing secret for the webhook at `POST /api/payments/stripe/webhook` |
| `PAYMENTS_SANDBOX` | off (always on in `npm run dev`) | `1` turns on the test checkout that grants gems without charging anyone. Never enable it on a public server |
| `SMTP_URL` | — | Outgoing mail, e.g. `smtps://user:pass@smtp.example.com:465`. Without it, emails are only logged and kept in the admin outbox |
| `MAIL_FROM` | `Rollionaire <no-reply@rollionaire.local>` | Sender address for verification and password-reset emails |
| `LOG_STATS` | off | Periodically log online players and open rooms |

Put it behind HTTPS (nginx, Caddy, a PaaS…) and make sure WebSocket upgrades are forwarded. Back up `DATA_DIR`: it holds every account, purchase and uploaded skin.

### Payments (Stripe)

1. Set `STRIPE_SECRET_KEY` and `PUBLIC_URL`.
2. In the Stripe dashboard add a webhook endpoint `https://<your host>/api/payments/stripe/webhook` with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` and `charge.refunded`, then set `STRIPE_WEBHOOK_SECRET` to its signing secret.
3. Gems are granted only after the signed webhook confirms payment, and each payment is credited exactly once. Refunds from the admin panel go back through Stripe and remove the gems.

Without a Stripe key (and without the sandbox) the gem store tells players purchases are unavailable; everything else still works with earned gems.

---

## Features

**Game**
- Authoritative server rules engine (`shared/engine/engine.ts`) — clients only send intents, the server validates everything.
- Full ruleset: doubles (3× → jail), jail (pay / Jail Pass / roll doubles, forced after 3 tries), rent with full-district doubling, transit & utility rents, even building, hotels, selling buildings, mortgages with 10% interest, auctions with live countdown, cash/property/Jail-Pass trading with counter-offers, debts, bankruptcy to players or the bank, 32 cards.
- Rent is charged automatically when you land on someone else's property (not on mortgaged ones). Every payment shows a Rent banner over the payer and coins at the owner, and you get a message when you pay or receive rent. If you can't pay, the game waits while you sell houses or mortgage properties, and shows how much you can still raise. If even selling everything isn't enough, you're bankrupt and everything you own goes to the player you owe. When the timer runs out, the game sells and mortgages for you, then pays or declares bankruptcy.
- House rules per table: starting cash, game length (classic or 20/30/50 rounds → richest wins), turn timer (fast/normal/relaxed/off), auctions, double rent, even build, Chill Zone jackpot, double START salary, no rent in jail, private tables, 2–4 players.
- Bots (`shared/engine/bot.ts`) that buy, bid, build, mortgage, trade district swaps and answer offers — fill empty seats or play solo.
- Keyboard: **Space** rolls the dice and ends your turn (it does whichever is next; holding it down does nothing extra), **B** buy, **A** auction, **Q/E** rotate the board.
- Turn timers with auto-play on timeout; disconnected players are auto-piloted and can reconnect mid-game (just refresh).

**3D / 2.5D presentation** (`client/src/three`)
- Floating-island diorama: rounded board slab, 40 raised tiles painted from a 4K canvas atlas, card decks, jail cell, trees, lamps, drifting clouds.
- Tokens hop tile-by-tile with squash & stretch, fly to jail, spin out on bankruptcy; dice tumble and land on the server-rolled values; houses/hotels pop up with the district's roof color; owner strips and flags; confetti, floating money labels, emotes.
- Post-processing (bloom, tilt-shift miniature effect, vignette, neutral tone mapping), PBR materials with environment lighting, soft shadows.
- Camera follows the moving token; drag to orbit, scroll to zoom, Q/E to rotate.
- Quality presets (Low / Medium / High).

**Meta**
- Accounts: one-tap guest play, register / sign in with username or email, upgrade guest → full account (keeps everything, including the player ID), email verification, forgot / reset password by email, change password, sign out of all devices (scrypt-hashed passwords, opaque session tokens).
- Player IDs: every account, guests included, gets a unique 6-character ID such as `#K7Q2XM` (no look-alike characters: no 0/O or 1/I/L). It's shown on the home screen, profile, friends list and lobby seats, and copies with one click. Staff can search players by it in the admin panel.
- Invites: from a table lobby, **Invite players** sends a pop-up to any online player by their ID, or shares the table link (`/r/CODE`, with the native share sheet on phones). Opening a link shows whose table it is and how many seats are taken; a newcomer taps **Join as guest** and lands at the table with no sign-up. Invites are rate-limited, and players who are mid-game are told to join after it ends.
- Lobbies: Quick Play matchmaking, Play vs Bots (opens a lobby with three bots, start when you like), create public/private tables, browse open tables, join by 5-letter code or a pasted invite link, ready-up, host controls (rules, kick, add bots), seat colors, lobby/game chat.
- Miniatures: every player picks their miniature in the lobby before pressing Ready / Start, in every mode. Each miniature can be at a table only once: another player's pick is shown as taken, bots switch away from whatever a player picks, and newcomers whose usual miniature is taken get another one they own. Miniatures you don't own yet open in the shop. Your pick becomes your default.
- Friends: add by username or player ID (also straight from a lobby seat), online/lobby/in-game presence, invite friends to your table, join friends' tables. Report a player from the table lobby or the in-game player panel (the report keeps a snapshot of the table chat).
- Shop & Locker, 117 items in 8 categories: 30 miniatures (5 free starters, every model built in Blender), 17 dice skins, 12 board themes, 8 move trails, 6 win celebrations, 12 profile titles, 8 avatar frames and 24 emotes. Rarity tiers, daily featured deals, gem packs for real money (Stripe, or a test sandbox in dev). Gems are also earned from match placement and a daily reward.
- Profile (level/XP, stats, match history), all-time leaderboard.
- Procedural audio — every sound effect and the lo-fi music loop are synthesized with WebAudio (no audio files).

**Admin panel** (`/admin`, `client/src/admin`, API in `server/src/admin.ts`)
- **Dashboard**: players online, daily actives, sign-ups, games, revenue, gem economy, best sellers, newest players, recent payments. Charts switch to a table view.
- **Players**: search and filter (online, guests, paying, staff, banned, muted); edit username, email, role, XP and staff notes; set a password or create a reset link; grant or remove gems (logged in a gem ledger) and items; see payments, matches, chat and reports; ban (timed or permanent, optionally the IP too), mute, kick, sign out everywhere, delete. Create new accounts.
- **Shop items**: change prices inline, put items on sale or retire them, and create new skins with live previews: upload a `.glb` token model, design dice materials, board themes, trails, celebrations, titles and frames, or upload an emote image. Changes reach players' shops immediately.
- **Gem packs** and **Payments**: edit packs and prices; filter payments, refund, mark a pending payment as paid, export CSV.
- **Reports**, **Moderation** (bans, IP blocks, 30-day chat log search), **Live tables** (watch games, message, kick, close, broadcast to everyone), **Matches**.
- **Settings**: registration / guest play / chat switches, maintenance mode, a site-wide banner, economy (starting gems, daily reward, rewards per place, bot-game factor, featured discount) and hand-picked featured items. Also system health and the email outbox.
- Access: the panel opens with the access code (see [Admin panel](#admin-panel)) and changes are attributed to a "Panel owner" account that can't play or be edited. Every change, and every unlock attempt, is written to the **Audit log**.

---

## Brand

| | |
|---|---|
| Name | **Rollionaire** (rename in `shared/brand.ts`) |
| Tagline | Roll. Build. Rule the board. |
| Display font | Unbounded (variable) |
| UI font | Geist (variable) + Geist Mono |
| Core colors | Ink `#0B0A16`, Acid Lime `#C6FF3D`, Hot Pink `#FF4FB8`, Electric Violet `#8B5CFF`, Cyan `#3DE0FF`, Sun `#FFC531`, Coral `#FF5A5F` |
| Style | Dark glass UI with tactile, chunky buttons over a soft-clay 3D diorama |

District colors and names live in `shared/board.ts`; card texts in `shared/cards.ts`; the built-in shop catalog in `shared/cosmetics.ts` and its skin definitions (board themes, dice materials, trails, titles, frames) in `shared/skins.ts`. The built-ins are seeded into the database on start; after that, prices and new items are managed in the admin panel, and edits there are never overwritten by a restart.

---

## Project layout

```
shared/            rules, board, cards, cosmetics + skins, protocol and admin types (client + server)
  engine/          authoritative game engine + bot AI
server/src/        Express REST API, Socket.IO realtime, SQLite persistence, rooms & matches,
                   admin API, catalog, payments, moderation, mail
client/src/
  main.tsx         the game (boot.tsx); admin.html + admin/boot.tsx are the separate admin panel entry
  three/           Stage (renderer, camera rig, post FX), Board, Tokens, Dice, Environment, Fx
  lib/             api, socket, catalog, payments, director (plays server events as animations), audio synth
  store/           zustand stores (session, ui, room, game)
  ui/              screens (auth, home, lobbies, room, shop/locker, profile, leaderboard),
                   in-game HUD, modals
  admin/           admin panel: shell, pages, charts
client/public/assets/models/   GLB assets built in Blender
tools/blender/     Blender Python pipeline that builds the GLBs (miniatures in rl_tokens*.py, one file per
                   stage; later stages are appended so earlier models stay byte-identical)
scripts/           simulate.ts (rules soak test), smoke.ts (socket test), api-smoke.ts (accounts,
                   shop, payments, moderation, admin API), invite-smoke.ts (player IDs & invites),
                   admin.ts (access code & account CLI), build-server
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Server (tsx watch) + Vite client with hot reload |
| `npm run build` / `npm start` | Production build / run |
| `npm run typecheck` | TypeScript check of client, server and shared code |
| `npm run sim -- 300` | Plays 300 headless bot games and checks rule invariants |
| `npx tsx scripts/smoke.ts http://localhost:3000` | Guest login → solo game over websockets against a running server |
| `npx tsx scripts/rules-test.ts` | Rent (houses, hotels, full districts, transit, utilities, mortgaged), debts, raising cash, bankruptcy and debt timeouts, checked against the engine with fixed dice. No server needed |
| `npx tsx scripts/invite-smoke.ts` | Player IDs, invites by ID (and their error cases), invite-link previews and adding friends by ID, against `npm run dev` |
| `ADMIN_CODE=… npx tsx scripts/api-smoke.ts` | End-to-end API test against `npm run dev`: panel access (wrong code, cookie flags, CSRF guard, game logins locked out), sandbox payments, reports, bans, catalog edits, settings, password reset. The access code comes only from the `ADMIN_CODE` environment variable |
| `npm run admin -- …` | Admin panel access code and account CLI (see [Admin panel](#admin-panel)) |
| `npm run assets` | Rebuilds the GLB models with Blender 5.2 (path set in `package.json`) |

## Not included yet (good next steps)

- OAuth sign-in (Google/Discord); a second factor (TOTP) for the admin panel.
- Spectator mode, ranked matchmaking / ELO, seasons and battle pass.
- Mobile-first HUD layout (the game runs on mobile browsers, but the HUD is tuned for desktop).
- Horizontal scaling: rooms live in one Node process; for multiple instances add sticky sessions or a shared room store.
