/**
 * 1,000-Match Deterministic AI-vs-AI Balance Simulator for Elemental Arena.
 * Runs all 20 ordered non-mirror hero matchups x 50 games = 1,000 matches
 * (alternating first player with second-player +1 opening draw).
 */
import { HEROES } from '../src/data/heroes';
import { createInitialGameState, runAiFullTurn } from '../src/engine';
import type { HeroId, PlayerId } from '../src/types/game';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface HeroStats {
  wins: number;
  losses: number;
  draws: number;
}

const heroIds: HeroId[] = HEROES.map((h) => h.id);
const stats: Record<HeroId, HeroStats> = {
  ignis: { wins: 0, losses: 0, draws: 0 },
  marina: { wins: 0, losses: 0, draws: 0 },
  terra: { wins: 0, losses: 0, draws: 0 },
  aero: { wins: 0, losses: 0, draws: 0 },
  umbra: { wins: 0, losses: 0, draws: 0 },
};

const GAMES_PER_ORDERED_PAIR = 50; // 20 ordered pairs * 50 = 1,000 matches
let totalMatches = 0;
let totalTurns = 0;
let firstPlayerWins = 0;
let decisiveMatches = 0;
let seedCounter = 20261226;

for (const h1 of heroIds) {
  for (const h2 of heroIds) {
    if (h1 === h2) continue;
    for (let g = 0; g < GAMES_PER_ORDERED_PAIR; g += 1) {
      seedCounter += 1;
      const rng = mulberry32(seedCounter);
      const starter: PlayerId = g % 2 === 0 ? 'player' : 'ai';
      let state = createInitialGameState(h1, h2, rng, starter, true);

      let safetyTurns = 0;
      while (state.phase === 'playing' && safetyTurns < 60) {
        safetyTurns += 1;
        const turnRes = runAiFullTurn(state, state.activePlayer);
        state = turnRes.state;
      }

      totalMatches += 1;
      totalTurns += state.turnNumber;

      if (state.winner === 'player') {
        stats[h1].wins += 1;
        stats[h2].losses += 1;
        decisiveMatches += 1;
        if (starter === 'player') firstPlayerWins += 1;
      } else if (state.winner === 'ai') {
        stats[h2].wins += 1;
        stats[h1].losses += 1;
        decisiveMatches += 1;
        if (starter === 'ai') firstPlayerWins += 1;
      } else {
        stats[h1].draws += 1;
        stats[h2].draws += 1;
      }
    }
  }
}

console.log(`=== ELEMENTAL ARENA BALANCE SIM (${totalMatches} MATCHES) ===`);
console.log(`Avg turns/match: ${(totalTurns / totalMatches).toFixed(2)}`);
console.log(
  `First-player WR: ${((firstPlayerWins / Math.max(1, decisiveMatches)) * 100).toFixed(2)}%`
);
console.log('');
console.log('Hero     | Wins | Losses | Draws | WinRate | Status');
console.log('---------|------|--------|-------|---------|--------');

let allBalanced = true;
for (const id of heroIds) {
  const s = stats[id];
  const games = s.wins + s.losses + s.draws;
  const wr = (s.wins / Math.max(1, games)) * 100;
  const ok = wr >= 45 && wr <= 55;
  if (!ok) allBalanced = false;
  console.log(
    `${id.padEnd(8)} | ${String(s.wins).padStart(4)} | ${String(s.losses).padStart(6)} | ${String(s.draws).padStart(5)} | ${wr.toFixed(2).padStart(6)}% | ${ok ? 'OK (45-55%)' : 'OUT OF BAND'}`
  );
}

if (!allBalanced) {
  process.exitCode = 2;
}
