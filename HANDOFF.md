# Elemental Arena — Project Handoff (`HANDOFF.md`)

Last updated: 2026-12-29  
Status: **v1.0 live in Production + post-playtest UX & code-splitting complete**

## 1. Live Production URLs

- **Frontend (Vercel):** `https://elemental-arena-psi.vercel.app`
- **Backend Worker (Cloudflare Workers + Durable Objects Free Tier):** `https://elemental-arena-pvp.switzaza789.workers.dev`
- **Health Check:** `https://elemental-arena-pvp.switzaza789.workers.dev/health` (`HTTP 200`, `CORS: *`, JSON `{"ok":true,"rooms":...}`)
- **WebSocket Endpoint (`VITE_PVP_WS_URL`):** `wss://elemental-arena-pvp.switzaza789.workers.dev`
- **Local Dev Server:** `npm run server:dev` (`server/index.ts` preserved intact)

## 2. Completed Work & Commit Log (`main` -> `origin/main`)

| Commit | Summary | Status |
| --- | --- | --- |
| `734cb27` | `chore: move tsx to dependencies for Koyeb deploy` | Pushed |
| `7b3d86c` | `feat: add Cloudflare Workers Durable Object PvP server` (`server/cfWorker.ts`, `wrangler.toml` with `new_sqlite_classes`, `PvpSocket` in `server/roomManager.ts`) | Deployed & Pushed |
| `222add9` | `fix: replace remaining AI labels in PvP and remove Render cold-start copy` | Pushed |
| `8f65f8d` | `feat: add 6 CC0 SFX mp3 assets and mobile audio polish` (Kenney.nl CC0 `.mp3`, iOS Safari WebAudio unlock) | Pushed |
| `99b2031` | `feat: assemble CC0 3D arena diorama glb` (11 Quaternius CC0 `.glb` props via Blender 5.1 Cycles CPU) | Pushed |
| `dac209f` | `feat: add PvP invite links, mobile ergonomics, and OG metadata` (`?room=XXXX`, `overscroll-behavior`, `og-cover.jpg`, `favicon.svg`) | Pushed |
| `0762236` | `fix: prevent HandDock overflow on landscape mobile viewports` | Pushed |
| `997b614` | `docs: record Three.js r187 reference rule in AGENTS.md` | Pushed |
| `cb3869f` | `fix: polish HandDock clearance, remove diorama HEAD probe, add lobby mute` (`HandDock.tsx`, `ArenaDiorama.tsx`, `SanctuaryHeroScene.tsx`, `HeroSelectScreen.tsx`, `BattleOverlays.tsx`) | Pushed |
| `8b6f54f` | `perf: lazy-load BattleScreen and split Three.js vendor chunks` (`src/App.tsx`, `vite.config.ts`) | Pushed |

### What Was Verified Earlier vs Pending Smoke Check
- **Verified on Production (up to `0762236` / `997b614`):**
  - Desktop 2-tab PvP via `?room=XXXX` invite link, full combat sync, Fog of War `leaked = 0`, PvP `คู่ต่อสู้` labels (`0 AI` leak).
  - vs-AI 5-turn playtest (Ignis vs Aero AI), Hero Active Skill, Combat Log, reconnect toast on disconnect.
  - All 6 `/sfx/*.mp3` and `/models/arena_diorama.glb` returned `GET 200 OK`.
  - Mobile `390x844` (portrait) and `844x390` (landscape) had zero overlap/occlusion after `0762236`.
  - `0` Console / CORS / WebSocket / WebGL errors.
- **Pending live browser smoke check:** Commits `cb3869f` and `8b6f54f` passed local `lint`, `typecheck`, `test`, and `build` and were pushed to `origin/main` (Vercel auto-deploys). Run a quick live smoke check on `https://elemental-arena-psi.vercel.app` to confirm Lobby <-> Battle transition, 6–7 card `HandDock` clearance, Lobby mute button, and 0 aborted `HEAD /models/arena_diorama.glb` requests.

## 3. Current Asset & Bundle Metrics

### Vite Production Build (`8b6f54f`, zero circular chunk warnings)
- `dist/index.html` — `2.69 kB` (`0.99 kB` gzip)
- `dist/assets/index-DfBDEKWb.css` — `70.31 kB` (`12.58 kB` gzip)
- `dist/assets/index-D5Zcso5s.js` — `112.44 kB` (`35.01 kB` gzip) *(down from `1,859.96 kB` / `541.53 kB` gzip single bundle)*
- `dist/assets/BattleScreen-XRKF31Nz.js` — `149.05 kB` (`42.37 kB` gzip) *(lazy-loaded)*
- `dist/assets/vendor-motion-CU-JQMH1.js` — `159.91 kB` (`56.38 kB` gzip)
- `dist/assets/vendor-r3f-HvC1NPC0.js` — `577.28 kB` (`184.32 kB` gzip)
- `dist/assets/vendor-three-M6VanOfV.js` — `858.73 kB` (`225.93 kB` gzip)

### Static Media Assets
- **`public/sfx/*.mp3` (6 files, total `42,510 bytes` / `41.5 KiB`):**
  - `card_play.mp3` (`5,421 B`), `cast_whoosh.mp3` (`10,413 B`), `combo_trigger.mp3` (`10,029 B`), `hit_heavy.mp3` (`8,877 B`), `shield_block.mp3` (`6,573 B`), `ui_click.mp3` (`1,197 B`)
- **`public/models/arena_diorama.glb`:** `240,272 bytes` (`0.23 MB`, Draco-compressed, `20,906 tris`, `0` safe-zone violations)
- **`public/og-cover.jpg`:** `158,863 bytes` (`155.1 KiB`, `1200x630`)
- **`public/favicon.svg`:** `776 bytes`

### Automated Tests
- `vitest run`: `3` test files, `15/15` tests passed (`shared/engine/__tests__/protocol-and-fog.test.ts`, `shared/engine/__tests__/engine.test.ts`, `server/__tests__/roomManager.test.ts`).

## 4. Strict Rules to Preserve (`AGENTS.md`)

- **Do not edit `shared/engine/`** during visual, UI, audio, or 3D scene tasks unless explicitly requested.
- Keep all gameplay mutations through `dispatchAction()` / `validateAction()` and PvP broadcasts through `sanitizeStateForPlayer()`.
- Keep real-time lights to **<= 3 per scene** (`ArenaEnvironment.tsx`, `SanctuaryHeroScene.tsx`).
- Keep `<ContactShadows frames={1} />`, `<Canvas dpr={[1, 1.5]} gl={{ powerPreference: 'high-performance', antialias: false }}>`, and `<EffectComposer multisampling={0}>`.
- Never replace missing `.glb` props with primitive geometry; headless Blender 5.1 previews must use `CYCLES` CPU (never EEVEE).
- Before every commit, run: `npm run lint && npm run typecheck && npm run test && npm run build`.
- Follow **1 task = 1 commit** on `main`.
- Reference Three.js r187 examples/addons via the installed `three` package (`three/examples/jsm/...`) without cloning the repo.

## 5. Next Optional Tasks (for Handoff)

1. **Live Smoke Check on Latest Vercel Deploy (`cb3869f` + `8b6f54f`):**
   - Open `https://elemental-arena-psi.vercel.app` (wait for Vercel `Ready` if still building).
   - Confirm: Lobby Mute button works, zero white flash entering/leaving Battle, 6–7 cards in hand clear `จบเทิร์น` at `1280x720`, zero aborted `HEAD /models/arena_diorama.glb`, lazy chunk `BattleScreen-*.js` loads cleanly.
2. **CC0 BGM Loop + Volume/Toggle (Optional):**
   - Place a lightweight CC0 dark-fantasy loop `.mp3` under `public/sfx/` (or `public/audio/`), wire via `src/utils/soundManager.ts` (respecting `ea_muted` in `localStorage` and first-gesture iOS unlock), and connect to the Lobby + Battle mute controls (`HeroSelectScreen.tsx`, `BattleScreen.tsx`).
3. **PvP In-Room Rematch (Optional):**
   - Add `REMATCH_REQUEST` / `REMATCH_START` handling in `shared/protocol/pvp.ts`, `server/roomManager.ts`, `src/net/pvpClient.ts`, and `src/components/screens/BattleScreen.tsx` / `src/components/battle/BattleOverlays.tsx` so two players can rematch without creating a new 4-digit room code.
   - After editing `server/`, redeploy Cloudflare Worker via `npx wrangler deploy` and verify `https://elemental-arena-pvp.switzaza789.workers.dev/health`.
