import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  Flame,
  HelpCircle,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  Sparkles,
  Swords,
} from 'lucide-react';
import type { HeroEquipmentSelection } from '../../data/equipment';
import { AudioControlPopover } from '../ui/AudioControlPopover';
import { sfx } from '../../audio/sfxEngine';
import { soundManager } from '../../utils/soundManager';
import {
  canPlayCard,
  chooseNextAiAction,
  createInitialGameState,
  dispatchAction,
  endTurn,
  executeAiAction,
  getActiveBuffLinks,
  getCardDisplayedHp,
  getCardEffectiveManaCost,
  getCardStatBreakdown,
  getEffectiveAttack,
  getEffectiveDefense,
  getValidAttackTargets,
  hasDefenseGuard,
  SUDDEN_DEATH_DAMAGE,
  SUDDEN_DEATH_TURN,
  type ActiveBuffLink,
  type CombatTarget,
  type ElementalVfxKind,
  type EngineActionResult,
  type EngineEvent,
  type GameAction,
} from '../../engine';
import { PVP_TURN_TIMEOUT_MS } from '../../../shared/protocol/pvp';
import type { PvpClient } from '../../net/pvpClient';
import {
  BattleArena3D,
  getHeroWorldPosition,
  getSlotWorldPosition,
  type ActiveLunge3D,
  type SlotFloatingText,
} from '../../scene/BattleArena3D';
import { ELEMENT_VFX_COLOR, type ArenaImpulseBus, type ArenaVfxItem } from '../../scene/ArenaVfx3D';
import type { DiceRollState } from '../../scene/DiceRoll3D';
import type { EventBanner, GameState, HeroId, PlayerId, SlotIndex } from '../../types/game';
import type { FloatingNumberItem } from '../board/FloatingNumbersOverlay';
import { HeroMedallionHUD } from '../board/HeroMedallionHUD';
import {
  CombatLogDrawer,
  DesktopBoardInspectPanel,
  DiceRollOverlay,
  MatchResultOverlay,
  MobileBoardActionBar,
  Turn1ChecklistCard,
  type BoardCardPreviewInfo,
  type InspectState,
} from '../battle/BattleOverlays';
import { HandDock } from '../battle/HandDock';
import { CardInspectModal } from '../cards/CardInspectModal';
import { DeckTrackerModal } from '../ui/DeckTrackerModal';
import { GuideCodexModal } from '../ui/GuideCodexModal';
import { evaluateHandCardCombo, getSynergyPartners } from '../../utils/comboAssistant';

export interface PvpMatchSession {
  roomCode: string;
  seat: PlayerId;
  initialState: GameState;
  turnDeadlineMs: number;
  opponentHandCount?: number;
  client: PvpClient;
}

interface BattleScreenProps {
  playerHeroId: HeroId;
  aiHeroId: HeroId;
  playerEquipment?: HeroEquipmentSelection;
  playerDeckCardIds?: string[];
  pvpSession?: PvpMatchSession;
  onExitToHeroSelect: () => void;
}

const TURN_TIMER_SECONDS = Math.round(PVP_TURN_TIMEOUT_MS / 1000);

function formatTurnClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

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
  playerDeckCardIds,
  pvpSession,
  onExitToHeroSelect,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isPvp = Boolean(pvpSession);

  // Responsive mobile viewport tracking (covers both portrait <768w and landscape phones <520h)
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 || window.innerHeight < 520 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768 || window.innerHeight < 520);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Pre-match 3D Dice Roll state (skipped in PvP where server rolled starter)
  const [diceState, setDiceState] = useState<DiceRollState | null>(() =>
    pvpSession
      ? null
      : {
          phase: 'ready',
          playerRoll: 1,
          aiRoll: 1,
          rollSeed: 0,
          winner: null,
        }
  );

  const [gameState, setGameState] = useState<GameState>(() =>
    pvpSession
      ? pvpSession.initialState
      : createInitialGameState(
          playerHeroId,
          aiHeroId,
          Math.random,
          'player',
          false,
          playerDeckCardIds
        )
  );
  const [pvpTurnDeadlineMs, setPvpTurnDeadlineMs] = useState<number>(
    () => pvpSession?.turnDeadlineMs ?? 0
  );
  const [pvpSecondsLeft, setPvpSecondsLeft] = useState<number>(TURN_TIMER_SECONDS);
  const [pvpOpponentConnected, setPvpOpponentConnected] = useState<boolean>(true);
  const [pvpOpponentHandCount, setPvpOpponentHandCount] = useState<number>(
    () => pvpSession?.opponentHandCount ?? pvpSession?.initialState.players.ai.hand.length ?? 0
  );
  const [rematchSelfReady, setRematchSelfReady] = useState<boolean>(false);
  const [rematchOpponentReady, setRematchOpponentReady] = useState<boolean>(false);
  const [turnBanner, setTurnBanner] = useState<{
    id: number;
    isSelf: boolean;
    turnNumber: number;
  } | null>(null);
  const [turnPulseKeys, setTurnPulseKeys] = useState<Record<PlayerId, number>>({
    player: 0,
    ai: 0,
  });
  const [attackedSlotsThisTurn, setAttackedSlotsThisTurn] = useState<SlotIndex[]>([]);
  const [recentBuffLinks, setRecentBuffLinks] = useState<ActiveBuffLink[]>([]);
  const prevTurnKeyRef = useRef<string>('');
  const timeoutFiredTurnKeyRef = useRef<string>('');
  const lastTimeoutCheckMsRef = useRef<number>(0);
  const lastTickSecRef = useRef<number>(-1);
  const turnBannerTimerRef = useRef<number | null>(null);
  const buffLinkTimerRef = useRef<number | null>(null);
  const gameStateRef = useRef<GameState>(gameState);
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);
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
          createInitialGameState(
            playerHeroId,
            aiHeroId,
            Math.random,
            winner,
            true,
            playerDeckCardIds
          )
        );
        diceTimerRef.current = window.setTimeout(() => {
          setDiceState(null);
        }, 1750);
      }
    }, 1320);
  }, [playerHeroId, aiHeroId, playerDeckCardIds]);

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
          if (ev.label?.includes('หมดกอง')) {
            flashError(`⚠️ การ์ดหมดกอง! โดนดาเมจทะลุเกราะ ${ev.label}`);
          }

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

          if (ev.vfx === 'frost_prison') {
            sfx.playFreeze();
          }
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
            sfx.playBuffApply();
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
            sfx.playHeroSkill(gameState.players[gameState.activePlayer].hero.element);
          }

          if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
          bannerTimerRef.current = window.setTimeout(() => {
            setActiveBanner((cur) => (cur?.id === ev.banner.id ? null : cur));
          }, 2200);
        }
      }
    },
    [
      flashError,
      gameState.activePlayer,
      gameState.players,
      prefersReducedMotion,
      spawnVfx,
      triggerHeroCastShowcase,
    ]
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
        typeof window !== 'undefined' && window.innerWidth / Math.max(1, window.innerHeight) < 0.92;

      let committed = false;
      const commitImpact = () => {
        if (committed) return;
        committed = true;
        setPendingImpact(false);
        setGameState(nextState);
        dispatchOutcomeOverlays(events, Boolean(spearEv));
      };

      setPendingImpact(true);
      // Beat 1: Immediate launch SFX (ranged/spear vs melee strike)
      if (spearEv) {
        sfx.playHeroSkill(preState.players[spearEv.caster].hero.element);
      } else if (lungeEv && lungeEv.target.kind === 'hero') {
        sfx.playRangedCast();
      } else {
        sfx.playAttackStrike(false);
      }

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
            : preState.players[lungeEv.target.owner].board[lungeEv.target.slotIndex]?.card?.card
                .type === 'defense';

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

  // PvP live WebSocket subscription + 90s turn countdown ticker + Rematch sync
  useEffect(() => {
    if (!pvpSession) return;
    const unsub = pvpSession.client.subscribe((msg) => {
      if (msg.type === 'STATE_SYNC') {
        const wasGameOver = gameStateRef.current.phase === 'game_over';
        setPvpTurnDeadlineMs(msg.turnDeadlineMs);
        setPvpOpponentConnected(msg.opponentConnected);
        setPvpOpponentHandCount(msg.opponentHandCount ?? msg.state.players.ai.hand.length);
        if (wasGameOver && msg.state.phase === 'playing') {
          setRematchSelfReady(false);
          setRematchOpponentReady(false);
          setAttackedSlotsThisTurn([]);
          setActiveBanner(null);
          setHeroFloats({ player: [], ai: [] });
          setSlotFloats({});
          clearSelection();
        }
        commitWithTwoBeatSync(gameStateRef.current, msg.state, msg.events);
      } else if (msg.type === 'REMATCH_STATUS') {
        setRematchSelfReady(msg.selfReady);
        setRematchOpponentReady(msg.opponentReady);
      } else if (msg.type === 'OPPONENT_STATUS') {
        setPvpOpponentConnected(msg.connected);
        if (!msg.connected) {
          flashError('คู่ต่อสู้หลุดการเชื่อมต่อ — รอ Reconnect ภายใน 30 วิ...');
        }
      } else if (msg.type === 'ERROR') {
        flashError(msg.message);
      }
    });
    return unsub;
  }, [pvpSession, commitWithTwoBeatSync, flashError, clearSelection]);

  // Turn Banner (~1.2s) + Hero Turn Start Pose + reset per-turn trackers
  useEffect(() => {
    if (isDiceActive || gameState.phase !== 'playing') return;
    const turnKey = `${gameState.turnNumber}:${gameState.activePlayer}`;
    if (prevTurnKeyRef.current === turnKey) return;
    prevTurnKeyRef.current = turnKey;

    const isSelf = gameState.activePlayer === 'player';
    setAttackedSlotsThisTurn([]);
    setTurnPulseKeys((prev) => ({
      ...prev,
      [gameState.activePlayer]: prev[gameState.activePlayer] + 1,
    }));
    sfx.playTurnStart(isSelf);
    if (isSelf) {
      window.setTimeout(() => sfx.playCardDraw(), 240);
    }

    uiSeq += 1;
    setTurnBanner({ id: uiSeq, isSelf, turnNumber: gameState.turnNumber });
    if (turnBannerTimerRef.current) window.clearTimeout(turnBannerTimerRef.current);
    turnBannerTimerRef.current = window.setTimeout(() => setTurnBanner(null), 1250);

    // For vs AI mode, reset local 90s visual clock on each new turn
    if (!isPvp) {
      setPvpTurnDeadlineMs(Date.now() + PVP_TURN_TIMEOUT_MS);
    }
  }, [isDiceActive, gameState.phase, gameState.turnNumber, gameState.activePlayer, isPvp]);

  // 90s Turn Timer + <=10s audible tick + auto-end turn at 0:00 (AI & PvP TIMEOUT_CHECK)
  useEffect(() => {
    if (isDiceActive || gameState.phase !== 'playing' || !pvpTurnDeadlineMs) return;
    const turnKey = `${gameState.turnNumber}:${gameState.activePlayer}`;
    const tick = () => {
      const left = Math.max(0, Math.ceil((pvpTurnDeadlineMs - Date.now()) / 1000));
      setPvpSecondsLeft(left);
      if (
        left > 0 &&
        left <= 10 &&
        gameState.activePlayer === 'player' &&
        lastTickSecRef.current !== left
      ) {
        lastTickSecRef.current = left;
        sfx.playTimerTick();
      } else if (left > 10) {
        lastTickSecRef.current = -1;
      }

      if (left === 0) {
        if (!isPvp && gameState.activePlayer === 'player') {
          if (timeoutFiredTurnKeyRef.current !== turnKey) {
            timeoutFiredTurnKeyRef.current = turnKey;
            clearSelection();
            sfx.playEndTurn();
            flashError('หมดเวลาเทิร์น — สลับฝั่งอัตโนมัติ');
            const res = dispatchAction(gameStateRef.current, 'player', { type: 'END_TURN' });
            if (res.ok) {
              commitWithTwoBeatSync(gameStateRef.current, res.state, res.events);
            }
          }
        } else if (isPvp && pvpSession) {
          const now = Date.now();
          if (timeoutFiredTurnKeyRef.current !== turnKey) {
            timeoutFiredTurnKeyRef.current = turnKey;
            clearSelection();
            flashError('หมดเวลาเทิร์น — สลับฝั่งอัตโนมัติ');
            pvpSession.client.sendTimeoutCheck();
            lastTimeoutCheckMsRef.current = now;
          } else if (now - lastTimeoutCheckMsRef.current >= 2000) {
            // Re-ping server if clock is still at 0:00 so it never stalls
            pvpSession.client.sendTimeoutCheck();
            lastTimeoutCheckMsRef.current = now;
          }
        }
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [
    isDiceActive,
    isPvp,
    pvpSession,
    gameState.phase,
    gameState.turnNumber,
    gameState.activePlayer,
    pvpTurnDeadlineMs,
    clearSelection,
    flashError,
    commitWithTwoBeatSync,
  ]);

  // Paced AI turn runner (disabled in PvP mode)
  useEffect(() => {
    if (
      isPvp ||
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
  }, [isPvp, isDiceActive, pendingImpact, gameState, commitWithTwoBeatSync]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
      if (diceTimerRef.current) window.clearTimeout(diceTimerRef.current);
      if (castTimerRef.current) window.clearTimeout(castTimerRef.current);
      if (hoverCloseTimerRef.current) window.clearTimeout(hoverCloseTimerRef.current);
      if (turnBannerTimerRef.current) window.clearTimeout(turnBannerTimerRef.current);
      if (buffLinkTimerRef.current) window.clearTimeout(buffLinkTimerRef.current);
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
    ? (handComboMap.get(activeSynergySource.instanceId)?.synergyHint ?? null)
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
  }, [
    isPlayerTurn,
    selectedAttackerSlot,
    skillTargeting,
    gameState,
    player.hero.activeTargetType,
    ai.board,
  ]);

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

  const sendOrApplyPlayerAction = useCallback(
    (action: GameAction): boolean => {
      if (pvpSession) {
        pvpSession.client.sendAction(action);
        return true;
      }
      return applyEngineResult(dispatchAction(gameState, 'player', action));
    },
    [pvpSession, applyEngineResult, gameState]
  );

  const handleCastInstantCard = () => {
    if (!selectedHandInst) return;
    if (
      sendOrApplyPlayerAction({
        type: 'PLAY_CARD',
        handInstanceId: selectedHandInst.instanceId,
      })
    ) {
      if (gameState.turnNumber === 1) {
        setTurn1PlayedCard(true);
        setTurn1Attacked(true);
      }
      clearSelection();
    }
  };

  const handlePlaceOnSlot = (slotIndex: SlotIndex) => {
    if (!selectedHandInst || !isPlayerTurn) return;
    const placedCard = selectedHandInst.card;
    if (
      sendOrApplyPlayerAction({
        type: 'PLAY_CARD',
        handInstanceId: selectedHandInst.instanceId,
        slotIndex,
      })
    ) {
      soundManager.play('card_play', 0.85, () => sfx.playCardSlam(false));
      if (gameState.turnNumber === 1) setTurn1PlayedCard(true);
      // Show 3D Buff Link Beams & floating +ATK/+DEF numbers briefly when playing a buff/linked-shield card
      if (
        placedCard.type === 'buff' ||
        placedCard.comboEffect?.kind === 'adjacent_def_buff'
      ) {
        sfx.playBuffApply();
        const nextState = gameStateRef.current;
        const links = getActiveBuffLinks(nextState, 'player').filter(
          (l) => l.fromSlot === slotIndex
        );
        if (links.length > 0) {
          setRecentBuffLinks(links);
          if (buffLinkTimerRef.current) window.clearTimeout(buffLinkTimerRef.current);
          buffLinkTimerRef.current = window.setTimeout(() => setRecentBuffLinks([]), 1500);
          for (const link of links) {
            uiSeq += 1;
            const fid = `buff_flt_${uiSeq}`;
            const key = `player_${link.toSlot}`;
            setSlotFloats((prev) => ({
              ...prev,
              [key]: [
                ...(prev[key] ?? []),
                { id: fid, label: link.label, tone: link.kind === 'def' ? 'shield' : 'heal' },
              ],
            }));
            window.setTimeout(() => {
              setSlotFloats((prev) => ({
                ...prev,
                [key]: (prev[key] ?? []).filter((f) => f.id !== fid),
              }));
            }, 1050);
          }
        }
      }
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
      if (sendOrApplyPlayerAction({ type: 'USE_SKILL', target })) {
        if (gameState.turnNumber === 1) setTurn1Attacked(true);
        clearSelection();
      }
      return;
    }
    if (selectedAttackerSlot !== null) {
      const attackerSlot = selectedAttackerSlot;
      if (
        sendOrApplyPlayerAction({
          type: 'ATTACK',
          attackerSlot,
          target,
        })
      ) {
        setAttackedSlotsThisTurn((prev) =>
          prev.includes(attackerSlot) ? prev : [...prev, attackerSlot]
        );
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
      sendOrApplyPlayerAction({ type: 'USE_SKILL' });
      return;
    }
    if (targetType === 'enemy_attack_card_optional') {
      const hasEnemyAtk = ai.board.some((s) => s.card?.card.type === 'attack');
      if (!hasEnemyAtk) {
        sendOrApplyPlayerAction({ type: 'USE_SKILL' });
        return;
      }
      setSkillTargeting(true);
      return;
    }
    if (targetType === 'enemy_buff_card_optional') {
      const hasEnemyBuff = ai.board.some((s) => s.card?.card.type === 'buff');
      if (!hasEnemyBuff) {
        sendOrApplyPlayerAction({ type: 'USE_SKILL' });
        return;
      }
      setSkillTargeting(true);
      return;
    }
    setSkillTargeting(true);
  };

  const handleSacrificeSlot = (slotIndex: SlotIndex) => {
    if (!isPlayerTurn) return;
    if (sendOrApplyPlayerAction({ type: 'DISCARD_SLOT', slotIndex })) {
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
    sendOrApplyPlayerAction({ type: 'END_TURN' });
  };

  const handleRematch = () => {
    clearSelection();
    sfx.playEndTurn();
    if (isPvp && pvpSession) {
      setRematchSelfReady(true);
      pvpSession.client.requestRematch();
      return;
    }
    setActiveBanner(null);
    setHeroFloats({ player: [], ai: [] });
    setSlotFloats({});
    setHoveredBoardInfo(null);
    setPinnedBoardInfo(null);
    setAttackedSlotsThisTurn([]);
    setTurn1ChecklistDismissed(false);
    setTurn1PlayedCard(false);
    setTurn1Attacked(false);
    setTurn1Ended(false);
    prevTurnKeyRef.current = '';
    setDiceState({
      phase: 'ready',
      playerRoll: 1,
      aiRoll: 1,
      rollSeed: 0,
      winner: null,
    });
  };

  const opponentLabel = isPvp ? 'คู่ต่อสู้' : 'AI';

  const activePrompt = useMemo(() => {
    if (isDiceActive) return null;
    if (statusError) return { text: statusError, isError: true };
    if (gameState.phase === 'game_over') return null;
    if (!isPlayerTurn) {
      return { text: `เทิร์นของ ${ai.hero.name} — กำลังเคลื่อนไหว...`, isError: false };
    }
    if (skillTargeting) {
      if (player.hero.id === 'ignis') {
        return { text: `เลือกการ์ดหรือฮีโร่${opponentLabel} เพื่อยิงหอกเพลิง 300 DMG`, isError: false };
      }
      if (player.hero.id === 'marina') {
        return { text: `เลือกการ์ดโจมตีของ${opponentLabel} เพื่อแช่แข็ง (+100 HP)`, isError: false };
      }
      if (player.hero.id === 'umbra') {
        return { text: `เลือกการ์ดบัฟของ${opponentLabel} เพื่อทำลายด้วยโซ่เงา`, isError: false };
      }
    }
    if (selectedAttackerSlot !== null) {
      return {
        text: aiHasGuard
          ? 'ศัตรูมีการ์ดป้องกัน (GUARD) — ต้องตีเกราะให้แตกก่อนถึงจะตีฮีโร่ได้'
          : !canTargetEnemyHero
            ? 'ต้องกำจัดการ์ดโจมตีบนสนามศัตรูก่อน จึงจะโจมตีฮีโร่โดยตรงได้'
            : `คลิกเป้าหมายสีแดงบนสนาม (การ์ดหรือฮีโร่ของ${opponentLabel}) เพื่อโจมตี`,
        isError: false,
      };
    }
    if (selectedHandInst) {
      return {
        text: selectedHandInst.card.isInstant
          ? `กดปุ่ม "ระเบิดเกราะ" ด้านขวาล่างเพื่อยิงดาเมจรวมใส่ฮีโร่${opponentLabel}`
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
    canTargetEnemyHero,
    selectedHandInst,
    opponentLabel,
  ]);

  const showTurn1Checklist =
    gameState.turnNumber === 1 &&
    !isDiceActive &&
    !turn1ChecklistDismissed &&
    gameState.phase === 'playing' &&
    !(turn1PlayedCard && turn1Attacked && turn1Ended);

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
      statBreakdown: getCardStatBreakdown(gameState, raw.owner, raw.slotIndex),
      isPinned: pinnedBoardInfo !== null,
    };
  }, [pinnedBoardInfo, hoveredBoardInfo, gameState]);

  // Active 3D Buff Link Beams: hidden while targeting an attack/skill; otherwise shown on 1.5s play flash or inspect/hover
  const visibleBuffLinks = useMemo(() => {
    if (selectedAttackerSlot !== null || skillTargeting) return [];
    const focus = pinnedBoardInfo ?? hoveredBoardInfo ?? mobileBoardCardInfo;
    if (!focus) return recentBuffLinks;
    const allForOwner = getActiveBuffLinks(gameState, focus.owner);
    const matched = allForOwner.filter(
      (l) => l.fromSlot === focus.slotIndex || l.toSlot === focus.slotIndex
    );
    return matched.length > 0 ? matched : recentBuffLinks;
  }, [
    selectedAttackerSlot,
    skillTargeting,
    gameState,
    pinnedBoardInfo,
    hoveredBoardInfo,
    mobileBoardCardInfo,
    recentBuffLinks,
  ]);

  // Dynamic 1-line Action Guide above HandDock
  const handActionGuide = useMemo(() => {
    if (isDiceActive || gameState.phase !== 'playing') return null;
    if (!isPlayerTurn) return `รอ${opponentLabel}จบเทิร์น...`;
    const hasEmpty = player.board.some((s) => s.card === null);
    const canAfford = player.hand.some((inst) => {
      const cost = getCardEffectiveManaCost(gameState, 'player', inst.card);
      return (
        player.mana >= cost &&
        (inst.card.isInstant ? canPlayCard(gameState, 'player', inst.instanceId).ok : hasEmpty)
      );
    });
    const hasAttacker = player.board.some(
      (s) => s.card?.card.type === 'attack' && s.card.canAttack && s.card.frozenTurns === 0
    );
    const step1 = canAfford ? '▶ ลงการ์ด' : '✓ ลงการ์ด';
    const step2 = hasAttacker ? '▶ สั่งโจมตี' : 'สั่งโจมตี';
    const step3 = !canAfford && !hasAttacker ? '▶ จบเทิร์น' : 'จบเทิร์น';
    return `${step1} → ${step2} → ${step3}`;
  }, [isDiceActive, gameState, isPlayerTurn, opponentLabel, player.board, player.hand, player.mana]);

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
        attackedSlotsThisTurn={attackedSlotsThisTurn}
        activeBuffLinks={visibleBuffLinks}
        validEnemyTargetSlots={validEnemySlots}
        canTargetEnemyHero={canTargetEnemyHero}
        castingHero={castingHero}
        turnPulseKeys={turnPulseKeys}
        activeLunge={activeLunge}
        impulseBus={impulseBusRef}
        vfxItems={vfxItems}
        slotFloatingNumbers={slotFloats}
        heroFloatingNumbers={heroFloats}
        diceState={diceState}
        isMobile={isMobile}
        onSelectEmptyPlayerSlot={handlePlaceOnSlot}
        onSelectPlayerBoardCard={handleSelectPlayerAttacker}
        onBlockedCardClick={flashError}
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

      {/* 2. Pre-Match 3D Dice Roll Overlay */}
      <DiceRollOverlay diceState={diceState} onRoll={runDiceRoll} />

      {/* 3. Full-Bleed Adaptive Diegetic HUD Layer */}
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2 sm:p-4">
        {/* TOP ROW: AI Hero Medallion (Left) + Subtle Utility Controls (Right) */}
        <div className="flex items-start justify-between gap-2">
          <HeroMedallionHUD
            player={ai}
            isSelf={false}
            opponentLabel={isPvp ? 'คู่ต่อสู้' : 'AI'}
            opponentHandCount={isPvp ? pvpOpponentHandCount : ai.hand.length}
            compact={isMobile}
            isActiveTurn={
              !isDiceActive && gameState.activePlayer === 'ai' && gameState.phase === 'playing'
            }
            isTargetable={canTargetEnemyHero}
            isGuarded={aiHasGuard}
            onClickTarget={() => handleTargetEnemy({ kind: 'hero' })}
          />

          <div className="pointer-events-auto flex min-w-0 flex-wrap items-center justify-end gap-1 sm:gap-1.5">
            {isPvp && pvpSession && (
              <span className="obsidian-panel font-display whitespace-nowrap rounded-full border-[#38bdf8]/60 px-2.5 py-1 text-[11px] font-bold tracking-wider text-[#bae6fd]">
                ห้อง {pvpSession.roomCode}
                {!pvpOpponentConnected ? ' (รอเพื่อน)' : ''}
              </span>
            )}
            {!isDiceActive && !isMobile && (
              <span
                className={`obsidian-panel font-display whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold tracking-wider ${
                  isPlayerTurn
                    ? 'text-[#f4d27d] border-[#e5bd66]/70'
                    : 'text-[#fda4af] border-[#f43f5e]/60'
                }`}
              >
                T{gameState.turnNumber} • {isPlayerTurn ? 'YOUR TURN' : isPvp ? 'OPPONENT' : 'AI'}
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

            <AudioControlPopover compact />

            {!isPvp && (
              <button
                type="button"
                onClick={handleRematch}
                title="เริ่มเกมใหม่"
                className="obsidian-panel flex h-7 w-7 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-full text-[#d8c7a3] hover:border-[#f4d27d]"
              >
                <RotateCcw className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </button>
            )}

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

        {/* PROMINENT 1:30 (90s) TURN TIMER + REAL-TIME PROGRESS BAR + SUDDEN DEATH BADGE */}
        {!isDiceActive && gameState.phase === 'playing' && pvpTurnDeadlineMs > 0 && (
          <div className="pointer-events-none fixed left-1/2 top-2 z-30 flex -translate-x-1/2 flex-col items-center gap-1">
            <div
              className={`flex flex-col items-center rounded-xl border px-3 py-1 shadow-xl backdrop-blur-md transition-colors ${
                pvpSecondsLeft <= 15
                  ? 'animate-pulse border-rose-500 bg-[#3a0a12]/95 text-rose-200 shadow-[0_0_24px_rgba(244,63,94,0.65)]'
                  : 'border-[#c89b3c]/60 bg-[#120f15]/90 text-[#f5e3b3]'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold tracking-wider uppercase opacity-80">
                  {isPlayerTurn ? 'เวลาเทิร์นคุณ' : `เวลา${opponentLabel}`}
                </span>
                <span
                  className={`font-display font-black tabular-nums leading-none ${
                    pvpSecondsLeft <= 10 ? 'text-xl sm:text-2xl text-rose-300' : 'text-sm sm:text-base'
                  }`}
                >
                  {formatTurnClock(pvpSecondsLeft)}
                </span>
              </div>
              <div className="mt-1 h-1.5 w-28 sm:w-36 overflow-hidden rounded-full bg-black/60">
                <div
                  className={`h-full transition-all duration-300 ${
                    pvpSecondsLeft <= 15 ? 'bg-rose-500' : 'bg-[#e5bd66]'
                  }`}
                  style={{
                    width: `${Math.max(0, Math.min(100, (pvpSecondsLeft / TURN_TIMER_SECONDS) * 100))}%`,
                  }}
                />
              </div>
            </div>
            {gameState.turnNumber >= SUDDEN_DEATH_TURN && (
              <div className="animate-pulse rounded-full border border-rose-500/80 bg-[#3b0a12]/95 px-3 py-0.5 text-[10.5px] font-extrabold text-rose-200 shadow-[0_0_16px_rgba(244,63,94,0.6)] whitespace-nowrap">
                🔥 SUDDEN DEATH — เผา HP ทะลุเกราะ {SUDDEN_DEATH_DAMAGE}/เทิร์น!
              </div>
            )}
          </div>
        )}

        {/* DRAMATIC CENTER TURN BANNER (~1.2s) + GOLD EDGE FLASH ON PLAYER TURN */}
        <AnimatePresence>
          {turnBanner && (
            <>
              {turnBanner.isSelf && (
                <motion.div
                  key={`edge_${turnBanner.id}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 0.85, 0] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1.15 }}
                  className="pointer-events-none fixed inset-0 z-40 border-[6px] border-[#f4cd71]/80 shadow-[inset_0_0_70px_rgba(244,205,113,0.45)]"
                />
              )}
              <motion.div
                key={`turn_${turnBanner.id}`}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.82 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 1.06 }}
                transition={{ duration: 0.25 }}
                className={`pointer-events-none fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 px-7 py-3.5 text-center shadow-[0_20px_60px_rgba(0,0,0,0.9)] backdrop-blur-md ${
                  turnBanner.isSelf
                    ? 'border-[#f4cd71] bg-gradient-to-b from-[#332309]/95 to-[#171005]/95 text-[#fef08a]'
                    : 'border-[#38bdf8] bg-gradient-to-b from-[#2b0c15]/95 to-[#0d1829]/95 text-[#e0f2fe]'
                }`}
              >
                <div className="font-display text-xs font-bold tracking-[0.22em] opacity-85">
                  TURN {turnBanner.turnNumber}
                </div>
                <div className="font-serif-th mt-0.5 whitespace-nowrap text-xl sm:text-3xl font-black tracking-wide">
                  {turnBanner.isSelf ? 'เทิร์นของคุณ! (YOUR TURN)' : 'เทิร์นคู่ต่อสู้ (ENEMY TURN)'}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* CONTEXTUAL FLOATING TACTICAL PROMPT */}
        <AnimatePresence>
          {activePrompt && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className={`pointer-events-none fixed left-1/2 top-[88px] md:top-16 z-30 flex max-w-[92vw] -translate-x-1/2 items-center gap-1.5 rounded-full border px-3.5 py-1 text-[11px] sm:text-xs font-semibold shadow-xl backdrop-blur-sm ${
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

        {/* TURN-1 QUICK TIP CHECKLIST */}
        <Turn1ChecklistCard
          show={showTurn1Checklist}
          playedCard={turn1PlayedCard}
          attacked={turn1Attacked}
          ended={turn1Ended}
          onDismiss={() => setTurn1ChecklistDismissed(true)}
        />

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

        {/* DESKTOP RIGHT-SIDE CARD INSPECT PANEL */}
        <DesktopBoardInspectPanel
          panel={activeInspectPanel}
          visible={!isMobile && !isDiceActive}
          isPlayerTurn={isPlayerTurn}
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
          onTogglePin={() => {
            if (!activeInspectPanel) return;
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
            );
          }}
          onZoom={setInspectState}
          onClose={() => {
            pointerInsideInspectRef.current = false;
            setPinnedBoardInfo(null);
            setHoveredBoardInfo(null);
          }}
          onSacrifice={handleSacrificeSlot}
        />

        {/* MOBILE TOUCH BOARD CARD ACTION BAR */}
        <MobileBoardActionBar
          info={mobileBoardCardInfo}
          visible={isMobile && !isDiceActive}
          isPlayerTurn={isPlayerTurn}
          onZoom={setInspectState}
          onSacrifice={handleSacrificeSlot}
          onClose={() => setMobileBoardCardInfo(null)}
        />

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
              whileTap={
                isPlayerTurn && !prefersReducedMotion ? { scale: 0.94, rotate: 8 } : undefined
              }
              className={`relative flex h-[84px] w-[84px] flex-col items-center justify-center rounded-full border-[3px] text-center shadow-[0_14px_30px_rgba(0,0,0,0.85)] transition-all ${
                isPlayerTurn
                  ? 'brass-button cursor-pointer border-[#fae09e]'
                  : 'cursor-not-allowed border-[#4b4032] bg-[#171319]/95 text-[#7a6e5b]'
              }`}
            >
              <Swords className="h-5 w-5" />
              <span className="font-serif-th mt-0.5 text-xs font-black leading-tight">
                {isPlayerTurn ? 'จบเทิร์น' : isPvp ? 'ตาอีกฝั่ง' : 'ตา AI'}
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
                      {isPlayerTurn ? 'จบเทิร์น' : isPvp ? 'คู่ต่อสู้' : 'AI'}
                    </span>
                  </motion.button>
                </div>
              )}
            </div>

            {/* Adaptive Hand Tray + Dynamic 1-Line Action Guide */}
            <div className="flex min-w-0 flex-1 flex-col items-center">
              {handActionGuide && (
                <div className="pointer-events-none mb-1 rounded-full border border-[#c89b3c]/40 bg-[#120f15]/85 px-3 py-0.5 text-[10.5px] sm:text-xs font-bold text-[#f2dfae] shadow">
                  {handActionGuide}
                </div>
              )}
              <HandDock
                gameState={gameState}
                isPlayerTurn={isPlayerTurn}
                isMobile={isMobile}
                prefersReducedMotion={Boolean(prefersReducedMotion)}
                selectedHandId={selectedHandId}
                hoveredHandId={hoveredHandId}
                synergyHandIds={synergyPartners.handInstanceIds}
                handComboMap={handComboMap}
                activeSynergyHint={activeSynergyHint}
                onSelectCard={handleSelectHandCard}
                onHoverCard={(id) =>
                  setHoveredHandId((cur) => (id === null ? (cur ? null : cur) : id))
                }
                onInspectCard={(card) => setInspectState({ card })}
              />
            </div>

            <div className="hidden w-[100px] shrink-0 xl:block" />
          </div>
        )}
      </div>

      {/* 4. Slide-Over Obsidian Combat Log Drawer */}
      <CombatLogDrawer
        open={showLogDrawer}
        entries={gameState.combatLog}
        opponentLabel={opponentLabel}
        onClose={() => setShowLogDrawer(false)}
      />

      {/* 5. Victory / Defeat Obsidian Crest Overlay */}
      <MatchResultOverlay
        gameState={gameState}
        visible={gameState.phase === 'game_over' && !isDiceActive}
        prefersReducedMotion={Boolean(prefersReducedMotion)}
        opponentLabel={opponentLabel}
        isPvp={isPvp}
        rematchSelfReady={rematchSelfReady}
        rematchOpponentReady={rematchOpponentReady}
        onRematch={handleRematch}
        onExit={onExitToHeroSelect}
      />

      {/* 6. 3D Holo Card Inspect Modal */}
      <CardInspectModal
        card={inspectState?.card ?? null}
        boardCard={inspectState?.boardCard}
        effectiveAtk={inspectState?.effectiveAtk}
        effectiveDef={inspectState?.effectiveDef}
        displayedHp={inspectState?.displayedHp}
        statBreakdown={inspectState?.statBreakdown}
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
