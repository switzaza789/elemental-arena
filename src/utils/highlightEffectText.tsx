import React from 'react';

const ATTACK_TOKENS = ['ระเบิดเกราะ', 'คูณ 2', 'โจมตี', 'ดาเมจ', 'ทำลาย', 'ATK', 'DMG', '×2'];
const DEFENSE_TOKENS = ['ป้องกัน', 'Shield', 'GUARD', 'เกราะ', 'โล่', 'DEF'];
const TRAP_TOKENS = ['กับดัก', 'แช่แข็ง', 'ลวงตา', 'สะท้อน', 'คว่ำหน้า', 'TRAP'];
const COMBO_TOKENS = ['0 MANA', 'ร่ายฟรี', 'คอมโบ', 'ฟื้นฟู', 'Mana', 'บัฟ', 'จั่ว', 'HP'];

const TOKEN_STYLE = new Map<string, string>([
  ...ATTACK_TOKENS.map((t) => [t, 'font-bold text-rose-400'] as const),
  ...DEFENSE_TOKENS.map((t) => [t, 'font-bold text-sky-400'] as const),
  ...TRAP_TOKENS.map((t) => [t, 'font-bold text-purple-400'] as const),
  ...COMBO_TOKENS.map((t) => [t, 'font-bold text-emerald-400'] as const),
]);

// Sort longest-first so multi-word phrases like "ระเบิดเกราะ" and "0 MANA" match before substrings
const ALL_TOKENS = [...TOKEN_STYLE.keys()].sort((a, b) => b.length - a.length);
const TOKEN_REGEX = new RegExp(
  `(${ALL_TOKENS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
  'g'
);

export function renderColoredEffectText(text: string): React.ReactNode {
  const parts = text.split(TOKEN_REGEX);
  if (parts.length === 1) return text;
  return parts.map((part, i) => {
    const cls = TOKEN_STYLE.get(part);
    return cls ? (
      <span key={i} className={cls}>
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    );
  });
}

export function getHintBorderClass(text: string): string {
  if (ATTACK_TOKENS.some((t) => text.includes(t))) return 'border-rose-500/75';
  if (TRAP_TOKENS.some((t) => text.includes(t))) return 'border-purple-500/75';
  if (DEFENSE_TOKENS.some((t) => text.includes(t))) return 'border-sky-500/75';
  if (COMBO_TOKENS.some((t) => text.includes(t))) return 'border-emerald-500/75';
  return 'border-[#e5bd66]/75';
}
