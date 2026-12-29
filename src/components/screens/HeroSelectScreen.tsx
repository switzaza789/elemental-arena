import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, Shield, Sparkles, Swords, Users, Volume2, VolumeX, Zap } from 'lucide-react';
import { GuideCodexModal } from '../ui/GuideCodexModal';
import { sfx } from '../../audio/sfxEngine';
import { soundManager } from '../../utils/soundManager';
import { PvpClient } from '../../net/pvpClient';
import type { PvpMatchSession } from './BattleScreen';
import {
  ALL_WEAPONS,
  DEFAULT_HERO_EQUIPMENT,
  getSkinsForHero,
  type HeroEquipmentSelection,
} from '../../data/equipment';
import { HEROES } from '../../data/heroes';
import { SanctuaryHeroScene } from '../../scene/SanctuaryHeroScene';
import type { Hero, HeroId } from '../../types/game';
import { ElementSigil } from '../ui/ElementSigil';
import { HoloCard, type HoloPreset } from '../ui/HoloCard';

interface HeroSelectScreenProps {
  onStartGame: (
    playerHeroId: HeroId,
    aiHeroId: HeroId,
    playerEquipment: HeroEquipmentSelection
  ) => void;
  onStartPvp?: (session: PvpMatchSession, playerEquipment: HeroEquipmentSelection) => void;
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
  const [playMode, setPlayMode] = useState<'ai' | 'pvp'>(() => {
    if (typeof window === 'undefined') return 'ai';
    const room = new URLSearchParams(window.location.search).get('room')?.trim() ?? '';
    return /^\d{4}$/.test(room) ? 'pvp' : 'ai';
  });
  const [roomCodeInput, setRoomCodeInput] = useState(() => {
    if (typeof window === 'undefined') return '';
    const room = new URLSearchParams(window.location.search).get('room')?.trim() ?? '';
    return /^\d{4}$/.test(room) ? room : '';
  });
  const [waitingRoomCode, setWaitingRoomCode] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [pvpError, setPvpError] = useState<string | null>(null);
  const [pvpBusy, setPvpBusy] = useState(false);
  const pvpClientRef = useRef<PvpClient | null>(null);
  const equipmentRef = useRef<HeroEquipmentSelection>(DEFAULT_HERO_EQUIPMENT.ignis);
  const [equipmentByHero, setEquipmentByHero] = useState<Record<HeroId, HeroEquipmentSelection>>(
    () => ({
      ignis: { ...DEFAULT_HERO_EQUIPMENT.ignis },
      marina: { ...DEFAULT_HERO_EQUIPMENT.marina },
      terra: { ...DEFAULT_HERO_EQUIPMENT.terra },
      aero: { ...DEFAULT_HERO_EQUIPMENT.aero },
      umbra: { ...DEFAULT_HERO_EQUIPMENT.umbra },
    })
  );
  const [is3DShowcaseActive, setIs3DShowcaseActive] = useState(false);
  const [tapPulse, setTapPulse] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [isMuted, setIsMuted] = useState<boolean>(() => sfx.isMuted());
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const handleToggleMute = () => {
    const nextMuted = sfx.toggleMute();
    soundManager.setMuted(nextMuted);
    setIsMuted(nextMuted);
  };

  const selectedHero: Hero = HEROES.find((h) => h.id === selectedHeroId) ?? HEROES[0];
  const activeEquipment = equipmentByHero[selectedHeroId];
  const heroSkins = getSkinsForHero(selectedHeroId);

  useEffect(() => {
    equipmentRef.current = activeEquipment;
  }, [activeEquipment]);

  useEffect(() => {
    return () => {
      // Do not close client if handed off to BattleScreen; only close if still waiting in lobby
      if (waitingRoomCode && pvpClientRef.current) {
        pvpClientRef.current.close();
        pvpClientRef.current = null;
      }
    };
  }, [waitingRoomCode]);

  const handleCopyInviteLink = () => {
    if (!waitingRoomCode || typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}?room=${waitingRoomCode}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    });
  };

  const cancelPvpWaiting = () => {
    pvpClientRef.current?.close();
    pvpClientRef.current = null;
    setWaitingRoomCode(null);
    setCopiedInvite(false);
    setPvpBusy(false);
    setPvpError(null);
  };

  const startPvpClient = (action: 'create' | 'join') => {
    if (!onStartPvp) return;
    setPvpError(null);
    setPvpBusy(true);
    pvpClientRef.current?.close();
    const client = new PvpClient();
    pvpClientRef.current = client;

    client.subscribe((msg) => {
      if (msg.type === 'ROOM_CREATED') {
        setWaitingRoomCode(msg.roomCode);
        setPvpBusy(false);
      } else if (msg.type === 'ERROR') {
        setPvpError(msg.message);
        setPvpBusy(false);
        setWaitingRoomCode(null);
      } else if (msg.type === 'STATE_SYNC') {
        const handedClient = pvpClientRef.current;
        pvpClientRef.current = null;
        setWaitingRoomCode(null);
        setPvpBusy(false);
        if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
          window.history.replaceState(null, '', window.location.pathname);
        }
        if (handedClient) {
          onStartPvp(
            {
              roomCode: msg.roomCode,
              seat: msg.seat,
              initialState: msg.state,
              turnDeadlineMs: msg.turnDeadlineMs,
              client: handedClient,
            },
            equipmentRef.current
          );
        }
      }
    });

    const promise =
      action === 'create'
        ? client.createRoom(selectedHeroId)
        : client.joinRoom(roomCodeInput.trim(), selectedHeroId);

    promise.catch((err: unknown) => {
      setPvpError(err instanceof Error ? err.message : 'เชื่อมต่อเซิร์ฟเวอร์ PvP ไม่สำเร็จ');
      setPvpBusy(false);
      client.close();
      pvpClientRef.current = null;
    });
  };

  const handleSelectSkin = (skinId: string) => {
    soundManager.play('ui_click', 0.6, () => sfx.playCardSelect());
    setEquipmentByHero((prev) => ({
      ...prev,
      [selectedHeroId]: { ...prev[selectedHeroId], skinId },
    }));
  };

  const handleSelectWeapon = (weaponId: string | null) => {
    soundManager.play('ui_click', 0.6, () => sfx.playCardSelect());
    setEquipmentByHero((prev) => ({
      ...prev,
      [selectedHeroId]: { ...prev[selectedHeroId], weaponId },
    }));
  };

  useEffect(() => {
    if (!tapPulse) return;
    const t = window.setTimeout(() => setTapPulse(false), 1700);
    return () => window.clearTimeout(t);
  }, [tapPulse]);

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
    onStartGame(selectedHeroId, resolvedAi, activeEquipment);
  };

  return (
    <div className="pointer-events-none relative flex min-h-screen w-full flex-col justify-between overflow-x-hidden px-3 py-4 sm:px-8 sm:py-6 text-[#ece5d5]">
      {/* Interactive Live 3D Stone Sanctuary + Blender Sculpted Modular Hero Model */}
      <SanctuaryHeroScene
        heroId={selectedHero.id}
        equipment={activeEquipment}
        element={selectedHero.element}
        forceShowcase={tapPulse}
        onHeroHoverChange={setIs3DShowcaseActive}
        onHeroTap={handleTriggerShowcase}
      />

      {/* Top-Right Controls: Mute SFX + ? คู่มือ & คลังการ์ด */}
      <div className="pointer-events-auto absolute top-4 right-3 z-20 flex items-center gap-1.5 sm:top-6 sm:right-8">
        <button
          type="button"
          onClick={handleToggleMute}
          title={isMuted ? 'เปิดเสียง SFX' : 'ปิดเสียง SFX'}
          aria-label={isMuted ? 'เปิดเสียง SFX' : 'ปิดเสียง SFX'}
          className="obsidian-panel flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[#d8c7a3] transition-colors hover:border-[#f4d27d] hover:text-white"
        >
          {isMuted ? <VolumeX className="h-4 w-4 text-[#f43f5e]" /> : <Volume2 className="h-4 w-4" />}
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
        <p className="mt-1 text-xs sm:text-sm text-[#c7b99b]">
          เอาเมาส์ชี้หรือแตะที่ตัวละคร 3D เพื่อปลดปล่อยท่าโชว์พลังธาตุ
        </p>
      </header>

      {/* Main Split: Left = Open Viewport for Interactive 3D Hero | Right = Ability & Loadout Tablet */}
      <main className="relative z-10 mx-auto my-3 grid w-full max-w-6xl flex-1 grid-cols-1 items-end gap-4 lg:grid-cols-[minmax(0,1fr)_480px] lg:items-center">
        {/* Left Stage Space (stays pointer-events-none so mouse/touch directly hits the 3D Hero!) */}
        <div className="flex min-h-[250px] sm:min-h-[340px] flex-col items-center justify-end pb-2 lg:min-h-[420px]">
          <button
            type="button"
            onClick={handleTriggerShowcase}
            className={`pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold shadow-lg transition-all ${
              is3DShowcaseActive || tapPulse
                ? 'border-[#f4cd71] bg-[#362409]/90 text-[#fef08a] scale-105'
                : 'obsidian-panel text-[#e6d7b6] hover:border-[#e5bd66]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#f0c76e]" />
            {is3DShowcaseActive || tapPulse
              ? `${selectedHero.name} กำลังปลดปล่อยพลังธาตุ${selectedHero.elementLabel}!`
              : 'แตะ / ชี้ที่ตัวละคร 3D เพื่อโชว์พลัง'}
          </button>
        </div>

        {/* Right Carved Obsidian Hero Info, Holo Portrait Badge & Modular Equipment Tablet */}
        <section className="obsidian-panel pointer-events-auto rounded-2xl p-4 sm:p-5 space-y-4">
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

              {/* 2-Slot Marketplace Swapper: Full-Body Skin + Swappable Weapon */}
              <div className="mt-2 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-0.5 text-[10px] font-bold text-[#a99878]">ชุด/สกิน:</span>
                  {heroSkins.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleSelectSkin(s.id)}
                      className={`cursor-pointer rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        activeEquipment.skinId === s.id
                          ? 'border-[#e5bd66] bg-[#36260d] text-[#fae3a8]'
                          : 'border-[#3a3228] bg-[#141115] text-[#9f9177] hover:text-[#ece5d5]'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-0.5 text-[10px] font-bold text-[#a99878]">อาวุธ:</span>
                  {ALL_WEAPONS.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => handleSelectWeapon(w.id)}
                      className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                        activeEquipment.weaponId === w.id
                          ? 'border-[#e5bd66] bg-[#36260d] text-[#fae3a8]'
                          : 'border-[#3a3228] bg-[#141115] text-[#9f9177] hover:text-[#ece5d5]'
                      }`}
                    >
                      {w.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleSelectWeapon(null)}
                    className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                      activeEquipment.weaponId === null
                        ? 'border-[#e5bd66] bg-[#36260d] text-[#fae3a8]'
                        : 'border-[#3a3228] bg-[#141115] text-[#8a7d66] hover:text-[#ece5d5]'
                    }`}
                  >
                    มือเปล่า
                  </button>
                </div>
              </div>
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
              <div className="rounded-xl border border-[#38bdf8]/60 bg-[#0b2030]/90 p-3 text-center">
                <div className="text-xs text-[#93c5fd]">ส่งรหัสห้อง 4 หลักนี้ให้เพื่อน</div>
                <div className="font-display mt-1 text-3xl font-black tracking-[0.25em] text-[#f5dc95]">
                  {waitingRoomCode}
                </div>
                <div className="mt-1 text-[11px] text-[#cbd5e1]">กำลังรอผู้เล่นคนที่ 2 เข้าร่วม...</div>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="cursor-pointer rounded-lg border border-[#38bdf8]/70 bg-[#0c3048] px-3 py-1 text-xs font-bold text-[#e0f2fe] hover:bg-[#0e4060]"
                  >
                    {copiedInvite ? 'คัดลอกลิงก์แล้ว!' : 'คัดลอกลิงก์เชิญเพื่อน'}
                  </button>
                  <button
                    type="button"
                    onClick={cancelPvpWaiting}
                    className="cursor-pointer rounded-lg border border-rose-500/60 bg-[#2d1016] px-3 py-1 text-xs font-bold text-rose-200 hover:bg-rose-700 hover:text-white"
                  >
                    ยกเลิกห้อง
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {pvpError && (
                  <div className="rounded-lg border border-rose-500/70 bg-[#2f0f15] px-3 py-1.5 text-xs font-semibold text-rose-200">
                    {pvpError}
                  </div>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={pvpBusy}
                    onClick={() => startPvpClient('create')}
                    className="brass-button font-serif-th flex-1 cursor-pointer rounded-xl px-4 py-2.5 text-xs sm:text-sm font-extrabold disabled:opacity-50"
                  >
                    {pvpBusy ? 'กำลังเชื่อมต่อเซิร์ฟเวอร์...' : 'สร้างห้อง 4 หลัก'}
                  </button>
                  <div className="flex flex-1 gap-1.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={roomCodeInput}
                      onChange={(e) =>
                        setRoomCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="รหัส 4 หลัก"
                      aria-label="กรอกรหัสห้อง 4 หลัก"
                      className="w-full rounded-xl border border-[#c89b3c]/50 bg-[#0f0c12] px-3 py-2 text-center font-display text-sm font-bold tracking-widest text-[#f5e7c4] placeholder:text-[#6f6350] focus:border-[#38bdf8] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={pvpBusy || roomCodeInput.length !== 4}
                      onClick={() => startPvpClient('join')}
                      className="cursor-pointer rounded-xl border border-[#38bdf8]/70 bg-[#0c3048] px-3.5 py-2 text-xs font-extrabold text-[#e0f2fe] hover:bg-[#0e4060] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      เข้าร่วม
                    </button>
                  </div>
                </div>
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
    </div>
  );
};
