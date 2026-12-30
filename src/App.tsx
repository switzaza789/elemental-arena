import { lazy, Suspense, useEffect, useState } from 'react';
import { bgm } from './audio/bgmEngine';
import type { PvpMatchSession } from './components/screens/BattleScreen';
import { HeroSelectScreen } from './components/screens/HeroSelectScreen';
import { DEFAULT_HERO_EQUIPMENT, type HeroEquipmentSelection } from './data/equipment';
import { clearSavedPvpSession, getSavedPvpSession, PvpClient } from './net/pvpClient';
import type { HeroId } from './types/game';

const BattleScreen = lazy(() =>
  import('./components/screens/BattleScreen').then((m) => ({ default: m.BattleScreen }))
);

interface MatchConfig {
  playerHeroId: HeroId;
  aiHeroId: HeroId;
  playerEquipment: HeroEquipmentSelection;
  playerDeckCardIds?: string[];
  pvpSession?: PvpMatchSession;
}

export default function App() {
  const [match, setMatch] = useState<MatchConfig | null>(null);

  // Smooth 0.8s BGM crossfade between Lobby and Battle scenes
  useEffect(() => {
    bgm.playTrack(match ? 'battle' : 'lobby');
  }, [match]);

  // Auto-reconnect into an active PvP match if the player refreshed the browser tab within 30s
  useEffect(() => {
    const saved = getSavedPvpSession();
    if (!saved) return;

    let cancelled = false;
    const client = new PvpClient();
    const unsub = client.subscribe((msg) => {
      if (cancelled) return;
      if (msg.type === 'STATE_SYNC') {
        unsub();
        const myHeroId = msg.state.players.player.hero.id;
        setMatch({
          playerHeroId: myHeroId,
          aiHeroId: msg.state.players.ai.hero.id,
          playerEquipment: { ...DEFAULT_HERO_EQUIPMENT[myHeroId] },
          pvpSession: {
            roomCode: msg.roomCode,
            seat: msg.seat,
            initialState: msg.state,
            turnDeadlineMs: msg.turnDeadlineMs,
            opponentHandCount: msg.opponentHandCount,
            client,
          },
        });
      } else if (msg.type === 'ERROR') {
        unsub();
        clearSavedPvpSession();
        client.close();
      }
    });

    client.reconnect(saved.roomCode, saved.sessionToken).catch(() => {
      if (!cancelled) {
        unsub();
        clearSavedPvpSession();
        client.close();
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  if (!match) {
    return (
      <HeroSelectScreen
        onStartGame={(playerHeroId, aiHeroId, playerEquipment, playerDeckCardIds) =>
          setMatch({ playerHeroId, aiHeroId, playerEquipment, playerDeckCardIds })
        }
        onStartPvp={(pvpSession, playerEquipment, playerDeckCardIds) =>
          setMatch({
            playerHeroId: pvpSession.initialState.players.player.hero.id,
            aiHeroId: pvpSession.initialState.players.ai.hero.id,
            playerEquipment,
            playerDeckCardIds,
            pvpSession,
          })
        }
      />
    );
  }

  return (
    <Suspense fallback={<div className="fixed inset-0 bg-[#090807]" />}>
      <BattleScreen
        playerHeroId={match.playerHeroId}
        aiHeroId={match.aiHeroId}
        playerEquipment={match.playerEquipment}
        playerDeckCardIds={match.playerDeckCardIds}
        pvpSession={match.pvpSession}
        onExitToHeroSelect={() => {
          match.pvpSession?.client.close();
          clearSavedPvpSession();
          setMatch(null);
        }}
      />
    </Suspense>
  );
}
