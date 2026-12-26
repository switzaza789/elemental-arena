# Elemental Arena — Project Rules (`AGENTS.md`)

## 1. Engine & Multiplayer Authority
- **Never edit `shared/engine/`** during visual, UI, audio, or 3D scene tasks unless explicitly requested.
- All gameplay mutations must pass through `dispatchAction()` / `validateAction()` (`shared/engine/actionProtocol.ts`).
- All PvP state broadcasts must pass through `sanitizeStateForPlayer()` (`shared/engine/fogOfWar.ts`) so opponent hand, deck order, and face-down traps never leak.
- After any balance change in `shared/data/`, run `npx tsx scripts/sim-balance.ts` (1,000 matches) and keep all 5 heroes within 45%–55% win rate.

## 2. 3D Rendering & Performance Budget (Three.js r187 / R3F)
- Keep real-time lights to **at most 3 per scene**; use emissive materials instead of per-prop `PointLight`s.
- Always bake `<ContactShadows frames={1} />` and keep `<Canvas dpr={[1, 1.5]} gl={{ powerPreference: 'high-performance', antialias: false }}>` + `<EffectComposer multisampling={0}>`.
- Never call React `setState` inside `useFrame`; drive camera shake, hit flashes, and projectiles via refs (`ArenaImpulseBus`).
- Cache procedural/loaded textures globally and dispose temporary geometries/materials on unmount.
- Reference official Three.js r187 examples and addons (`three/examples/jsm/...`, `https://github.com/mrdoob/three.js`) for shaders, VFX, instancing, and loaders — import directly from the installed `three` package without cloning the repo.

## 3. 3D Assets & Blender 5.1 Pipeline
- **Never replace missing `.glb` props or PBR textures with primitive geometry or brick CanvasTextures.** If required files in `assets/props/` or `public/` are missing, stop and report exact paths.
- Headless Blender 5.1 on Windows must render previews with `CYCLES` CPU (never EEVEE).
- Hero `.glb` models must stay within `15,000–20,000 tris`, Draco-compressed, preserving the 15-bone `HeroRig`, `socket_weapon_r`/`socket_weapon_l`, and all 6 NLA clips (`Idle`, `Showcase`, `CastSkill`, `Hit`, `Victory`, `Defeat`).
- Diorama exports (`public/models/arena_diorama.glb`) must obey `scripts/blender/arena_layout_spec.json` (`noSpawnSafeZone`, <= 35k tris, <= 5 MB).

## 4. Verification & Git Discipline
- Before every commit, run: `npm run lint && npm run typecheck && npm run test && npm run build`.
- Follow **1 task = 1 commit** on `main`; never bundle unrelated phases into a single commit.
