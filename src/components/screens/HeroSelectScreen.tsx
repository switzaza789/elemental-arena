import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  HelpCircle,
  Layers,
  RefreshCw,
  Share2,
  Shield,
  Sparkles,
  Swords,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AudioControlPopover } from '../ui/AudioControlPopover';
import { DeckBuilderModal } from '../ui/DeckBuilderModal';
import { GuideCodexModal } from '../ui/GuideCodexModal';
import { sfx } from '../../audio/sfxEngine';
import {
  getActiveDeckSlot,
  loadDeckStore,
  saveDeckStore,
  type DeckStoreState,
} from '../../utils/deckStorage';
import {
  buildInviteUrl,
  copyTextWithFallback,
  formatPvpErrorThai,
  parseRoomCodeInput,
  readRoomCodeFromSearch,
} from '../../utils/pvpInvite';
import { PvpClient } from '../../net/pvpClient';
import type { PvpMatchSession } from './BattleScreen';
import { DEFAULT_HERO_EQUIPMENT, type HeroEquipmentSelection } from '../../data/equipment';
import { HEROES } from '../../data/heroes';
import { SanctuaryHeroScene } from '../../scene/SanctuaryHeroScene';
import type { Hero, HeroId } from '../../types/game';
import { ElementSigil } from '../ui/ElementSigil';
import { HoloCard, type HoloPreset } from '../ui/HoloCard';

interface HeroSelectScreenProps {
  onStartGame: (
    playerHeroId: HeroId,
    aiHeroId: HeroId,
    playerEquipment: HeroEquipmentSelection,
    playerDeckCardIds?: string[]
  ) => void;
  onStartPvp?: (
    session: PvpMatchSession,
    playerEquipment: HeroEquipmentSelection,
    playerDeckCardIds?: string[]
  ) => void;
}

const HERO_HOLO_PRESET: Record<HeroId, HoloPreset> = {
  ignis: 'bursts',
  marina: 'shards',
  terra: 'gold',
  aero: 'rainbow',
  umbra: 'cosmos',
};

export const HeroSelectScreen: React.FC<HeroSelectScreenProps> = ({ onStartGame, onStartPvp }) => {
  const [selectedHeroId, setSelectedHeroId] = useState<HeroId>('ignis');
  const [aiHeroChoice, setAiHeroChoice] = useState<HeroId | 'random'>('random');
  const [invitedRoomCode, setInvitedRoomCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return readRoomCodeFromSearch(window.location.search);
  });
  const [playMode, setPlayMode] = useState<'ai' | 'pvp'>(() => {
    if (typeof window === 'undefined') return 'ai';
    return readRoomCodeFromSearch(window.location.search) ? 'pvp' : 'ai';
  });
  const [roomCodeInput, setRoomCodeInput] = useState(() => {
    if (typeof window === 'undefined') return '';
    return readRoomCodeFromSearch(window.location.search) ?? '';
  });
  const [waitingRoomCode, setWaitingRoomCode] = useState<string | null>(null);
  const [waitingReconnecting, setWaitingReconnecting] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [pvpError, setPvpError] = useState<string | null>(null);
  const [lastPvpAction, setLastPvpAction] = useState<'create' | 'join'>('create');
  const [pvpBusy, setPvpBusy] = useState(false);
  const pvpClientRef = useRef<PvpClient | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const equipmentRef = useRef<HeroEquipmentSelection>(DEFAULT_HERO_EQUIPMENT.ignis);
  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const [tapPulse, setTapPulse] = useState(true);
  const [showGuide, setShowGuide] = useState(false);
  const [showDeckBuilder, setShowDeckBuilder] = useState(false);
  const [deckStore, setDeckStore] = useState<DeckStoreState>(() => loadDeckStore());
  const activeDeckSlot = getActiveDeckSlot(deckStore);
  const deckCardIdsRef = useRef<string[]>(activeDeckSlot.cardIds);

  useEffect(() => {
    deckCardIdsRef.current = activeDeckSlot.cardIds;
  }, [activeDeckSlot.cardIds]);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const selectedHero: Hero = HEROES.find((h) => h.id === selectedHeroId) ?? HEROES[0];
  const activeEquipment = DEFAULT_HERO_EQUIPMENT[selectedHeroId];

  useEffect(() => {
    equipmentRef.current = activeEquipment;
  }, [activeEquipment]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      // Do not close client if handed off to BattleScreen; only close if still waiting in lobby
      if (waitingRoomCode && pvpClientRef.current) {
        pvpClientRef.current.close();
        pvpClientRef.current = null;
      }
    };
  }, [waitingRoomCode]);

  // Recover waiting-room WebSocket if host switches to LINE/Messenger to share and returns
  useEffect(() => {
    if (!waitingRoomCode || typeof document === 'undefined') return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const client = pvpClientRef.current;
      if (!client || client.isConnected()) return;
      const session = client.getSession();
      if (!session) return;
      setWaitingReconnecting(true);
      client.reconnect(session.roomCode, session.sessionToken).catch((err: unknown) => {
        setWaitingReconnecting(false);
        setWaitingRoomCode(null);
        setPvpError(
          formatPvpErrorThai(err instanceof Error ? err.message : 'ห้องหมดอายุแล้ว')
        );
      });
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [waitingRoomCode]);

  const clearRoomQueryParam = () => {
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  const getInviteUrl = (code: string): string => {
    if (typeof window === 'undefined') return '';
    return buildInviteUrl(window.location.origin, code);
  };

  const handleCopyInviteLink = () => {
    if (!waitingRoomCode) return;
    const url = getInviteUrl(waitingRoomCode);
    void copyTextWithFallback(url).then((ok) => {
      if (!ok) return;
      setCopiedInvite(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedInvite(false), 2000);
    });
  };

  const handleShareInviteLink = () => {
    if (!waitingRoomCode) return;
    const url = getInviteUrl(waitingRoomCode);
    if (canWebShare) {
      navigator
        .share({
          title: 'Elemental Arena 1v1',
          text: 'มาดวลการ์ดกัน! กดลิงก์นี้เข้าห้องได้เลย',
          url,
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          handleCopyInviteLink();
        });
    } else {
      handleCopyInviteLink();
    }
  };

  const handleDismissInvite = () => {
    setInvitedRoomCode(null);
    setRoomCodeInput('');
    setPvpError(null);
    clearRoomQueryParam();
  };

  const cancelPvpWaiting = () => {
    pvpClientRef.current?.close();
    pvpClientRef.current = null;
    setWaitingRoomCode(null);
    setWaitingReconnecting(false);
    setCopiedInvite(false);
    setPvpBusy(false);
    setPvpError(null);
  };

  const startPvpClient = (action: 'create' | 'join', overrideCode?: string) => {
    if (!onStartPvp) return;
    const targetCode = parseRoomCodeInput(overrideCode ?? roomCodeInput);
    if (action === 'join' && targetCode.length < 4) {
      setPvpError('กรุณากรอกรหัสห้องให้ครบอย่างน้อย 4 ตัวอักษร');
      return;
    }
    setLastPvpAction(action);
    setPvpError(null);
    setPvpBusy(true);
    setWaitingReconnecting(false);
    pvpClientRef.current?.close();
    const client = new PvpClient();
    pvpClientRef.current = client;

    client.setStatusListener((status) => {
      if (status === 'reconnecting') {
        setWaitingReconnecting(true);
      } else if (status === 'connected') {
        setWaitingReconnecting(false);
      }
    });

    client.subscribe((msg) => {
      if (msg.type === 'ROOM_CREATED') {
        setWaitingRoomCode(msg.roomCode);
        setWaitingReconnecting(false);
        setPvpBusy(false);
      } else if (msg.type === 'ERROR') {
        setPvpError(formatPvpErrorThai(msg.message));
        setPvpBusy(false);
        setWaitingReconnecting(false);
        setWaitingRoomCode(null);
      } else if (msg.type === 'STATE_SYNC') {
        const handedClient = pvpClientRef.current;
        pvpClientRef.current = null;
        setWaitingRoomCode(null);
        setWaitingReconnecting(false);
        setInvitedRoomCode(null);
        setPvpBusy(false);
        clearRoomQueryParam();
        if (handedClient) {
          onStartPvp(
            {
              roomCode: msg.roomCode,
              seat: msg.seat,
              initialState: msg.state,
              turnDeadlineMs: msg.turnDeadlineMs,
              opponentHandCount: msg.opponentHandCount,
              client: handedClient,
            },
            equipmentRef.current,
            deckCardIdsRef.current
          );
        }
      }
    });

    const promise =
      action === 'create'
        ? client.createRoom(selectedHeroId, deckCardIdsRef.current)
        : client.joinRoom(targetCode, selectedHeroId, deckCardIdsRef.current);

    promise.catch((err: unknown) => {
      setPvpError(
        formatPvpErrorThai(err instanceof Error ? err.message : 'เชื่อมต่อเซิร์ฟเวอร์ PvP ไม่สำเร็จ')
      );
      setPvpBusy(false);
      setWaitingReconnecting(false);
      client.close();
      pvpClientRef.current = null;
    });
  };

  useEffect(() => {
    if (!tapPulse) return;
    const t = window.setTimeout(() => setTapPulse(false), 2400);
    return () => window.clearTimeout(t);
  }, [tapPulse, selectedHeroId]);

  const handleSelectHero = (id: HeroId) => {
    setSelectedHeroId(id);
    setTapPulse(true);
    const hero = HEROES.find((h) => h.id === id);
    if (hero) sfx.playPowerShowcase(hero.element);
  };

  const handleTriggerShowcase = () => {
    setTapPulse(true);
    sfx.playPowerShowcase(selectedHero.element);
  };

  const handleLaunch = () => {
    sfx.playEndTurn();
    let resolvedAi: HeroId;
    if (aiHeroChoice === 'random') {
      const others = HEROES.filter((h) => h.id !== selectedHeroId);
      resolvedAi = others[Math.floor(Math.random() * others.length)].id;
    } else {
      resolvedAi = aiHeroChoice;
    }
    onStartGame(selectedHeroId, resolvedAi, activeEquipment, activeDeckSlot.cardIds);
  };

  return (
    <div className="pointer-events-none relative flex min-h-screen w-full flex-col justify-between overflow-x-hidden px-3 py-4 sm:px-8 sm:py-6 text-[#ece5d5]">
      {/* Interactive 2.5D Parallax Sanctuary Stage */}
      <SanctuaryHeroScene
        heroId={selectedHero.id}
        equipment={activeEquipment}
        element={selectedHero.element}
        forceShowcase={tapPulse}
        onHeroTap={handleTriggerShowcase}
      />

      {/* Top-Right Controls: Audio Mixer (BGM/SFX) + จัดเด็ค + ? คู่มือ */}
      <div className="pointer-events-auto absolute top-4 right-3 z-20 flex items-center gap-1.5 sm:top-6 sm:right-8">
        <AudioControlPopover />
        <button
          type="button"
          onClick={() => setShowDeckBuilder(true)}
          className="obsidian-panel inline-flex cursor-pointer items-center gap-1.5 rounded-full border-[#38bdf8]/60 px-3 py-1.5 text-xs font-bold text-[#bae6fd] transition-colors hover:border-[#7dd3fc] hover:text-white sm:px-3.5"
        >
          <Layers className="h-4 w-4 text-[#38bdf8]" />
          <span className="max-w-[120px] truncate sm:max-w-[180px]">{activeDeckSlot.name}</span>
          <span className="text-[10px] text-[#7dd3fc]">({activeDeckSlot.cardIds.length}/30)</span>
        </button>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="obsidian-panel inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-[#f4d27d] transition-colors hover:border-[#f4d27d] hover:text-white sm:px-3.5"
        >
          <HelpCircle className="h-4 w-4" />
          คู่มือ
        </button>
      </div>

      {/* Top Display Title */}
      <header className="relative z-10 pt-9 text-center sm:pt-0">
        <h1 className="font-display text-2xl sm:text-5xl font-black tracking-[0.06em] text-[#f2dfae] drop-shadow-[0_4px_24px_rgba(0,0,0,0.95)]">
          ELEMENTAL ARENA
        </h1>
      </header>

      {/* Main Split: Left = Open Viewport for Interactive 3D Hero | Right = Ability & Loadout Tablet */}
      <main className="relative z-10 mx-auto my-3 grid w-full max-w-6xl flex-1 grid-cols-1 items-end gap-4 lg:grid-cols-[minmax(0,1fr)_480px] lg:items-center">
        {/* Left Stage Space (auto-plays action entrance on load & hero switch; no hover prompt needed) */}
        <div className="flex min-h-[250px] sm:min-h-[340px] flex-col items-center justify-end pb-2 lg:min-h-[420px]">
          {tapPulse && (
            <div className="pointer-events-none inline-flex items-center gap-1.5 rounded-full border border-[#f4cd71] bg-[#362409]/85 px-3.5 py-1.5 text-xs font-bold text-[#fef08a] shadow-lg backdrop-blur-sm">
              <Sparkles className="h-3.5 w-3.5 text-[#f0c76e]" />
              {selectedHero.name} • ธาตุ{selectedHero.elementLabel}
            </div>
          )}
        </div>

        {/* Right Carved Obsidian Hero Info, Holo Portrait Badge & Battle Controls */}
        <section className="obsidian-panel pointer-events-auto rounded-2xl p-4 sm:p-5 space-y-4">
          {invitedRoomCode && !waitingRoomCode && (
            <div className="flex items-start justify-between gap-2 rounded-xl border border-[#38bdf8]/75 bg-[#0b2a40]/90 px-3 py-2.5 text-xs text-[#e0f2fe] shadow-[0_0_20px_rgba(56,189,248,0.2)]">
              <div className="leading-snug">
                <span className="font-extrabold text-[#7dd3fc]">
                  ได้รับคำเชิญเข้าห้อง {invitedRoomCode}
                </span>
                <span className="text-[#e0f2fe]"> — เลือกฮีโร่แล้วกดเข้าร่วมดวล!</span>
              </div>
              <button
                type="button"
                onClick={handleDismissInvite}
                aria-label="ยกเลิกคำเชิญ"
                title="ยกเลิกคำเชิญ"
                className="shrink-0 cursor-pointer rounded-md p-1 text-[#93c5fd] hover:bg-[#133b59] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Header with Mini HoloCard Portrait (Approved Spot #1) */}
          <div className="flex items-center gap-3.5 border-b border-[#c89b3c]/25 pb-3.5">
            <HoloCard
              key={selectedHero.id}
              active
              idle
              preset={HERO_HOLO_PRESET[selectedHero.id]}
              foilColor={selectedHero.accentColor}
              tiltMax={14}
              glare={0.5}
              intensity={0.85}
              hoverScale={1.04}
              radius={12}
              className="h-[92px] w-[70px] shrink-0"
            >
              <div className="relative h-full w-full overflow-hidden rounded-xl border border-[#d6ab52] bg-[#141117]">
                {!failedImages[selectedHero.id] ? (
                  <img
                    src={selectedHero.artUrl}
                    alt={selectedHero.name}
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [selectedHero.id]: true }))
                    }
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center"
                    style={{ color: selectedHero.accentColor }}
                  >
                    <ElementSigil element={selectedHero.element} className="h-7 w-7" />
                  </div>
                )}
              </div>
            </HoloCard>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-black text-[#f5e7c4]">
                  {selectedHero.name}
                </h2>
                <span className="font-display text-xs font-bold tabular-nums text-[#86efac]">
                  {selectedHero.maxHp.toLocaleString()} HP
                </span>
              </div>
              <p className="font-serif-th text-xs sm:text-sm text-[#c5b28e]">
                {selectedHero.title} • ธาตุ{selectedHero.elementLabel} ({selectedHero.playstyle})
              </p>
            </div>
          </div>

          {/* Passive & Active Skill Plaques */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="rounded-xl border border-[#c89b3c]/25 bg-[#0e0c10]/85 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[#6ee7b7]">
                <Shield className="h-3.5 w-3.5 shrink-0" />
                PASSIVE — {selectedHero.passiveName}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#dfd5bf]">
                {selectedHero.passiveDescription}
              </p>
            </div>

            <div className="rounded-xl border border-[#c89b3c]/35 bg-[#120e0b]/90 p-3">
              <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[#f0c76e]">
                <span className="inline-flex items-center gap-1 truncate">
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  {selectedHero.activeName}
                </span>
                <span className="font-display shrink-0 rounded border border-[#68c3ef]/50 bg-[#0c2d45] px-1.5 py-0.5 text-[10px] text-[#bae6fd]">
                  {selectedHero.activeManaCost} MANA
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#dfd5bf]">
                {selectedHero.activeDescription}
              </p>
            </div>
          </div>

          {/* Active Deck Summary Bar */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#38bdf8]/35 bg-[#0b1824]/80 px-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <Layers className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
              <span className="truncate font-semibold text-[#e0f2fe]">
                เด็คที่ใช้งาน: <strong className="text-[#f4d27d]">{activeDeckSlot.name}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowDeckBuilder(true)}
              className="shrink-0 cursor-pointer rounded-md border border-[#38bdf8]/50 bg-[#0d2a3f] px-2 py-0.5 text-[11px] font-bold text-[#bae6fd] hover:border-[#7dd3fc] hover:text-white"
            >
              เปลี่ยน / จัดเด็ค
            </button>
          </div>

          {/* Mode Toggle (vs AI / PvP 1v1) + Controls */}
          <div className="flex flex-col gap-3 border-t border-[#c89b3c]/25 pt-3.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  cancelPvpWaiting();
                  setPlayMode('ai');
                }}
                className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs font-bold transition-colors ${
                  playMode === 'ai'
                    ? 'border-[#e5bd66] bg-[#362810] text-[#fae3a8]'
                    : 'border-[#3a3228] bg-[#110e12] text-[#a6987d] hover:text-[#ece5d5]'
                }`}
              >
                <Swords className="h-3.5 w-3.5" /> ดวล vs AI
              </button>
              <button
                type="button"
                onClick={() => setPlayMode('pvp')}
                className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs font-bold transition-colors ${
                  playMode === 'pvp'
                    ? 'border-[#38bdf8] bg-[#0b2a40] text-[#bae6fd]'
                    : 'border-[#3a3228] bg-[#110e12] text-[#a6987d] hover:text-[#ece5d5]'
                }`}
              >
                <Users className="h-3.5 w-3.5" /> PvP 1v1 (ห้องส่วนตัว)
              </button>
            </div>

            {playMode === 'ai' ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-semibold text-[#b8a582]">คู่ต่อสู้ AI:</span>
                  <button
                    type="button"
                    onClick={() => setAiHeroChoice('random')}
                    className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                      aiHeroChoice === 'random'
                        ? 'border-[#e5bd66] bg-[#362810] text-[#fae3a8]'
                        : 'border-[#3a3228] bg-[#110e12] text-[#a6987d] hover:text-[#ece5d5]'
                    }`}
                  >
                    สุ่มธาตุ
                  </button>
                  {HEROES.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setAiHeroChoice(h.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                        aiHeroChoice === h.id
                          ? 'border-[#f43f5e] bg-[#3b1218] text-[#fecdd3]'
                          : 'border-[#3a3228] bg-[#110e12] text-[#a6987d] hover:text-[#ece5d5]'
                      }`}
                    >
                      <ElementSigil element={h.element} className="h-3 w-3" />
                      {h.name}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleLaunch}
                  className="brass-button font-serif-th inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm sm:text-base font-extrabold tracking-wide transition-transform hover:scale-[1.01] active:scale-[0.98]"
                >
                  <Swords className="h-5 w-5" />
                  ทอยลูกเต๋า &amp; เข้าสู่สมรภูมิ 3D
                </button>
              </>
            ) : waitingRoomCode ? (
              <div className="rounded-xl border border-[#38bdf8]/60 bg-[#0b2030]/90 p-3.5 text-center space-y-2.5">
                <div className="text-xs font-semibold text-[#93c5fd]">
                  ส่งลิงก์หรือรหัสห้องนี้ให้เพื่อนเพื่อเข้าดวลทันที
                </div>
                <div className="font-display text-4xl font-black tracking-[0.25em] text-[#f5dc95]">
                  {waitingRoomCode}
                </div>
                <div className="text-xs font-medium text-[#cbd5e1]">
                  {waitingReconnecting
                    ? 'กำลังเชื่อมต่อห้องเดิมใหม่...'
                    : 'กำลังรอคู่ต่อสู้เข้าห้อง...'}
                </div>
                <div className="truncate rounded-lg border border-[#38bdf8]/30 bg-[#071520] px-2.5 py-1.5 font-mono text-[11px] text-[#7dd3fc]">
                  {getInviteUrl(waitingRoomCode)}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {canWebShare && (
                    <button
                      type="button"
                      onClick={handleShareInviteLink}
                      className="brass-button font-serif-th inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-extrabold"
                    >
                      <Share2 className="h-4 w-4 shrink-0" />
                      แชร์ให้เพื่อน
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className={`inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors ${
                      copiedInvite
                        ? 'border-emerald-400/80 bg-emerald-950/90 text-emerald-200'
                        : 'border-[#38bdf8]/70 bg-[#0c3048] text-[#e0f2fe] hover:bg-[#0e4060]'
                    }`}
                  >
                    {copiedInvite ? (
                      <>
                        <Check className="h-4 w-4 shrink-0" />
                        คัดลอกลิงก์แล้ว ✓
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 shrink-0" />
                        คัดลอกลิงก์
                      </>
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={cancelPvpWaiting}
                  className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-xl border border-rose-500/60 bg-[#2d1016] px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-700 hover:text-white"
                >
                  ยกเลิกห้อง
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {pvpError && (
                  <div className="flex flex-col gap-2 rounded-xl border border-rose-500/70 bg-[#2f0f15] px-3 py-2 text-xs text-rose-200">
                    <div className="font-semibold leading-snug">{pvpError}</div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={pvpBusy}
                        onClick={() => startPvpClient(lastPvpAction)}
                        className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-rose-400/60 bg-rose-900/60 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-800 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" />
                        ลองใหม่
                      </button>
                      {lastPvpAction === 'join' && (
                        <button
                          type="button"
                          disabled={pvpBusy}
                          onClick={() => {
                            handleDismissInvite();
                            startPvpClient('create');
                          }}
                          className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#e5bd66]/70 bg-[#362810] px-2.5 py-1 text-[11px] font-bold text-[#fae3a8] hover:bg-[#493616] disabled:opacity-50"
                        >
                          สร้างห้องใหม่
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {invitedRoomCode ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={pvpBusy}
                      onClick={() => startPvpClient('join', invitedRoomCode)}
                      className="brass-button font-serif-th inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm sm:text-base font-extrabold tracking-wide transition-transform hover:scale-[1.01] active:scale-[0.98] disabled:opacity-50"
                    >
                      <Swords className="h-5 w-5" />
                      {pvpBusy
                        ? 'กำลังเข้าห้องดวล...'
                        : `เข้าร่วมดวลทันที (ห้อง ${invitedRoomCode})`}
                    </button>
                    <button
                      type="button"
                      onClick={handleDismissInvite}
                      className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-xl border border-[#3a3228] bg-[#141115] px-3 py-2 text-xs font-semibold text-[#b8a582] hover:border-[#c89b3c]/60 hover:text-white"
                    >
                      ยกเลิกคำเชิญ / สร้างห้องเอง
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      disabled={pvpBusy}
                      onClick={() => startPvpClient('create')}
                      className="brass-button font-serif-th inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl px-4 py-2.5 text-xs sm:text-sm font-extrabold disabled:opacity-50"
                    >
                      {pvpBusy ? 'กำลังเชื่อมต่อเซิร์ฟเวอร์...' : 'สร้างห้องส่วนตัว'}
                    </button>
                    <div className="flex flex-1 gap-1.5">
                      <input
                        type="text"
                        maxLength={120}
                        value={roomCodeInput}
                        onChange={(e) => setRoomCodeInput(parseRoomCodeInput(e.target.value))}
                        placeholder="รหัสห้อง หรือวางลิงก์"
                        aria-label="กรอกรหัสห้องหรือวางลิงก์เชิญ"
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#c89b3c]/50 bg-[#0f0c12] px-3 py-2 text-center font-display text-sm font-bold tracking-widest text-[#f5e7c4] placeholder:font-sans placeholder:text-xs placeholder:tracking-normal placeholder:text-[#6f6350] focus:border-[#38bdf8] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={pvpBusy || roomCodeInput.length < 4}
                        onClick={() => startPvpClient('join')}
                        className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#38bdf8]/70 bg-[#0c3048] px-4 py-2 text-xs font-extrabold text-[#e0f2fe] hover:bg-[#0e4060] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        เข้าร่วม
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Bottom 5-Element Hero Medallion Dock */}
      <nav
        aria-label="เลือกตัวละครฮีโร่ 5 ธาตุ"
        className="pointer-events-auto relative z-10 mx-auto flex flex-wrap items-center justify-center gap-2.5 sm:gap-5 pt-1"
      >
        {HEROES.map((hero) => {
          const active = hero.id === selectedHeroId;
          return (
            <button
              key={hero.id}
              type="button"
              onClick={() => handleSelectHero(hero.id)}
              className={`group flex cursor-pointer flex-col items-center gap-1 transition-transform ${
                active
                  ? '-translate-y-1.5 scale-105'
                  : 'opacity-75 hover:opacity-100 hover:-translate-y-0.5'
              }`}
            >
              <div
                className="relative h-13 w-13 sm:h-[68px] sm:w-[68px] overflow-hidden rounded-full border-2 transition-all"
                style={{
                  borderColor: active ? '#f4d27d' : '#5e4c2e',
                  boxShadow: active
                    ? `0 0 24px ${hero.accentColor}66, 0 10px 20px rgba(0,0,0,0.8)`
                    : '0 6px 14px rgba(0,0,0,0.7)',
                  backgroundColor: '#151218',
                }}
              >
                {!failedImages[hero.id] ? (
                  <img
                    src={hero.artUrl}
                    alt={hero.name}
                    onError={() => setFailedImages((prev) => ({ ...prev, [hero.id]: true }))}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center"
                    style={{ color: hero.accentColor }}
                  >
                    <ElementSigil element={hero.element} className="h-6 w-6" />
                  </div>
                )}
              </div>
              <span
                className={`font-display text-[11px] sm:text-xs font-bold tracking-wider ${
                  active ? 'text-[#f6dd9c]' : 'text-[#a39479]'
                }`}
              >
                {hero.name}
              </span>
            </button>
          );
        })}
      </nav>

      <GuideCodexModal open={showGuide} onClose={() => setShowGuide(false)} />
      <DeckBuilderModal
        open={showDeckBuilder}
        store={deckStore}
        onSaveStore={(next) => {
          setDeckStore(next);
          saveDeckStore(next);
        }}
        onClose={() => setShowDeckBuilder(false)}
      />
    </div>
  );
};
