import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export interface FloatingNumberItem {
  id: string;
  label: string;
  tone: 'damage' | 'heal' | 'shield' | 'mana' | 'freeze';
}

const TONE_CLASS: Record<FloatingNumberItem['tone'], string> = {
  damage: 'text-rose-300 bg-rose-950/90 border-rose-400/70 shadow-rose-500/40',
  heal: 'text-emerald-200 bg-emerald-950/90 border-emerald-400/70 shadow-emerald-500/40',
  shield: 'text-sky-200 bg-sky-950/90 border-sky-400/70 shadow-sky-400/40',
  mana: 'text-cyan-200 bg-cyan-950/90 border-cyan-400/70 shadow-cyan-400/40',
  freeze: 'text-sky-100 bg-sky-900/95 border-sky-300/80 shadow-sky-400/50',
};

interface FloatingNumbersOverlayProps {
  items: FloatingNumberItem[];
}

export const FloatingNumbersOverlay: React.FC<FloatingNumbersOverlayProps> = ({ items }) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-visible">
      <AnimatePresence>
        {items.map((item, idx) => (
          <motion.div
            key={item.id}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 12, scale: 0.72 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: -22 - idx * 18, scale: 1.08 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -56 - idx * 18, scale: 0.9 }
            }
            transition={{ duration: prefersReducedMotion ? 0.25 : 0.9, ease: 'easeOut' }}
            className={`absolute rounded-full border px-2.5 py-0.5 text-sm font-black tracking-tight shadow-lg whitespace-nowrap ${TONE_CLASS[item.tone]}`}
          >
            {item.label}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
