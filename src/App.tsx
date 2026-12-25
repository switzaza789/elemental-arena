import { useState } from 'react';
import { BattleScreen, type PvpMatchSession } from './components/screens/BattleScreen';
import { HeroSelectScreen } from './components/screens/HeroSelectScreen';
import type { HeroEquipmentSelection } from './data/equipment';
import type { HeroId } from './types/game';

interface MatchConfig {
  playerHeroId: HeroId;
  aiHeroId: HeroId;
  playerEquipment: HeroEquipmentSelection;
  pvpSession?: PvpMatchSession;
}

export default function App() {
  const [match, setMatch] = useState<MatchConfig | null>(null);

  if (!match) {
    return (
      <HeroSelectScreen
        onStartGame={(playerHeroId, aiHeroId, playerEquipment) =>
          setMatch({ playerHeroId, aiHeroId, playerEquipment })
        }
        onStartPvp={(pvpSession, playerEquipment) =>
          setMatch({
            playerHeroId: pvpSession.initialState.players.player.hero.id,
            aiHeroId: pvpSession.initialState.players.ai.hero.id,
            playerEquipment,
            pvpSession,
          })
        }
      />
    );
  }

  return (
    <BattleScreen
      playerHeroId={match.playerHeroId}
      aiHeroId={match.aiHeroId}
      playerEquipment={match.playerEquipment}
      pvpSession={match.pvpSession}
      onExitToHeroSelect={() => {
        match.pvpSession?.client.close();
        setMatch(null);
      }}
    />
  );
}
