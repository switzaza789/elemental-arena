import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Compass,
  Flame,
  Layers,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { CARD_MAP, CARDS } from '../../data/cards';
import { HEROES } from '../../data/heroes';
import type { Card, CardType } from '../../types/game';
import { BattleCard } from '../cards/BattleCard';
import { CardInspectModal } from '../cards/CardInspectModal';
import { ElementSigil } from './ElementSigil';

interface GuideCodexModalProps {
  open: boolean;
  onClose: () => void;
}

type GuideTab = 'rules' | 'combos' | 'codex';
type CodexFilter = 'all' | CardType;

const FILTER_OPTIONS: Array<{ id: CodexFilter; label: string }> = [
  { id: 'all', label: `ทั้งหมด (${CARDS.length})` },
  { id: 'attack', label: 'โจมตี' },
  { id: 'defense', label: 'ป้องกัน' },
  { id: 'buff', label: 'บัฟ' },
  { id: 'trap', label: 'กับดัก' },
];

const COMBO_ARCHETYPES: Array<{
  title: string;
  badge: string;
  accent: string;
  tip: string;
  cardIds: string[];
}> = [
  {
    title: '1. คอมโบตำแหน่ง (Positional)',
    badge: 'คุมช่อง I • III • V',
    accent: 'border-[#e5bd66]/55 text-[#f5d88c]',
    tip: 'วางแท่นบูชาข้างเคียงไว้ช่อง II/IV แล้ววางหอกกลางสนามที่ช่อง III (CENTER ×2) หรือปีกข้างที่ช่อง I/V เพื่อปั้นดาเมจระดับ 1,000+ ATK',
    cardIds: ['buff_adjacent_altar', 'atk_center_spear', 'atk_flank_sniper'],
  },
  {
    title: '2. คอมโบต่อเนื่อง (Chain)',
    badge: 'เร่งสปีดใน 1 เทิร์น',
    accent: 'border-[#38bdf8]/55 text-[#bae6fd]',
    tip: 'เปิดด้วยกับดักราคา 1 Mana ก่อน -> นักฆ่าเงาลดเหลือ 0 Mana ทันที -> ปิดท้ายด้วยคมดาบวายุรับเพิ่ม +350 ATK ครบ 3 ใบ!',
    cardIds: ['trap_mirage', 'atk_shadow_assassin', 'atk_gale_striker'],
  },
  {
    title: '3. คอมโบกับดัก (Trap Synergy)',
    badge: 'ลวงตา & พลิกจังหวะ',
    accent: 'border-[#c084fc]/55 text-[#e9d5ff]',
    tip: 'วางกับดักคว่ำหน้าหลายใบเพื่อปั่น ATK ให้ผู้ล่าในเงามืด หรือกดจุดชนวนเงาทำลายกับดักตัวเองเพื่อจั่ว 2 ใบ + ได้ +2 Mana',
    cardIds: ['trap_mirage', 'trap_mirror_curse', 'atk_shadow_stalker', 'atk_shadow_detonator'],
  },
  {
    title: '4. คอมโบสังเวยปิดเกม (Sacrifice)',
    badge: 'เปลี่ยนเกราะเป็นดาเมจ',
    accent: 'border-[#f43f5e]/55 text-[#fecdd3]',
    tip: 'ตั้งแนวป้องกันหนาๆ ด้วยป้อมปราการศิลา + โล่ประสานแนวรบ แล้วจุดชนวน "ระเบิดเกราะ" ยิงค่า DEF รวมทั้งหมดทะลุเข้าฮีโร่ศัตรูโดยตรง',
    cardIds: ['def_aegis_bastion', 'def_linked_shield', 'atk_armor_burst'],
  },
  {
    title: '5. คอมโบเสี่ยงแลกคุ้ม (Risk & Reward)',
    badge: 'แลก HP เพื่อคุมเกม',
    accent: 'border-[#f59e0b]/55 text-[#fde68a]',
    tip: 'ยอมเสีย HP ฮีโร่เล็กน้อยเพื่อจั่วการ์ดเร่งมือหรือได้พลังโจมตี/เกราะก้อนใหญ่ แนะนำจับคู่กับ Marina เพื่อฮีลคืนท้ายเทิร์น',
    cardIds: ['buff_blood_pact', 'atk_crimson_berserker', 'def_thorn_guard'],
  },
];

export const GuideCodexModal: React.FC<GuideCodexModalProps> = ({ open, onClose }) => {
  const [tab, setTab] = useState<GuideTab>('rules');
  const [filter, setFilter] = useState<CodexFilter>('all');
  const [codexInspectCard, setCodexInspectCard] = useState<Card | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Native <dialog> handles closing CardInspectModal first when open
        if (codexInspectCard) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, codexInspectCard, onClose]);

  const filteredCards = useMemo(
    () => (filter === 'all' ? CARDS : CARDS.filter((c) => c.type === filter)),
    [filter]
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-codex-title"
      onClick={onClose}
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="obsidian-panel flex max-h-[90dvh] w-full max-w-[min(980px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[#d4a648]/60 shadow-[0_24px_60px_rgba(0,0,0,0.92)]"
      >
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#c89b3c]/30 bg-[#120f15]/95 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-[#f0c76e]" />
            <h2
              id="guide-codex-title"
              className="font-display text-base font-black tracking-wider text-[#f5e3b3] sm:text-lg"
            >
              คู่มือ &amp; คลังการ์ด
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดคู่มือและคลังการ์ด"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#4a3e2e] bg-[#1a161c] px-2.5 py-1 text-xs font-bold text-[#e5d8be] hover:border-[#e5bd66] hover:text-white"
          >
            <X className="h-3.5 w-3.5" /> ปิด (ESC)
          </button>
        </header>

        {/* 3 Navigation Tabs */}
        <nav className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-[#c89b3c]/20 bg-[#0d0b0f]/90 px-4 py-2 sm:px-5">
          {[
            { id: 'rules' as const, label: 'วิธีเล่น & กติกา', icon: Compass },
            { id: 'combos' as const, label: 'ทริค & 5 สูตรคอมโบ', icon: Flame },
            { id: 'codex' as const, label: 'คลังการ์ด & ฮีโร่', icon: Layers },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? 'border-[#e5bd66] bg-[#36260d] text-[#fae3a8]'
                    : 'border-[#2f2820] bg-[#151218] text-[#a6987e] hover:border-[#8f6e2f] hover:text-[#ece5d5]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 tactical-scroll">
          {/* TAB 1: Rules & Turn Loop */}
          {tab === 'rules' && (
            <div className="space-y-5">
              <section>
                <h3 className="font-serif-th mb-3 flex items-center gap-1.5 text-sm font-extrabold text-[#f4d88c]">
                  <Swords className="h-4 w-4 text-[#e5bd66]" /> 4 ขั้นตอนต่อ 1 เทิร์น
                </h3>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    {
                      step: '1',
                      title: 'เริ่มเทิร์น',
                      desc: 'เพิ่ม Max Mana +1 (สูงสุด 10), เติม Mana เต็ม และจั่วการ์ดเพิ่ม 2 ใบ',
                    },
                    {
                      step: '2',
                      title: 'ลงการ์ดช่อง I–V',
                      desc: 'เลือกการ์ดบนมือแล้วคลิกช่องว่าง ลงกี่ใบก็ได้ตราบเท่าที่มี Mana และช่องว่าง',
                    },
                    {
                      step: '3',
                      title: 'สั่งตี / ใช้สกิล',
                      desc: 'การ์ดโจมตีที่ลงเทิร์นแรกต้องรอ 1 เทิร์นก่อนตี; สกิลฮีโร่กดได้เทิร์นละ 1 ครั้ง',
                    },
                    {
                      step: '4',
                      title: 'จบเทิร์น',
                      desc: 'กดปุ่ม "จบเทิร์น" มุมขวาล่าง เพื่อสลับให้ AI เดินหมากและเริ่มรอบถัดไป',
                    },
                  ].map((s) => (
                    <div
                      key={s.step}
                      className="rounded-xl border border-[#c89b3c]/25 bg-[#131016]/90 p-3"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-display flex h-6 w-6 items-center justify-center rounded-full border border-[#e5bd66]/80 bg-[#2d1f0b] text-xs font-black text-[#f6dc96]">
                          {s.step}
                        </span>
                        <span className="font-serif-th text-xs font-bold text-[#f3e5c5]">
                          {s.title}
                        </span>
                      </div>
                      <p className="mt-2 text-[11.5px] leading-relaxed text-[#cbbca0]">{s.desc}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section>
                <h3 className="font-serif-th mb-3 flex items-center gap-1.5 text-sm font-extrabold text-[#f4d88c]">
                  <Shield className="h-4 w-4 text-[#e5bd66]" /> กติกาสำคัญที่ต้องรู้
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#38bdf8]/30 bg-[#0d1924]/85 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#7dd3fc]">
                      <Zap className="h-4 w-4" /> ระบบมานา &amp; แต้มต่อคนเล่นหลัง
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#d7e5f0]">
                      เริ่มเกมที่ 1 Mana และเพิ่มทีละ 1 จนเต็ม 10 • ผู้ที่แพ้ลูกเต๋าและเริ่มเป็นคนที่ 2
                      จะได้รับโบนัสจั่วการ์ดเริ่มต้น <strong className="text-[#f4d27d]">+1 ใบ</strong>
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#60a5fa]/30 bg-[#0f172a]/85 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#93c5fd]">
                      <Shield className="h-4 w-4" /> กฎการป้องกันฮีโร่ &amp; GUARD
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#dbeafe]">
                      1) หากศัตรูมี<strong className="text-sky-300">การ์ดป้องกัน (GUARD)</strong> ต้องตีให้แตกก่อนทั้งหมด •
                      2) หากยังมี<strong className="text-rose-300">การ์ดโจมตี</strong>ยืนบนสนาม ต้องกำจัดให้หมดก่อนจึงจะตีเข้าฮีโร่โดยตรงได้
                      (ยกเว้นสกิลฮีโร่และเวททันทีที่ยิงตรงได้ตามคำอธิบาย)
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#fb7185]/30 bg-[#241016]/85 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#fda4af]">
                      <Trash2 className="h-4 w-4" /> วิธีปลดการ์ดฟรีเมื่อช่องเต็ม
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#f5d7dc]">
                      สนามมีได้ 5 ช่อง — หากต้องการเปิดช่องวางคอมโบใหม่ ให้คลิกขวา (หรือชี้) การ์ดฝั่งเราแล้วกดปุ่ม{' '}
                      <strong className="text-white">&quot;ปลดการ์ดนี้ฟรี&quot;</strong> ไม่เสีย Mana
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#f59e0b]/35 bg-[#24190c]/85 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#fcd34d]">
                      <Sparkles className="h-4 w-4" /> กฎช่องกลาง III (CENTER ×2)
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#f3e3c3]">
                      แท่นกลางสนาม (ช่อง III) ยกสูงและเรืองแสงทอง — การ์ดคอมโบตำแหน่งกลางอย่าง{' '}
                      <strong className="text-[#fde68a]">หอกกลางสนาม</strong> จะคูณพลังโจมตี 2 เท่า (
                      <strong className="text-white">1,000 ATK</strong>)
                    </p>
                  </div>
                </div>
              </section>

              <section>
                <h3 className="font-serif-th mb-3 flex items-center gap-1.5 text-sm font-extrabold text-[#f4d88c]">
                  <Flame className="h-4 w-4 text-[#f43f5e]" /> กติกาสมดุล &amp; ระบบเร่งปิดเกม
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#c084fc]/35 bg-[#1c1026]/85 p-3.5">
                    <div className="text-xs font-bold text-[#e9d5ff]">
                      1. ดาเมจหมดกอง (Fatigue Damage)
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#e2d4f0]">
                      เมื่อกองการ์ดเหลือ <strong className="text-white">0 ใบ</strong> แล้วต้องจั่วการ์ด
                      จะโดนดาเมจ<strong className="text-rose-300">ทะลุเกราะ</strong>แรงขึ้นทีละ 200 ต่อครั้ง
                      (200 → 400 → 600 → 800...) จนจบเกม
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#f59e0b]/35 bg-[#22190c]/85 p-3.5">
                    <div className="text-xs font-bold text-[#fde68a]">
                      2. เพดานเกราะสูงสุด 1,200 + สกิล Terra
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#f3e3c3]">
                      ฮีโร่สะสมเกราะได้สูงสุด <strong className="text-white">1,200 Shield</strong> •
                      หาก <strong className="text-[#fcd34d]">Terra</strong> กดใช้สกิลตอนเกราะเต็มหรือเกินเพดาน
                      จะแปลงส่วนเกินยิง <strong className="text-rose-300">250 DMG</strong> ใส่ฮีโร่ศัตรูทันที
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#f43f5e]/35 bg-[#241016]/85 p-3.5">
                    <div className="text-xs font-bold text-[#fda4af]">
                      3. Overkill 50% ทะลุฮีโร่ (Guard กันได้ 100%)
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#f5d7dc]">
                      เมื่อตีทำลายการ์ดโจมตี/บัฟศัตรู ดาเมจส่วนเกิน <strong className="text-white">50%</strong>{' '}
                      จะพุ่งทะลุเข้าฮีโร่ศัตรูทันที • ยกเว้นตี<strong className="text-sky-300">การ์ดป้องกัน (GUARD)</strong>{' '}
                      ที่จะบล็อกดาเมจส่วนเกินได้ <strong className="text-white">100%</strong>
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#ef4444]/40 bg-[#2b0d10]/85 p-3.5">
                    <div className="text-xs font-bold text-[#fca5a5]">
                      4. Sudden Death (ตั้งแต่เทิร์น 25)
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#fee2e2]">
                      เมื่อเกมยืดเยื้อถึง<strong className="text-white">เทิร์น 25 เป็นต้นไป</strong>{' '}
                      ต้นเทิร์นของฝั่งที่ได้เล่นจะโดนไฟเผา <strong className="text-rose-300">300 HP ทะลุเกราะ</strong>{' '}
                      ทุกเทิร์นเพื่อตัดสินผู้ชนะ
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: 5 Combo Archetypes with Real Interactive Cards */}
          {tab === 'combos' && (
            <div className="space-y-3.5">
              <p className="text-xs text-[#cbbca0]">
                คลิกที่การ์ดตัวอย่างใบใดก็ได้เพื่อเปิดดูเอฟเฟกต์และรายละเอียดเต็มใบแบบ 3D Holo
              </p>
              {COMBO_ARCHETYPES.map((combo) => (
                <div
                  key={combo.title}
                  className="rounded-xl border border-[#c89b3c]/25 bg-[#121015]/90 p-3.5 sm:p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-serif-th text-sm font-extrabold text-[#f6e3b4]">
                      {combo.title}
                    </h3>
                    <span
                      className={`rounded-full border bg-[#19151d] px-2.5 py-0.5 text-[10.5px] font-bold ${combo.accent}`}
                    >
                      {combo.badge}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#d7c8ab]">{combo.tip}</p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {combo.cardIds.map((cid) => {
                      const card = CARD_MAP[cid];
                      if (!card) return null;
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => setCodexInspectCard(card)}
                          className="group flex cursor-pointer items-center gap-2 rounded-xl border border-[#c89b3c]/30 bg-[#18141c] p-1.5 pr-3 text-left transition-colors hover:border-[#f4cd71] hover:bg-[#241c13]"
                        >
                          <img
                            src={card.artUrl}
                            alt={card.name}
                            className="h-12 w-10 rounded-lg object-cover border border-[#c89b3c]/40"
                          />
                          <div>
                            <div className="font-serif-th text-xs font-bold text-[#f4e7c8] group-hover:text-[#fde68a]">
                              {card.name}
                            </div>
                            <div className="text-[10.5px] text-[#9ecff0]">
                              {card.manaCost} Mana •{' '}
                              {card.type === 'attack'
                                ? `${card.atk} ATK`
                                : card.type === 'defense'
                                  ? `${card.def} DEF`
                                  : card.type === 'buff'
                                    ? `${card.hp} HP`
                                    : 'กับดัก'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 3: Full Card Codex + 5 Heroes */}
          {tab === 'codex' && (
            <div className="space-y-6">
              {/* 5 Heroes Reference */}
              <section>
                <h3 className="font-serif-th mb-3 flex items-center gap-1.5 text-sm font-extrabold text-[#f4d88c]">
                  <Sparkles className="h-4 w-4 text-[#e5bd66]" /> ฮีโร่ทั้ง 5 ธาตุ
                </h3>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {HEROES.map((hero) => (
                    <div
                      key={hero.id}
                      className="rounded-xl border border-[#c89b3c]/25 bg-[#121016]/95 p-3"
                    >
                      <div className="flex items-center gap-2.5">
                        <img
                          src={hero.artUrl}
                          alt={hero.name}
                          className="h-12 w-12 rounded-full border-2 object-cover object-top"
                          style={{ borderColor: hero.accentColor }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-display text-sm font-black text-[#f5e7c4]">
                              {hero.name}
                            </span>
                            <span style={{ color: hero.accentColor }}>
                              <ElementSigil element={hero.element} className="h-3.5 w-3.5" />
                            </span>
                          </div>
                          <p className="truncate text-[10.5px] text-[#baa887]">
                            {hero.title} • {hero.playstyle}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 space-y-1.5 text-[11px]">
                        <div className="rounded-lg bg-[#19151d] p-2">
                          <span className="font-bold text-[#6ee7b7]">
                            Passive — {hero.passiveName}:{' '}
                          </span>
                          <span className="text-[#dfd3bc]">{hero.passiveDescription}</span>
                        </div>
                        <div className="rounded-lg bg-[#1a1410] p-2">
                          <span className="font-bold text-[#f4cd71]">
                            Active ({hero.activeManaCost} Mana) — {hero.activeName}:{' '}
                          </span>
                          <span className="text-[#dfd3bc]">{hero.activeDescription}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Filterable Card Codex */}
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif-th flex items-center gap-1.5 text-sm font-extrabold text-[#f4d88c]">
                    <Layers className="h-4 w-4 text-[#e5bd66]" /> คลังการ์ดทั้งหมด (
                    {filteredCards.length} ใบ)
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {FILTER_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFilter(opt.id)}
                        className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                          filter === opt.id
                            ? 'border-[#e5bd66] bg-[#36260d] text-[#fae3a8]'
                            : 'border-[#3a3126] bg-[#141117] text-[#a99a80] hover:border-[#8a6a2e] hover:text-[#ece5d5]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {filteredCards.map((card) => (
                    <div
                      key={card.id}
                      className="h-[228px] w-full transition-transform hover:-translate-y-0.5"
                    >
                      <BattleCard
                        card={card}
                        variant="hand"
                        affordable
                        onClick={() => setCodexInspectCard(card)}
                        onInspect={() => setCodexInspectCard(card)}
                      />
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Full 3D Holo Card Inspect stacked above Codex modal */}
      <CardInspectModal card={codexInspectCard} onClose={() => setCodexInspectCard(null)} />
    </div>
  );
};
