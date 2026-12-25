import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Circle,
  Dices,
  Flame,
  HelpCircle,
  Pin,
  RotateCcw,
  ScrollText,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { HeroEquipmentSelection } from '../../data/equipment';
import { sfx } from '../../audio/sfxEngine';
import { soundManager } from '../../utils/soundManager';
import {
  canPlayCard,
  chooseNextAiAction,
  createInitialGameState,
  endTurn,
  executeAiAction,
  getCardDisplayedHp,
  getCardEffectiveManaCost,
  getEffectiveAttack,
  getEffectiveDefense,
  getValidAttackTargets,
  hasDefenseGuard,
  playCard,
  resolveAttack,
  resolveHeroActiveSkill,
  sacrificeBoardCard,
  type CombatTarget,
  type ElementalVfxKind,
  type EngineActionResult,
  type EngineEvent,
} from '../../engine';
import {
  BattleArena3D,
  getHeroWorldPosition,
  getSlotWorldPosition,
  type ActiveLunge3D,
  type SlotFloatingText,
} from '../../scene/BattleArena3D';
import {
  ELEMENT_VFX_COLOR,
  type ArenaImpulseBus,
  type ArenaVfxItem,
} from '../../scene/ArenaVfx3D';
import type { DiceRollState } from '../../scene/DiceRoll3D';
import type {
  BoardCard,
  Card,
  CombatLogEntry,
  EventBanner,
  GameState,
  HeroId,
  PlayerId,
  SlotIndex,
} from '../../types/game';
import type { FloatingNumberItem } from '../board/FloatingNumbersOverlay';
import { HeroMedallionHUD } from '../board/HeroMedallionHUD';
import { BattleCard } from '../cards/BattleCard';
import { CardInspectModal } from '../cards/CardInspectModal';
import { DeckTrackerModal } from '../ui/DeckTrackerModal';
import { GuideCodexModal } from '../ui/GuideCodexModal';
import { HoloCard } from '../ui/HoloCard';
import {
  evaluateHandCardCombo,
  getSynergyPartners,
} from '../../utils/comboAssistant';

interface BattleScreenProps {
  playerHeroId: HeroId;
  aiHeroId: HeroId;
  playerEquipment?: HeroEquipmentSelection;
  onExitToHeroSelect: () => void;
}

interface InspectState {
  card: Card;
  boardCard?: BoardCard;
  effectiveAtk?: number;
  effectiveDef?: number;
  displayedHp?: number;
}

interface BoardCardPreviewInfo {
  owner: PlayerId;
  slotIndex: SlotIndex;
  boardCard: BoardCard;
  effectiveAtk: number;
  effectiveDef: number;
  displayedHp: number;
}

const LOG_CATEGORY_BADGE: Record<CombatLogEntry['category'], { label: string; cls: string }> = {
  system: { label: 'ระบบ', cls: 'bg-[#262127] text-[#cfc2a8]' },
  play: { label: 'ลงการ์ด', cls: 'bg-[#0e2d40] text-[#7dd3fc]' },
  combat: { label: 'ปะทะ', cls: 'bg-[#3d1416] text-[#fda4af]' },
  combo: { label: 'คอมโบ', cls: 'bg-[#3c2b0e] text-[#f4d27d]' },
  trap: { label: 'กับดัก', cls: 'bg-[#2f1645] text-[#d8b4fe]' },
  skill: { label: 'สกิล', cls: 'bg-[#0f3624] text-[#6ee7b7]' },
  sacrifice: { label: 'ปลดช่อง', cls: 'bg-[#3d210f] text-[#fdba74]' },
};

const VFX_COLORS: Record<ElementalVfxKind, { color: string; durationMs: number }> = {
  fire_meteor: { color: '#ff6a22', durationMs: 920 },
  frost_prison: { color: '#38bdf8', durationMs: 1100 },
  water_heal: { color: '#34d399', durationMs: 1050 },
  earth_dome: { color: '#f5c451', durationMs: 1650 },
  wind_cyclone: { color: '#34d399', durationMs: 1100 },
  shadow_wave: { color: '#a855f7', durationMs: 950 },
  shadow_chains: { color: '#c084fc', durationMs: 900 },
  armor_burst_beam: { color: '#fbbf24', durationMs: 1050 },
  blood_ritual: { color: '#dc2626', durationMs: 850 },
  trap_burst: { color: '#c084fc', durationMs: 800 },
};

let uiSeq = 1;

export const BattleScreen: React.FC<BattleScreenProps> = ({
  playerHeroId,
  aiHeroId,
  playerEquipment,
  onExitToHeroSelect,
}) => {
  const prefersReducedMotion = useReducedMotion();

  // Responsive mobile viewport tracking
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Pre-match 3D Dice Roll state (determines who starts Turn 1; 2nd player gets +1 opening card!)
  const [diceState, setDiceState] = useState<DiceRollState | null>({
    phase: 'ready',
    playerRoll: 1,
    aiRoll: 1,
    rollSeed: 0,
    winner: null,
  });

  const [gameState, setGameState] = useState<GameState>(() =>
    createInitialGameState(playerHeroId, aiHeroId, Math.random, 'player', false)
  );
  const [selectedHandId, setSelectedHandId] = useState<string | null>(null);
  const [hoveredHandId, setHoveredHandId] = useState<string | null>(null);
  const [selectedAttackerSlot, setSelectedAttackerSlot] = useState<SlotIndex | null>(null);
  const [skillTargeting, setSkillTargeting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [inspectState, setInspectState] = useState<InspectState | null>(null);
  const [hoveredBoardInfo, setHoveredBoardInfo] = useState<BoardCardPreviewInfo | null>(null);
  const [pinnedBoardInfo, setPinnedBoardInfo] = useState<BoardCardPreviewInfo | null>(null);
  const [mobileBoardCardInfo, setMobileBoardCardInfo] = useState<BoardCardPreviewInfo | null>(null);
  const [showLogDrawer, setShowLogDrawer] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showDeckTracker, setShowDeckTracker] = useState(false);
  const [turn1ChecklistDismissed, setTurn1ChecklistDismissed] = useState(false);
  const [turn1PlayedCard, setTurn1PlayedCard] = useState(false);
  const [turn1Attacked, setTurn1Attacked] = useState(false);
  const [turn1Ended, setTurn1Ended] = useState(false);
  const [isMuted, setIsMuted] = useState<boolean>(() => sfx.isMuted());

  // 3D & Juice states
  const [heroFloats, setHeroFloats] = useState<Record<PlayerId, FloatingNumberItem[]>>({
    player: [],
    ai: [],
  });
  const [slotFloats, setSlotFloats] = useState<Record<string, SlotFloatingText[]>>({});
  const [activeLunge, setActiveLunge] = useState<ActiveLunge3D | null>(null);
  const [castingHero, setCastingHero] = useState<PlayerId | null>(null);
  const [vfxItems, setVfxItems] = useState<ArenaVfxItem[]>([]);
  const [pendingImpact, setPendingImpact] = useState(false);
  const [activeBanner, setActiveBanner] = useState<EventBanner | null>(null);

  // Zero-setState animation bus mutated inside useFrame (camera shake, hero flinch, card flash)
  const impulseBusRef = useRef<ArenaImpulseBus>({
    shakeEnergy: 0,
    heroHitElapsed: { player: -1, ai: -1 },
    cardHitElapsed: {},
  });

  const bannerTimerRef = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const diceTimerRef = useRef<number | null>(null);
  const castTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const pointerInsideInspectRef = useRef(false);
  const prevPhaseRef = useRef(gameState.phase);

  const isDiceActive = diceState !== null;

  const flashError = useCallback((message: string) => {
    setStatusError(message);
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => setStatusError(null), 2600);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedHandId(null);
    setSelectedAttackerSlot(null);
    setSkillTargeting(false);
    setMobileBoardCardInfo(null);
  }, []);

  const triggerHeroCastShowcase = useCallback((owner: PlayerId) => {
    setCastingHero(owner);
    if (castTimerRef.current) window.clearTimeout(castTimerRef.current);
    castTimerRef.current = window.setTimeout(() => setCastingHero(null), 950);
  }, []);

  // Warm optional /sfx/*.mp3 files on mount / first interaction (silent fallback if missing)
  useEffect(() => {
    const warm = () => soundManager.preloadAll();
    window.addEventListener('pointerdown', warm, { once: true });
    return () => window.removeEventListener('pointerdown', warm);
  }, []);

  // Hover Inspect Panel with 300ms Grace Delay (never closes while moving cursor onto Inspect/Sacrifice panel!)
  const handleHoverBoardCard = useCallback((info: BoardCardPreviewInfo | null) => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    if (info) {
      setHoveredBoardInfo(info);
    } else {
      hoverCloseTimerRef.current = window.setTimeout(() => {
        if (!pointerInsideInspectRef.current) {
          setHoveredBoardInfo(null);
        }
      }, 300);
    }
  }, []);

  const spawnVfx = useCallback((item: Omit<ArenaVfxItem, 'id' | 'createdAt'>) => {
    uiSeq += 1;
    const id = `vfx_${uiSeq}`;
    const fullItem: ArenaVfxItem = { ...item, id, createdAt: performance.now() };
    setVfxItems((prev) => [...prev, fullItem]);
    window.setTimeout(() => {
      setVfxItems((prev) => prev.filter((x) => x.id !== id));
    }, item.durationMs + 80);
  }, []);

  // 3D Dice Roll orchestration (auto-rerolls ties!)
  const runDiceRoll = useCallback(() => {
    sfx.playDiceRoll();
    const pRoll = Math.floor(Math.random() * 6) + 1;
    const aRoll = Math.floor(Math.random() * 6) + 1;
    const nextSeed = Date.now() + Math.random();

    setDiceState({
      phase: 'rolling',
      playerRoll: pRoll,
      aiRoll: aRoll,
      rollSeed: nextSeed,
      winner: null,
    });

    if (diceTimerRef.current) window.clearTimeout(diceTimerRef.current);
    diceTimerRef.current = window.setTimeout(() => {
      if (pRoll === aRoll) {
        setDiceState({
          phase: 'tie',
          playerRoll: pRoll,
          aiRoll: aRoll,
          rollSeed: nextSeed,
          winner: null,
        });
        diceTimerRef.current = window.setTimeout(() => {
          runDiceRoll();
        }, 1250);
      } else {
        const winner: PlayerId = pRoll > aRoll ? 'player' : 'ai';
        sfx.playEndTurn();
        setDiceState({
          phase: 'resolved',
          playerRoll: pRoll,
          aiRoll: aRoll,
          rollSeed: nextSeed,
          winner,
        });
        // Initialize true match state with dice winner starting Turn 1 + 2nd-player +1 bonus card!
        setGameState(
          createInitialGameState(playerHeroId, aiHeroId, Math.random, winner, true)
        );
        diceTimerRef.current = window.setTimeout(() => {
          setDiceState(null);
        }, 1750);
      }
    }, 1320);
  }, [playerHeroId, aiHeroId]);

  // Dispatches UI floating numbers, banners, and non-combat elemental VFX immediately
  const dispatchOutcomeOverlays = useCallback(
    (events: EngineEvent[], skipVfxKinds = false) => {
      for (const ev of events) {
        if (ev.kind === 'floating_number') {
          uiSeq += 1;
          const item: FloatingNumberItem = {
            id: `flt_${uiSeq}`,
            label: ev.label ?? `${ev.value}`,
            tone: ev.tone,
          };

          if (ev.tone === 'heal') sfx.playHeal();
          else if (ev.tone === 'shield') sfx.playShieldGain();

          if (ev.target.kind === 'hero') {
            const owner = ev.target.owner;
            setHeroFloats((prev) => ({ ...prev, [owner]: [...prev[owner], item] }));
            window.setTimeout(() => {
              setHeroFloats((prev) => ({
                ...prev,
                [owner]: prev[owner].filter((f) => f.id !== item.id),
              }));
            }, 1080);
          } else {
            const key = `${ev.target.owner}_${ev.target.slotIndex}`;
            setSlotFloats((prev) => ({ ...prev, [key]: [...(prev[key] ?? []), item] }));
            window.setTimeout(() => {
              setSlotFloats((prev) => ({
                ...prev,
                [key]: (prev[key] ?? []).filter((f) => f.id !== item.id),
              }));
            }, 1080);
          }
        } else if (ev.kind === 'elemental_vfx' && !skipVfxKinds) {
          const cfg = VFX_COLORS[ev.vfx];
          const isPortraitNow =
            typeof window !== 'undefined' &&
            window.innerWidth / Math.max(1, window.innerHeight) < 0.92;
          const fromPos = getHeroWorldPosition(ev.caster, isPortraitNow);
          const toPos =
            ev.target?.kind === 'slot'
              ? getSlotWorldPosition(ev.target.owner, ev.target.slotIndex)
              : ev.target?.kind === 'hero'
                ? getHeroWorldPosition(ev.target.owner, isPortraitNow)
                : ([0, 0.2, 0] as [number, number, number]);

          triggerHeroCastShowcase(ev.caster);
          spawnVfx({
            kind: ev.vfx,
            from: fromPos,
            to: toPos,
            color: cfg.color,
            element: gameState.players[ev.caster].hero.element,
            durationMs: cfg.durationMs,
          });
        } else if (ev.kind === 'screen_shake' && !prefersReducedMotion) {
          impulseBusRef.current.shakeEnergy = Math.max(
            impulseBusRef.current.shakeEnergy,
            ev.intensity === 'heavy' ? 1.05 : 0.65
          );
        } else if (ev.kind === 'banner') {
          setActiveBanner(ev.banner);
          if (ev.banner.type === 'combo') {
            soundManager.play('combo_trigger', 0.85);
          } else if (ev.banner.type === 'trap') {
            sfx.playTrapTrigger();
            spawnVfx({
              kind: 'trap_burst',
              from: [0, 0.2, 0],
              to: [0, 0.2, 0],
              color: '#c084fc',
              durationMs: 780,
            });
          } else if (ev.banner.type === 'skill') {
            sfx.playHeroSkill();
          }

          if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
          bannerTimerRef.current = window.setTimeout(() => {
            setActiveBanner((cur) => (cur?.id === ev.banner.id ? null : cur));
          }, 2200);
        }
      }
    },
    [gameState.players, prefersReducedMotion, spawnVfx, triggerHeroCastShowcase]
  );

  // Exact 2-Beat Combat Orchestrator:
  //   Beat 1 (Launch): play cast_whoosh + fire 3D Energy Spear / Melee Lunge immediately
  //   Beat 2 (progress >= 1.0 in useFrame): hit_heavy/shield_block + shake + flash + HP drop + floating numbers
  const commitWithTwoBeatSync = useCallback(
    (preState: GameState, nextState: GameState, events: EngineEvent[]) => {
      const lungeEv = events.find(
        (e): e is Extract<EngineEvent, { kind: 'attack_lunge' }> => e.kind === 'attack_lunge'
      );
      const spearEv = events.find(
        (e): e is Extract<EngineEvent, { kind: 'elemental_vfx' }> =>
          e.kind === 'elemental_vfx' &&
          (e.vfx === 'fire_meteor' || e.vfx === 'armor_burst_beam' || e.vfx === 'shadow_chains')
      );

      if (!lungeEv && !spearEv) {
        setGameState(nextState);
        dispatchOutcomeOverlays(events);
        return;
      }

      const isPortraitNow =
        typeof window !== 'undefined' &&
        window.innerWidth / Math.max(1, window.innerHeight) < 0.92;

      let committed = false;
      const commitImpact = () => {
        if (committed) return;
        committed = true;
        setPendingImpact(false);
        setGameState(nextState);
        dispatchOutcomeOverlays(events, Boolean(spearEv));
      };

      setPendingImpact(true);
      // Beat 1: Immediate cast_whoosh
      soundManager.play('cast_whoosh', 0.9);

      if (lungeEv) {
        const fromPos = getSlotWorldPosition(lungeEv.attackerOwner, lungeEv.attackerSlot);
        const toPos =
          lungeEv.target.kind === 'hero'
            ? getHeroWorldPosition(lungeEv.target.owner, isPortraitNow)
            : getSlotWorldPosition(lungeEv.target.owner, lungeEv.target.slotIndex);
        const attackerElement = preState.players[lungeEv.attackerOwner].hero.element;
        const spearColor = ELEMENT_VFX_COLOR[attackerElement];
        const shieldBlocked =
          lungeEv.target.kind === 'hero'
            ? preState.players[lungeEv.target.owner].shield > 0
            : preState.players[lungeEv.target.owner].board[lungeEv.target.slotIndex]?.card?.card.type ===
              'defense';

        uiSeq += 1;
        const lungeKey = uiSeq;
        setActiveLunge({
          owner: lungeEv.attackerOwner,
          slotIndex: lungeEv.attackerSlot,
          mode: lungeEv.target.kind === 'hero' ? 'ranged' : 'melee',
          targetPos: toPos,
          key: lungeKey,
        });
        window.setTimeout(() => {
          setActiveLunge((cur) => (cur?.key === lungeKey ? null : cur));
        }, 480);

        const isHeroStrike = lungeEv.target.kind === 'hero';
        const vfxDuration = isHeroStrike ? 620 : 520;
        const flightRatio = isHeroStrike ? 0.54 : 0.35;

        spawnVfx({
          kind: isHeroStrike ? 'card_ranged_projectile' : 'melee_slash',
          from: fromPos,
          to: toPos,
          color: spearColor,
          element: attackerElement,
          durationMs: vfxDuration,
          flightRatio,
          impactTarget: lungeEv.target,
          heavy: events.some((e) => e.kind === 'screen_shake' && e.intensity === 'heavy'),
          shieldBlocked,
          onImpact: commitImpact,
        });

        window.setTimeout(commitImpact, Math.round(vfxDuration * flightRatio) + 220);
        return;
      }

      if (spearEv) {
        const cfg = VFX_COLORS[spearEv.vfx];
        const fromPos = getHeroWorldPosition(spearEv.caster, isPortraitNow);
        const toPos =
          spearEv.target?.kind === 'slot'
            ? getSlotWorldPosition(spearEv.target.owner, spearEv.target.slotIndex)
            : spearEv.target?.kind === 'hero'
              ? getHeroWorldPosition(spearEv.target.owner, isPortraitNow)
              : ([0, 0.2, 0] as [number, number, number]);
        const casterElement = preState.players[spearEv.caster].hero.element;
        const shieldBlocked =
          spearEv.target?.kind === 'hero'
            ? preState.players[spearEv.target.owner].shield > 0
            : false;

        triggerHeroCastShowcase(spearEv.caster);
        spawnVfx({
          kind: 'hero_active_spear',
          from: fromPos,
          to: toPos,
          color: ELEMENT_VFX_COLOR[casterElement],
          element: casterElement,
          durationMs: cfg.durationMs,
          flightRatio: 0.52,
          impactTarget: spearEv.target,
          heavy: true,
          shieldBlocked,
          onImpact: commitImpact,
        });

        window.setTimeout(commitImpact, Math.round(cfg.durationMs * 0.52) + 220);
      }
    },
    [dispatchOutcomeOverlays, spawnVfx, triggerHeroCastShowcase]
  );

  // Victory / Defeat fanfare
  useEffect(() => {
    if (prevPhaseRef.current !== 'game_over' && gameState.phase === 'game_over') {
      if (gameState.winner === 'player') sfx.playVictory();
      else sfx.playDefeat();
    }
    prevPhaseRef.current = gameState.phase;
  }, [gameState.phase, gameState.winner]);

  const applyEngineResult = useCallback(
    (result: EngineActionResult) => {
      if (!result.ok) {
        if (result.error) flashError(result.error);
        return false;
      }
      commitWithTwoBeatSync(gameState, result.state, result.events);
      return true;
    },
    [commitWithTwoBeatSync, flashError, gameState]
  );

  // Paced AI turn runner (paused while pre-match dice roll or strike impact flight is active!)
  useEffect(() => {
    if (
      isDiceActive ||
      pendingImpact ||
      gameState.phase !== 'playing' ||
      gameState.activePlayer !== 'ai'
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      const action = chooseNextAiAction(gameState);
      const res = executeAiAction(gameState, action);
      if (res.ok) {
        if (action.type === 'play_card') {
          const hasBanner = res.events.some((e) => e.kind === 'banner');
          soundManager.play('card_play', 0.85, () => sfx.playCardSlam(hasBanner));
        } else if (action.type === 'end_turn') {
          sfx.playEndTurn();
        }
        commitWithTwoBeatSync(gameState, res.state, res.events);
      } else {
        const fallback = endTurn(gameState);
        sfx.playEndTurn();
        commitWithTwoBeatSync(gameState, fallback.state, fallback.events);
      }
    }, 680);

    return () => window.clearTimeout(timer);
  }, [isDiceActive, pendingImpact, gameState, commitWithTwoBeatSync]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
      if (diceTimerRef.current) window.clearTimeout(diceTimerRef.current);
      if (castTimerRef.current) window.clearTimeout(castTimerRef.current);
      if (hoverCloseTimerRef.current) window.clearTimeout(hoverCloseTimerRef.current);
    };
  }, []);

  const isPlayerTurn =
    !isDiceActive && gameState.phase === 'playing' && gameState.activePlayer === 'player';
  const player = gameState.players.player;
  const ai = gameState.players.ai;

  const selectedHandInst = useMemo(
    () => player.hand.find((c) => c.instanceId === selectedHandId) ?? null,
    [player.hand, selectedHandId]
  );

  const hoveredHandInst = useMemo(
    () => player.hand.find((c) => c.instanceId === hoveredHandId) ?? null,
    [player.hand, hoveredHandId]
  );

  const activeSynergySource = hoveredHandInst ?? selectedHandInst;

  const synergyPartners = useMemo(
    () =>
      getSynergyPartners(
        gameState,
        activeSynergySource?.card ?? null,
        activeSynergySource?.instanceId
      ),
    [gameState, activeSynergySource]
  );

  const handComboMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateHandCardCombo>>();
    for (const inst of player.hand) {
      map.set(inst.instanceId, evaluateHandCardCombo(gameState, inst.card));
    }
    return map;
  }, [gameState, player.hand]);

  const activeSynergyHint = activeSynergySource
    ? handComboMap.get(activeSynergySource.instanceId)?.synergyHint ?? null
    : null;

  const { validEnemySlots, canTargetEnemyHero } = useMemo(() => {
    if (!isPlayerTurn) {
      return { validEnemySlots: [] as SlotIndex[], canTargetEnemyHero: false };
    }
    if (selectedAttackerSlot !== null) {
      const valid = getValidAttackTargets(gameState, 'player');
      return { validEnemySlots: valid.targetSlots, canTargetEnemyHero: valid.canAttackHero };
    }
    if (skillTargeting) {
      const targetType = player.hero.activeTargetType;
      if (targetType === 'enemy_card_or_hero') {
        const slots = ai.board
          .filter((s) => s.card !== null && !s.card.isFaceDown)
          .map((s) => s.slotIndex);
        return { validEnemySlots: slots, canTargetEnemyHero: true };
      }
      if (targetType === 'enemy_attack_card_optional') {
        const slots = ai.board
          .filter((s) => s.card !== null && s.card.card.type === 'attack')
          .map((s) => s.slotIndex);
        return { validEnemySlots: slots, canTargetEnemyHero: false };
      }
      if (targetType === 'enemy_buff_card_optional') {
        const slots = ai.board
          .filter((s) => s.card !== null && s.card.card.type === 'buff')
          .map((s) => s.slotIndex);
        return { validEnemySlots: slots, canTargetEnemyHero: false };
      }
    }
    return { validEnemySlots: [] as SlotIndex[], canTargetEnemyHero: false };
  }, [isPlayerTurn, selectedAttackerSlot, skillTargeting, gameState, player.hero.activeTargetType, ai.board]);

  const aiHasGuard = useMemo(() => hasDefenseGuard(gameState, 'ai'), [gameState]);
  const canUseHeroSkill =
    isPlayerTurn && !player.heroSkillUsedThisTurn && player.mana >= player.hero.activeManaCost;

  const armorBurstPreview = useMemo(() => {
    if (!selectedHandInst?.card.isInstant) return null;
    const defSlots = player.board.filter((s) => s.card?.card.type === 'defense');
    const totalDef = defSlots.reduce(
      (sum, s) => sum + getEffectiveDefense(gameState, 'player', s.slotIndex),
      0
    );
    return { count: defSlots.length, totalDef };
  }, [selectedHandInst, player.board, gameState]);

  // Handlers
  const handleSelectHandCard = (instanceId: string) => {
    if (!isPlayerTurn) return;
    soundManager.play('ui_click', 0.6, () => sfx.playCardSelect());
    setMobileBoardCardInfo(null);
    if (selectedHandId === instanceId) {
      setSelectedHandId(null);
      return;
    }
    setSelectedAttackerSlot(null);
    setSkillTargeting(false);
    setSelectedHandId(instanceId);
  };

  const handleCastInstantCard = () => {
    if (!selectedHandInst) return;
    const res = playCard(gameState, 'player', selectedHandInst.instanceId);
    if (applyEngineResult(res)) {
      if (gameState.turnNumber === 1) {
        setTurn1PlayedCard(true);
        setTurn1Attacked(true);
      }
      clearSelection();
    }
  };

  const handlePlaceOnSlot = (slotIndex: SlotIndex) => {
    if (!selectedHandInst || !isPlayerTurn) return;
    const res = playCard(gameState, 'player', selectedHandInst.instanceId, slotIndex);
    if (applyEngineResult(res)) {
      const hasBanner = res.events.some((e) => e.kind === 'banner');
      soundManager.play('card_play', 0.85, () => sfx.playCardSlam(hasBanner));
      if (gameState.turnNumber === 1) setTurn1PlayedCard(true);
      clearSelection();
    }
  };

  const handleSelectPlayerAttacker = (slotIndex: SlotIndex) => {
    if (!isPlayerTurn) return;
    soundManager.play('ui_click', 0.6, () => sfx.playCardSelect());
    if (selectedAttackerSlot === slotIndex) {
      setSelectedAttackerSlot(null);
      return;
    }
    setSelectedHandId(null);
    setSkillTargeting(false);
    setSelectedAttackerSlot(slotIndex);
  };

  const handleTargetEnemy = (target: CombatTarget) => {
    if (!isPlayerTurn) return;
    if (skillTargeting) {
      const res = resolveHeroActiveSkill(gameState, 'player', target);
      if (applyEngineResult(res)) {
        if (gameState.turnNumber === 1) setTurn1Attacked(true);
        clearSelection();
      }
      return;
    }
    if (selectedAttackerSlot !== null) {
      const res = resolveAttack(gameState, 'player', selectedAttackerSlot, target);
      if (applyEngineResult(res)) {
        if (gameState.turnNumber === 1) setTurn1Attacked(true);
        clearSelection();
      }
    }
  };

  const handleHeroSkillButton = () => {
    if (!isPlayerTurn) return;
    if (skillTargeting) {
      setSkillTargeting(false);
      return;
    }
    if (!canUseHeroSkill) return;

    setSelectedHandId(null);
    setSelectedAttackerSlot(null);
    setMobileBoardCardInfo(null);

    const targetType = player.hero.activeTargetType;
    if (targetType === 'none') {
      applyEngineResult(resolveHeroActiveSkill(gameState, 'player'));
      return;
    }
    if (targetType === 'enemy_attack_card_optional') {
      const hasEnemyAtk = ai.board.some((s) => s.card?.card.type === 'attack');
      if (!hasEnemyAtk) {
        applyEngineResult(resolveHeroActiveSkill(gameState, 'player'));
        return;
      }
      setSkillTargeting(true);
      return;
    }
    if (targetType === 'enemy_buff_card_optional') {
      const hasEnemyBuff = ai.board.some((s) => s.card?.card.type === 'buff');
      if (!hasEnemyBuff) {
        applyEngineResult(resolveHeroActiveSkill(gameState, 'player'));
        return;
      }
      setSkillTargeting(true);
      return;
    }
    setSkillTargeting(true);
  };

  const handleSacrificeSlot = (slotIndex: SlotIndex) => {
    if (!isPlayerTurn) return;
    const res = sacrificeBoardCard(gameState, 'player', slotIndex);
    if (applyEngineResult(res)) {
      soundManager.play('ui_click', 0.6, () => sfx.playCardSelect());
      if (selectedAttackerSlot === slotIndex) setSelectedAttackerSlot(null);
      setHoveredBoardInfo(null);
      setPinnedBoardInfo(null);
      setMobileBoardCardInfo(null);
    }
  };

  const handleEndTurn = () => {
    if (!isPlayerTurn) return;
    clearSelection();
    sfx.playEndTurn();
    if (gameState.turnNumber === 1) setTurn1Ended(true);
    applyEngineResult(endTurn(gameState));
  };

  const handleRematch = () => {
    clearSelection();
    sfx.playEndTurn();
    setActiveBanner(null);
    setHeroFloats({ player: [], ai: [] });
    setSlotFloats({});
    setHoveredBoardInfo(null);
    setPinnedBoardInfo(null);
    setTurn1ChecklistDismissed(false);
    setTurn1PlayedCard(false);
    setTurn1Attacked(false);
    setTurn1Ended(false);
    setDiceState({
      phase: 'ready',
      playerRoll: 1,
      aiRoll: 1,
      rollSeed: 0,
      winner: null,
    });
  };

  const handleToggleMute = () => {
    const nextMuted = sfx.toggleMute();
    soundManager.setMuted(nextMuted);
    setIsMuted(nextMuted);
  };

  const activePrompt = useMemo(() => {
    if (isDiceActive) return null;
    if (statusError) return { text: statusError, isError: true };
    if (gameState.phase === 'game_over') return null;
    if (!isPlayerTurn) {
      return { text: `เทิร์นของ ${ai.hero.name} — กำลังเคลื่อนไหว...`, isError: false };
    }
    if (skillTargeting) {
      if (player.hero.id === 'ignis') {
        return { text: 'เลือกการ์ดหรือฮีโร่ AI เพื่อยิงหอกเพลิง 400 DMG', isError: false };
      }
      if (player.hero.id === 'marina') {
        return { text: 'เลือกการ์ดโจมตีของ AI เพื่อแช่แข็ง (+250 HP)', isError: false };
      }
      if (player.hero.id === 'umbra') {
        return { text: 'เลือกการ์ดบัฟของ AI เพื่อทำลายด้วยโซ่เงา', isError: false };
      }
    }
    if (selectedAttackerSlot !== null) {
      return {
        text: aiHasGuard
          ? 'ศัตรูมีการ์ดป้องกัน (GUARD) — ต้องตีเกราะให้แตกก่อนถึงจะตีฮีโร่ได้'
          : 'คลิกเป้าหมายสีแดงบนสนาม (การ์ดหรือฮีโร่ 3D ของ AI) เพื่อโจมตี',
        isError: false,
      };
    }
    if (selectedHandInst) {
      return {
        text: selectedHandInst.card.isInstant
          ? 'กดปุ่ม "ระเบิดเกราะ" ด้านขวาล่างเพื่อยิงดาเมจรวมใส่ฮีโร่ AI'
          : `คลิกช่อง I–V ที่เรืองแสงบนสนามเพื่อลง "${selectedHandInst.card.name}"`,
        isError: false,
      };
    }

    const hasReadyAttacker = player.board.some(
      (s) => s.card?.card.type === 'attack' && s.card.canAttack && s.card.frozenTurns === 0
    );
    if (hasReadyAttacker) {
      return {
        text: aiHasGuard
          ? 'ศัตรูมีการ์ดป้องกัน (GUARD) — ต้องตีเกราะให้แตกก่อนถึงจะตีฮีโร่ได้'
          : 'คลิกการ์ดขอบเรืองแสงบนสนาม แล้วคลิกเป้าหมายเพื่อโจมตี',
        isError: false,
      };
    }

    const hasEmptySlot = player.board.some((s) => s.card === null);
    const hasAffordablePlay = player.hand.some((inst) => {
      const cost = getCardEffectiveManaCost(gameState, 'player', inst.card);
      if (player.mana < cost) return false;
      return inst.card.isInstant
        ? canPlayCard(gameState, 'player', inst.instanceId).ok
        : hasEmptySlot;
    });
    if (hasAffordablePlay) {
      return { text: 'เลือกการ์ดบนมือ แล้วคลิกช่อง I–V เพื่อลงสนาม', isError: false };
    }
    if (!hasEmptySlot && player.hand.length > 0) {
      return {
        text: 'ช่องสนามเต็มแล้ว — คลิกขวาการ์ดฝั่งเราแล้วกด "ปลดการ์ดนี้ฟรี" เพื่อเปิดช่อง',
        isError: false,
      };
    }
    return { text: 'ครบจังหวะเทิร์นนี้แล้ว — กดปุ่ม "จบเทิร์น" ด้านขวาล่าง', isError: false };
  }, [
    isDiceActive,
    statusError,
    gameState,
    isPlayerTurn,
    ai.hero.name,
    skillTargeting,
    player.hero.id,
    player.board,
    player.hand,
    player.mana,
    selectedAttackerSlot,
    aiHasGuard,
    selectedHandInst,
  ]);

  const showTurn1Checklist =
    gameState.turnNumber === 1 &&
    !isDiceActive &&
    !turn1ChecklistDismissed &&
    gameState.phase === 'playing' &&
    !(turn1PlayedCard && turn1Attacked && turn1Ended);

  const handCount = player.hand.length;

  // Resolve live stats for Pinned or Hovered Desktop Inspect Panel (auto-clears if card left board)
  const activeInspectPanel = useMemo(() => {
    const raw = pinnedBoardInfo ?? hoveredBoardInfo;
    if (!raw) return null;
    const liveCard = gameState.players[raw.owner].board[raw.slotIndex]?.card;
    if (!liveCard || liveCard.instanceId !== raw.boardCard.instanceId) return null;
    return {
      owner: raw.owner,
      slotIndex: raw.slotIndex,
      boardCard: liveCard,
      effectiveAtk: getEffectiveAttack(gameState, raw.owner, raw.slotIndex),
      effectiveDef: getEffectiveDefense(gameState, raw.owner, raw.slotIndex),
      displayedHp: getCardDisplayedHp(gameState, raw.owner, raw.slotIndex),
      isPinned: pinnedBoardInfo !== null,
    };
  }, [pinnedBoardInfo, hoveredBoardInfo, gameState]);

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden select-none bg-[#090808] text-[#ece5d5]">
      {/* 1. Full-Bleed 100dvh WebGL 3D Arena with Blender 3D Heroes, 3D Dice & Signature VFX */}
      <BattleArena3D
        state={gameState}
        playerEquipment={playerEquipment}
        selectedHandCard={selectedHandInst?.card ?? null}
        previewHandCard={selectedHandInst?.card ?? hoveredHandInst?.card ?? null}
        synergyBoardSlots={synergyPartners.boardSlotIndices}
        selectedAttackerSlot={selectedAttackerSlot}
        validEnemyTargetSlots={validEnemySlots}
        canTargetEnemyHero={canTargetEnemyHero}
        castingHero={castingHero}
        activeLunge={activeLunge}
        impulseBus={impulseBusRef}
        vfxItems={vfxItems}
        slotFloatingNumbers={slotFloats}
        heroFloatingNumbers={heroFloats}
        diceState={diceState}
        isMobile={isMobile}
        onSelectEmptyPlayerSlot={handlePlaceOnSlot}
        onSelectPlayerBoardCard={handleSelectPlayerAttacker}
        onSelectEnemyBoardSlot={(slotIndex) => handleTargetEnemy({ kind: 'slot', slotIndex })}
        onClickEnemyHero3D={() => handleTargetEnemy({ kind: 'hero' })}
        onBackgroundClick={() => {
          setPinnedBoardInfo(null);
          setHoveredBoardInfo(null);
        }}
        onHoverBoardCard={handleHoverBoardCard}
        onPinBoardCard={(info) => {
          setPinnedBoardInfo(info);
          setHoveredBoardInfo(info);
        }}
        onTapBoardCardMobile={setMobileBoardCardInfo}
      />

      {/* 2. Pre-Match 3D Dice Roll Overlay (centered over live 3D dice on table!) */}
      <AnimatePresence>
        {diceState && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-between px-4 pt-24 pb-10 sm:pt-28 sm:pb-14"
          >
            <div className="obsidian-panel max-w-[min(560px,calc(100vw-32px))] rounded-2xl px-5 py-3 text-center">
              <h2 className="font-display text-lg sm:text-2xl font-black tracking-wider text-[#f4dc9e]">
                {diceState.phase === 'ready'
                  ? 'ทอยลูกเต๋าตัดสินผู้เริ่มก่อน'
                  : diceState.phase === 'rolling'
                    ? 'กำลังทอยลูกเต๋า 3D...'
                    : diceState.phase === 'tie'
                      ? `แต้มเท่ากัน (${diceState.playerRoll} vs ${diceState.aiRoll}) — ทอยใหม่!`
                      : diceState.winner === 'player'
                        ? `คุณชนะลูกเต๋า! (${diceState.playerRoll} vs ${diceState.aiRoll})`
                        : `AI ชนะลูกเต๋า (${diceState.playerRoll} vs ${diceState.aiRoll})`}
              </h2>
              <p className="mt-1 text-xs text-[#cbbca0]">
                {diceState.phase === 'resolved'
                  ? diceState.winner === 'player'
                    ? 'คุณได้เริ่มเทิร์นที่ 1 ก่อน (AI ได้จั่วชดเชย +1 ใบ)'
                    : 'AI เริ่มเทิร์นที่ 1 ก่อน — คุณได้รับโบนัสจั่วเริ่มต้น +1 ใบ!'
                  : 'ฝั่งซ้าย: ลูกเต๋าทองคำของคุณ • ฝั่งขวา: ลูกเต๋าแดงของ AI'}
              </p>
            </div>

            {diceState.phase === 'ready' && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.96 }}
                onClick={runDiceRoll}
                className="brass-button font-serif-th pointer-events-auto inline-flex cursor-pointer items-center gap-2.5 rounded-2xl px-8 py-4 text-base sm:text-lg font-black shadow-2xl"
              >
                <Dices className="h-6 w-6" />
                ทอยลูกเต๋าเริ่มการดวล!
              </motion.button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. Full-Bleed Adaptive Diegetic HUD Layer */}
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2 sm:p-4">
        {/* TOP ROW: AI Hero Medallion (Left) + Subtle Utility Controls (Right) */}
        <div className="flex items-start justify-between gap-2">
          <HeroMedallionHUD
            player={ai}
            isSelf={false}
            compact={isMobile}
            isActiveTurn={!isDiceActive && gameState.activePlayer === 'ai' && gameState.phase === 'playing'}
            isTargetable={canTargetEnemyHero}
            isGuarded={aiHasGuard}
            onClickTarget={() => handleTargetEnemy({ kind: 'hero' })}
          />

          <div className="pointer-events-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            {!isDiceActive && !isMobile && (
              <span
                className={`obsidian-panel font-display whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold tracking-wider ${
                  isPlayerTurn
                    ? 'text-[#f4d27d] border-[#e5bd66]/70'
                    : 'text-[#fda4af] border-[#f43f5e]/60'
                }`}
              >
                T{gameState.turnNumber} • {isPlayerTurn ? 'YOUR TURN' : 'AI'}
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(true)}
              aria-label="เปิดคู่มือและคลังการ์ด"
              className="obsidian-panel inline-flex h-7 sm:h-9 cursor-pointer items-center gap-1 rounded-full px-2 sm:px-3 text-xs font-bold text-[#f4d27d] hover:border-[#f4d27d] hover:text-white"
            >
              <HelpCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span className="hidden sm:inline">คู่มือ</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLogDrawer(true)}
              aria-label="เปิด Combat Log"
              className="obsidian-panel flex h-7 w-7 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-full text-[#e5c273] hover:border-[#f4d27d]"
            >
              <ScrollText className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              title={isMuted ? 'เปิดเสียง SFX' : 'ปิดเสียง SFX'}
              className="obsidian-panel flex h-7 w-7 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-full text-[#d8c7a3] hover:border-[#f4d27d]"
            >
              {isMuted ? (
                <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-[#f43f5e]" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleRematch}
              title="เริ่มเกมใหม่"
              className="obsidian-panel flex h-7 w-7 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-full text-[#d8c7a3] hover:border-[#f4d27d]"
            >
              <RotateCcw className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>

            <button
              type="button"
              onClick={onExitToHeroSelect}
              title="กลับหน้าเลือกฮีโร่"
              className="obsidian-panel flex h-7 w-7 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-full text-[#d8c7a3] hover:border-[#f4d27d]"
            >
              <ArrowLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
          </div>
        </div>

        {/* CONTEXTUAL FLOATING TACTICAL PROMPT */}
        <AnimatePresence>
          {activePrompt && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className={`pointer-events-none fixed left-1/2 top-14 sm:top-16 z-30 flex max-w-[92vw] -translate-x-1/2 items-center gap-1.5 rounded-full border px-3.5 py-1 text-[11px] sm:text-xs font-semibold shadow-xl backdrop-blur-sm ${
                activePrompt.isError
                  ? 'border-rose-500/80 bg-[#350d12]/95 text-rose-200'
                  : 'border-[#c89b3c]/60 bg-[#141116]/90 text-[#f3e5c5]'
              }`}
            >
              {activePrompt.isError && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{activePrompt.text}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* TURN-1 QUICK TIP CHECKLIST (auto-hides on Turn 2 or when completed/dismissed) */}
        <AnimatePresence>
          {showTurn1Checklist && (
            <motion.aside
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              className="obsidian-panel pointer-events-auto fixed left-3 top-24 z-30 w-[228px] rounded-xl p-3 text-xs shadow-2xl sm:top-28"
            >
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#c89b3c]/25 pb-1.5">
                <span className="font-serif-th font-bold text-[#f5d88c]">
                  คู่มือด่วนเทิร์นที่ 1
                </span>
                <button
                  type="button"
                  aria-label="ปิดคำแนะนำเทิร์นแรก"
                  onClick={() => setTurn1ChecklistDismissed(true)}
                  className="cursor-pointer rounded p-0.5 text-[#a99a80] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <ul className="space-y-1.5 text-[11px]">
                <li
                  className={`flex items-start gap-1.5 ${
                    turn1PlayedCard ? 'text-emerald-300' : 'text-[#e6dcc6]'
                  }`}
                >
                  {turn1PlayedCard ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c89b3c]" />
                  )}
                  <span className={turn1PlayedCard ? 'line-through opacity-80' : ''}>
                    1. ลงการ์ดลงช่อง I–V
                  </span>
                </li>
                <li
                  className={`flex items-start gap-1.5 ${
                    turn1Attacked ? 'text-emerald-300' : 'text-[#e6dcc6]'
                  }`}
                >
                  {turn1Attacked ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c89b3c]" />
                  )}
                  <span className={turn1Attacked ? 'line-through opacity-80' : ''}>
                    2. สั่งโจมตี / สกิล{' '}
                    <span className="text-[10px] text-[#9e8f75]">(เริ่มตีได้เทิร์นหน้า)</span>
                  </span>
                </li>
                <li
                  className={`flex items-start gap-1.5 ${
                    turn1Ended ? 'text-emerald-300' : 'text-[#e6dcc6]'
                  }`}
                >
                  {turn1Ended ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c89b3c]" />
                  )}
                  <span className={turn1Ended ? 'line-through opacity-80' : ''}>
                    3. กดปุ่ม &quot;จบเทิร์น&quot;
                  </span>
                </li>
              </ul>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* DRAMATIC CENTER EVENT BANNER (Trap / Combo / Hero Skill) */}
        <AnimatePresence>
          {activeBanner && (
            <motion.div
              key={activeBanner.id}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.88, y: -12 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.24 }}
              onClick={() => setActiveBanner(null)}
              className={`pointer-events-auto fixed left-1/2 top-2.5 sm:top-3 z-40 w-[90vw] max-w-[min(400px,calc(100vw-24px))] -translate-x-1/2 cursor-pointer rounded-xl border-2 px-4 py-1.5 sm:py-2 text-center shadow-2xl backdrop-blur-md ${
                activeBanner.type === 'trap'
                  ? 'border-[#c084fc] bg-[#210d33]/95 text-[#f3e8ff]'
                  : activeBanner.type === 'combo'
                    ? 'border-[#f4cd71] bg-[#2b1d08]/95 text-[#fef3c7]'
                    : 'border-[#68c3ef] bg-[#0b2336]/95 text-[#e0f2fe]'
              }`}
            >
              <div className="font-serif-th flex items-center justify-center gap-2 text-sm sm:text-base font-extrabold tracking-wide">
                {activeBanner.type === 'trap' && <ShieldAlert className="h-4 w-4 text-[#d8b4fe]" />}
                {activeBanner.type === 'combo' && <Flame className="h-4 w-4 text-[#f4cd71]" />}
                {activeBanner.type === 'skill' && <Sparkles className="h-4 w-4 text-[#7dd3fc]" />}
                {activeBanner.title}
              </div>
              <p className="mt-0.5 text-[11px] sm:text-xs opacity-90">{activeBanner.subtitle}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* DESKTOP RIGHT-SIDE CARD INSPECT PANEL (Pinned on Click/Right-Click + 300ms Hover Grace Delay!) */}
        <AnimatePresence>
          {!isMobile && activeInspectPanel && !isDiceActive && (
            <motion.div
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              transition={{ duration: 0.16 }}
              onMouseEnter={() => {
                pointerInsideInspectRef.current = true;
                if (hoverCloseTimerRef.current) {
                  window.clearTimeout(hoverCloseTimerRef.current);
                  hoverCloseTimerRef.current = null;
                }
              }}
              onMouseLeave={() => {
                pointerInsideInspectRef.current = false;
                if (!pinnedBoardInfo) {
                  hoverCloseTimerRef.current = window.setTimeout(() => {
                    if (!pointerInsideInspectRef.current) {
                      setHoveredBoardInfo(null);
                    }
                  }, 300);
                }
              }}
              style={{
                right: 'max(16px, env(safe-area-inset-right, 16px))',
                top: 'clamp(58px, 7.5vh, 74px)',
              }}
              className="pointer-events-auto fixed z-30 flex max-w-[calc(100vw-32px)] flex-col items-center gap-2"
            >
              {/* Top Pin / Zoom / Close Bar */}
              <div className="obsidian-panel flex w-[min(204px,calc(100vw-32px))] items-center justify-between gap-1 rounded-xl px-2 py-1 text-[10.5px]">
                <button
                  type="button"
                  onClick={() =>
                    setPinnedBoardInfo((cur) =>
                      cur
                        ? null
                        : {
                            owner: activeInspectPanel.owner,
                            slotIndex: activeInspectPanel.slotIndex,
                            boardCard: activeInspectPanel.boardCard,
                            effectiveAtk: activeInspectPanel.effectiveAtk,
                            effectiveDef: activeInspectPanel.effectiveDef,
                            displayedHp: activeInspectPanel.displayedHp,
                          }
                    )
                  }
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-bold transition-colors ${
                    activeInspectPanel.isPinned
                      ? 'bg-[#3c2b0e] text-[#f4d27d]'
                      : 'text-[#bfb195] hover:text-[#f4d27d]'
                  }`}
                >
                  <Pin className="h-3 w-3" />
                  {activeInspectPanel.isPinned ? 'ปักหมุดแล้ว' : 'ปักหมุด'}
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setInspectState({
                        card: activeInspectPanel.boardCard.card,
                        boardCard: activeInspectPanel.boardCard,
                        effectiveAtk: activeInspectPanel.effectiveAtk,
                        effectiveDef: activeInspectPanel.effectiveDef,
                        displayedHp: activeInspectPanel.displayedHp,
                      })
                    }
                    className="inline-flex cursor-pointer items-center gap-0.5 rounded-md border border-[#c89b3c]/40 bg-[#1f1912] px-1.5 py-0.5 font-bold text-[#e8c674] hover:border-[#f4d27d]"
                  >
                    <Search className="h-3 w-3" /> ซูม
                  </button>
                  <button
                    type="button"
                    aria-label="ปิดหน้าต่างรายละเอียดการ์ด"
                    onClick={() => {
                      pointerInsideInspectRef.current = false;
                      setPinnedBoardInfo(null);
                      setHoveredBoardInfo(null);
                    }}
                    className="cursor-pointer rounded-md border border-[#3a3126] p-0.5 text-[#c7b89c] hover:border-[#f4d27d] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="h-[min(278px,calc(100dvh-310px))] w-[min(204px,calc(100vw-32px))]">
                <BattleCard
                  card={activeInspectPanel.boardCard.card}
                  boardCard={activeInspectPanel.boardCard}
                  variant="preview"
                  effectiveAtk={activeInspectPanel.effectiveAtk}
                  effectiveDef={activeInspectPanel.effectiveDef}
                  displayedHp={activeInspectPanel.displayedHp}
                  onInspect={() =>
                    setInspectState({
                      card: activeInspectPanel.boardCard.card,
                      boardCard: activeInspectPanel.boardCard,
                      effectiveAtk: activeInspectPanel.effectiveAtk,
                      effectiveDef: activeInspectPanel.effectiveDef,
                      displayedHp: activeInspectPanel.displayedHp,
                    })
                  }
                />
              </div>

              {activeInspectPanel.owner === 'player' && isPlayerTurn && (
                <button
                  type="button"
                  onClick={() => handleSacrificeSlot(activeInspectPanel.slotIndex)}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-rose-500/70 bg-[#2d0f14]/95 px-3 py-1.5 text-xs font-bold text-rose-200 shadow-lg hover:bg-rose-700 hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  ปลดการ์ดนี้ฟรี (ช่อง {activeInspectPanel.slotIndex + 1})
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* MOBILE TOUCH BOARD CARD ACTION BAR (Tap any 3D board card on phone — no hover/right-click needed!) */}
        <AnimatePresence>
          {isMobile && mobileBoardCardInfo && !isDiceActive && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              className="obsidian-panel pointer-events-auto fixed left-1/2 top-24 z-30 flex w-[92vw] max-w-sm -translate-x-1/2 items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs shadow-2xl"
            >
              <div className="min-w-0">
                <div className="font-serif-th truncate font-bold text-[#f5e7c4]">
                  {mobileBoardCardInfo.boardCard.card.name}
                </div>
                <div className="text-[10.5px] text-[#c7b89c]">
                  {mobileBoardCardInfo.boardCard.card.type === 'attack'
                    ? `ATK ${mobileBoardCardInfo.effectiveAtk} • HP ${mobileBoardCardInfo.displayedHp}`
                    : mobileBoardCardInfo.boardCard.card.type === 'defense'
                      ? `GUARD ${mobileBoardCardInfo.effectiveDef}`
                      : `HP ${mobileBoardCardInfo.displayedHp}`}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setInspectState({
                      card: mobileBoardCardInfo.boardCard.card,
                      boardCard: mobileBoardCardInfo.boardCard,
                      effectiveAtk: mobileBoardCardInfo.effectiveAtk,
                      effectiveDef: mobileBoardCardInfo.effectiveDef,
                      displayedHp: mobileBoardCardInfo.displayedHp,
                    })
                  }
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#c89b3c]/60 bg-[#231b11] px-2.5 py-1.5 text-[11px] font-bold text-[#f4d27d]"
                >
                  <Search className="h-3.5 w-3.5" /> ซูม
                </button>
                {mobileBoardCardInfo.owner === 'player' && isPlayerTurn && (
                  <button
                    type="button"
                    onClick={() => handleSacrificeSlot(mobileBoardCardInfo.slotIndex)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-500/70 bg-[#381016] px-2.5 py-1.5 text-[11px] font-bold text-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> ปลดฟรี
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMobileBoardCardInfo(null)}
                  className="rounded-lg border border-[#3a3126] p-1 text-[#c7b89c]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* DESKTOP RIGHT EDGE: Rotating Brass Coin "END TURN" (seated lower so right hover preview never touches it!) */}
        {!isDiceActive && !isMobile && (
          <div className="pointer-events-auto fixed right-4 bottom-8 z-30 flex flex-col items-end gap-3">
            {selectedHandInst?.card.isInstant && armorBurstPreview && (
              <button
                type="button"
                disabled={armorBurstPreview.count === 0}
                onClick={handleCastInstantCard}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-2 px-4 py-2.5 text-xs font-extrabold shadow-2xl transition-transform hover:scale-105 ${
                  armorBurstPreview.count > 0
                    ? 'border-[#fca5a5] bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] text-white'
                    : 'cursor-not-allowed border-[#42382c] bg-[#18141a]/90 text-[#7d7160]'
                }`}
              >
                <Flame className="h-4 w-4" />
                {armorBurstPreview.count > 0
                  ? `ระเบิดเกราะ! (${armorBurstPreview.totalDef.toLocaleString()})`
                  : 'ยังไม่มีการ์ดป้องกัน'}
              </button>
            )}

            {(selectedHandId || selectedAttackerSlot !== null || skillTargeting) && (
              <button
                type="button"
                onClick={clearSelection}
                className="obsidian-panel cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold text-[#dfd2b6] hover:border-[#e5bd66]"
              >
                ยกเลิก
              </button>
            )}

            <motion.button
              type="button"
              disabled={!isPlayerTurn}
              onClick={handleEndTurn}
              whileHover={isPlayerTurn && !prefersReducedMotion ? { scale: 1.07 } : undefined}
              whileTap={isPlayerTurn && !prefersReducedMotion ? { scale: 0.94, rotate: 8 } : undefined}
              className={`relative flex h-[84px] w-[84px] flex-col items-center justify-center rounded-full border-[3px] text-center shadow-[0_14px_30px_rgba(0,0,0,0.85)] transition-all ${
                isPlayerTurn
                  ? 'brass-button cursor-pointer border-[#fae09e]'
                  : 'cursor-not-allowed border-[#4b4032] bg-[#171319]/95 text-[#7a6e5b]'
              }`}
            >
              <Swords className="h-5 w-5" />
              <span className="font-serif-th mt-0.5 text-xs font-black leading-tight">
                {isPlayerTurn ? 'จบเทิร์น' : 'ตา AI'}
              </span>
            </motion.button>
          </div>
        )}

        {/* BOTTOM AREA: Responsive Stack on Mobile / Split on Desktop */}
        {!isDiceActive && (
          <div className="flex flex-col gap-1.5 md:flex-row md:items-end md:justify-between md:gap-4">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <HeroMedallionHUD
                player={player}
                isSelf
                compact={isMobile}
                isActiveTurn={isPlayerTurn}
                skillTargetingActive={skillTargeting}
                canUseHeroSkill={canUseHeroSkill}
                onUseHeroSkill={handleHeroSkillButton}
                onOpenDeckTracker={() => setShowDeckTracker(true)}
              />

              {/* Mobile Compact End Turn + Instant Cast beside Player HUD (zero overlap on 3D board!) */}
              {isMobile && (
                <div className="pointer-events-auto flex items-center gap-1.5">
                  {selectedHandInst?.card.isInstant && armorBurstPreview && (
                    <button
                      type="button"
                      disabled={armorBurstPreview.count === 0}
                      onClick={handleCastInstantCard}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-2 text-[10.5px] font-extrabold ${
                        armorBurstPreview.count > 0
                          ? 'border-[#fca5a5] bg-[#b91c1c] text-white'
                          : 'border-[#42382c] bg-[#18141a] text-[#7d7160]'
                      }`}
                    >
                      <Flame className="h-3.5 w-3.5" />
                      ระเบิด
                    </button>
                  )}
                  <motion.button
                    type="button"
                    disabled={!isPlayerTurn}
                    onClick={handleEndTurn}
                    whileTap={isPlayerTurn && !prefersReducedMotion ? { scale: 0.94 } : undefined}
                    className={`flex h-13 w-13 flex-col items-center justify-center rounded-full border-2 text-center shadow-lg ${
                      isPlayerTurn
                        ? 'brass-button cursor-pointer border-[#fae09e]'
                        : 'cursor-not-allowed border-[#4b4032] bg-[#171319]/95 text-[#7a6e5b]'
                    }`}
                  >
                    <Swords className="h-3.5 w-3.5" />
                    <span className="font-serif-th text-[9.5px] font-black leading-tight">
                      {isPlayerTurn ? 'จบเทิร์น' : 'AI'}
                    </span>
                  </motion.button>
                </div>
              )}
            </div>

            {/* Adaptive Hand Tray: Horizontal Touch Swipe on Mobile | Curved Fan on Desktop */}
            <div
              aria-label="การ์ดบนมือของคุณ"
              className="pointer-events-auto relative mx-auto flex w-full flex-1 flex-col items-center justify-end overflow-visible"
            >
              {/* Floating Synergy & Missing Piece Hint Pill above Hand */}
              <AnimatePresence>
                {activeSynergyHint && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.14 }}
                    className="pointer-events-none mb-2 max-w-[92vw] rounded-full border border-[#e5bd66]/75 bg-[#141019]/95 px-3.5 py-1 text-center text-[11px] font-bold text-[#f7e2a8] shadow-[0_8px_22px_rgba(0,0,0,0.88)] backdrop-blur-sm"
                  >
                    {activeSynergyHint}
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="relative flex w-full items-end justify-start overflow-x-auto pb-1 pt-5 md:justify-center md:overflow-visible md:pt-0 tactical-scroll">
              {handCount === 0 ? (
                <div className="obsidian-panel mx-auto rounded-full px-4 py-1.5 text-xs text-[#b5a485]">
                  ไม่มีการ์ดบนมือ (จั่วเพิ่ม 2 ใบต้นเทิร์นหน้า)
                </div>
              ) : (
                <div className={`flex items-end ${isMobile ? 'gap-2 px-1' : 'justify-center'}`}>
                  {player.hand.map((inst, index) => {
                    const comboEval = handComboMap.get(inst.instanceId);
                    const effectiveCost =
                      comboEval?.effectiveManaCost ??
                      getCardEffectiveManaCost(gameState, 'player', inst.card);
                    const playCheck = canPlayCard(
                      gameState,
                      'player',
                      inst.instanceId,
                      inst.card.isInstant ? undefined : 0
                    );
                    const affordable =
                      isPlayerTurn &&
                      player.mana >= effectiveCost &&
                      (!inst.card.isInstant || playCheck.ok);

                    const isSelected = selectedHandId === inst.instanceId;
                    const isHovered = hoveredHandId === inst.instanceId;
                    const isSynergyPartner = synergyPartners.handInstanceIds.has(inst.instanceId);
                    const isComboReady = isPlayerTurn && Boolean(comboEval?.isReady);
                    const isRareOrFinisher =
                      inst.card.rarity === 'rare' || inst.card.rarity === 'finisher';

                    const mid = (handCount - 1) / 2;
                    const offset = index - mid;
                    const fanRotate = prefersReducedMotion || isMobile ? 0 : offset * 3.0;
                    const fanArchY =
                      prefersReducedMotion || isMobile
                        ? 0
                        : Math.abs(offset) * Math.abs(offset) * 3.0;

                    const cardEl = (
                      <BattleCard
                        card={inst.card}
                        variant="hand"
                        effectiveManaCost={effectiveCost}
                        effectiveAtk={comboEval?.liveAtk}
                        selected={isSelected}
                        affordable={affordable}
                        comboReady={isComboReady}
                        comboReadyBadge={isComboReady ? comboEval?.readyBadge : null}
                        synergyHighlighted={isSynergyPartner}
                        onClick={() => handleSelectHandCard(inst.instanceId)}
                        onInspect={() => setInspectState({ card: inst.card })}
                      />
                    );

                    return (
                      <div
                        key={inst.instanceId}
                        onMouseEnter={() => !isMobile && setHoveredHandId(inst.instanceId)}
                        onMouseLeave={() =>
                          !isMobile &&
                          setHoveredHandId((cur) => (cur === inst.instanceId ? null : cur))
                        }
                        style={{
                          transform: isSelected
                            ? isMobile
                              ? 'translateY(-14px) scale(1.04)'
                              : 'translateY(-34px) scale(1.1) rotate(0deg)'
                            : isHovered && !isMobile
                              ? 'translateY(-24px) scale(1.08) rotate(0deg)'
                              : `translateY(${fanArchY}px) rotate(${fanRotate}deg)`,
                          marginLeft:
                            isMobile || index === 0 ? 0 : handCount >= 6 ? '-18px' : '-8px',
                          zIndex: isSelected ? 40 : isHovered ? 35 : 10 + index,
                        }}
                        className={`relative shrink-0 transition-transform duration-200 ease-out ${
                          isMobile ? 'h-[168px] w-[126px] snap-center' : 'h-[192px] w-[142px]'
                        }`}
                      >
                        {isRareOrFinisher && !isMobile ? (
                          <HoloCard
                            active={isHovered}
                            preset={inst.card.rarity === 'finisher' ? 'gold' : 'cosmos'}
                            foilColor={inst.card.rarity === 'finisher' ? '#f4cd71' : '#a78bfa'}
                            tiltMax={11}
                            glare={0.45}
                            intensity={0.82}
                            hoverScale={1.02}
                            radius={12}
                            className="h-full w-full"
                          >
                            {cardEl}
                          </HoloCard>
                        ) : (
                          cardEl
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              </div>
            </div>

            <div className="hidden w-[100px] shrink-0 xl:block" />
          </div>
        )}
      </div>

      {/* 4. Slide-Over Obsidian Combat Log Drawer */}
      <AnimatePresence>
        {showLogDrawer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowLogDrawer(false)}
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs"
          >
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()}
              className="ml-auto flex h-full w-[88vw] max-w-sm flex-col border-l border-[#c89b3c]/35 bg-[#100e13]"
            >
              <div className="flex items-center justify-between border-b border-[#c89b3c]/25 px-4 py-3">
                <span className="font-display inline-flex items-center gap-2 text-sm font-bold tracking-wider text-[#f2dfae]">
                  <ScrollText className="h-4 w-4 text-[#e5bd66]" /> COMBAT LOG
                </span>
                <button
                  type="button"
                  onClick={() => setShowLogDrawer(false)}
                  aria-label="ปิด Combat Log"
                  className="cursor-pointer rounded-lg border border-[#3a3126] p-1 text-[#c9b99b] hover:border-[#e5bd66]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-3 tactical-scroll">
                {gameState.combatLog.map((entry) => {
                  const badge = LOG_CATEGORY_BADGE[entry.category];
                  return (
                    <div
                      key={entry.id}
                      className="rounded-lg border border-[#c89b3c]/20 bg-[#17141b] p-2.5 text-xs leading-snug"
                    >
                      <div className="mb-1 flex items-center justify-between text-[10px]">
                        <span className={`rounded px-1.5 py-0.5 font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="text-[#8e8068]">
                          T{entry.turn} • {entry.actor === 'player' ? 'คุณ' : 'AI'}
                        </span>
                      </div>
                      <p className="text-[#e6dcc6]">{entry.message}</p>
                    </div>
                  );
                })}
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 5. Victory / Defeat Obsidian Crest Overlay */}
      <AnimatePresence>
        {gameState.phase === 'game_over' && !isDiceActive && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className={`obsidian-panel w-full max-w-md rounded-2xl border-2 p-6 sm:p-7 text-center ${
                gameState.winner === 'player' ? 'border-[#f4cd71]' : 'border-[#f43f5e]'
              }`}
            >
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#e5bd66]/60 bg-[#1b1610]">
                {gameState.winner === 'player' ? (
                  <Trophy className="h-8 w-8 text-[#f4cd71]" />
                ) : (
                  <Swords className="h-8 w-8 text-[#fb7185]" />
                )}
              </div>
              <h2 className="font-display mt-4 text-3xl font-black tracking-wider text-[#faf1da]">
                {gameState.winner === 'player' ? 'VICTORY' : 'DEFEAT'}
              </h2>
              <p className="mt-2 text-sm text-[#d4c7ac]">
                {gameState.winner === 'player'
                  ? `${player.hero.name} พิชิต ${ai.hero.name} ได้สำเร็จในเทิร์นที่ ${gameState.turnNumber}`
                  : `${ai.hero.name} ครองสังเวียนในเทิร์นที่ ${gameState.turnNumber}`}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-[#c89b3c]/25 bg-[#0d0b0f] p-3 text-xs">
                <div>
                  <div className="text-[#9e8f75]">HP ของคุณ</div>
                  <div className="font-display mt-0.5 text-lg font-extrabold text-[#6ee7b7] tabular-nums">
                    {player.hp.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[#9e8f75]">HP ของ AI</div>
                  <div className="font-display mt-0.5 text-lg font-extrabold text-[#fda4af] tabular-nums">
                    {ai.hp.toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={handleRematch}
                  className="brass-button font-serif-th flex-1 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-extrabold"
                >
                  ทอยเต๋าดวลอีกครั้ง
                </button>
                <button
                  type="button"
                  onClick={onExitToHeroSelect}
                  className="obsidian-panel flex-1 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-bold text-[#e5d9bf] hover:border-[#e5bd66]"
                >
                  เปลี่ยนฮีโร่
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 6. 3D Holo Card Inspect Modal */}
      <CardInspectModal
        card={inspectState?.card ?? null}
        boardCard={inspectState?.boardCard}
        effectiveAtk={inspectState?.effectiveAtk}
        effectiveDef={inspectState?.effectiveDef}
        displayedHp={inspectState?.displayedHp}
        onClose={() => setInspectState(null)}
      />

      {/* 7. Guide & Card Codex Modal */}
      <GuideCodexModal open={showGuide} onClose={() => setShowGuide(false)} />

      {/* 8. Player Deck Tracker Modal (sorted by Mana cost, never draw order) */}
      <DeckTrackerModal
        open={showDeckTracker}
        deck={player.deck}
        onClose={() => setShowDeckTracker(false)}
        onInspectCard={(card) => setInspectState({ card })}
      />
    </div>
  );
};
