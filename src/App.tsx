import { useState } from 'react';
import { BattleScreen } from './components/screens/BattleScreen';
import { HeroSelectScreen } from './components/screens/HeroSelectScreen';
import type { HeroEquipmentSelection } from './data/equipment';
import type { HeroId } from './types/game';

interface MatchConfig {
  playerHeroId: HeroId;
  aiHeroId: HeroId;
  playerEquipment: HeroEquipmentSelection;
}

export default function App() {
  const [match, setMatch] = useState<MatchConfig | null>(null);

  if (!match) {
    return (
      <HeroSelectScreen
        onStartGame={(playerHeroId, aiHeroId, playerEquipment) =>
          setMatch({ playerHeroId, aiHeroId, playerEquipment })
        }
      />
    );
  }

  return (
    <BattleScreen
      playerHeroId={match.playerHeroId}
      aiHeroId={match.aiHeroId}
      playerEquipment={match.playerEquipment}
      onExitToHeroSelect={() => setMatch(null)}
    />
  );
}
