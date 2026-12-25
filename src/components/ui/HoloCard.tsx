import React, { useCallback, useEffect, useRef, useState } from 'react';

export type HoloPreset = 'bursts' | 'cosmos' | 'rainbow' | 'gold' | 'shards';

export interface HoloCardProps {
  children: React.ReactNode;
  tiltMax?: number;
  glare?: number;
  preset?: HoloPreset;
  intensity?: number;
  foilColor?: string;
  edgeSparkle?: number;
  hoverScale?: number;
  idle?: boolean;
  shadow?: boolean;
  /** Set false to disable all 3D tilt and foil computation (e.g. non-hovered hand cards) */
  active?: boolean;
  radius?: number;
  className?: string;
  style?: React.CSSProperties;
}

function getFoilBackground(preset: HoloPreset, px: number, py: number, foilColor: string): string {
  const angle = Math.round(105 + (px - 50) * 1.4 + (py - 50) * 0.7);

  switch (preset) {
    case 'gold':
      return `
        linear-gradient(${angle}deg, transparent 15%, rgba(251, 191, 36, 0.55) 36%, rgba(254, 240, 138, 0.8) 50%, rgba(245, 158, 11, 0.5) 64%, transparent 85%),
        radial-gradient(circle at ${px}% ${py}%, rgba(255, 247, 214, 0.5), transparent 58%)
      `;
    case 'cosmos':
      return `
        linear-gradient(${angle}deg, transparent 10%, rgba(168, 85, 247, 0.55) 30%, rgba(56, 189, 248, 0.65) 52%, rgba(244, 114, 182, 0.55) 72%, transparent 90%),
        radial-gradient(circle at ${px}% ${py}%, rgba(224, 242, 254, 0.45), transparent 55%)
      `;
    case 'shards':
      return `
        repeating-linear-gradient(${angle}deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 6px, rgba(56, 189, 248, 0.35) 12px, rgba(244, 63, 94, 0.3) 18px, transparent 26px),
        radial-gradient(circle at ${px}% ${py}%, ${foilColor}66, transparent 60%)
      `;
    case 'rainbow':
      return `
        linear-gradient(${angle}deg, transparent 12%, rgba(239, 68, 68, 0.45) 28%, rgba(251, 191, 36, 0.5) 42%, rgba(16, 185, 129, 0.5) 56%, rgba(56, 189, 248, 0.55) 70%, rgba(168, 85, 247, 0.45) 82%, transparent 94%)
      `;
    case 'bursts':
    default:
      return `
        conic-gradient(from ${angle}deg at ${px}% ${py}%, rgba(251,191,36,0.45), rgba(244,63,94,0.35), rgba(56,189,248,0.45), rgba(168,85,247,0.4), rgba(251,191,36,0.45)),
        radial-gradient(circle at ${px}% ${py}%, ${foilColor}55, transparent 62%)
      `;
  }
}

/**
 * React Bits-compatible HoloCard component.
 * Performance rule: ONLY mount with `active={true}` on:
 *   1. Main Hero cards in HeroSelectScreen
 *   2. Rare / Finisher cards in hand on hover
 *   3. CardInspectModal
 */
export const HoloCard: React.FC<HoloCardProps> = ({
  children,
  tiltMax = 14,
  glare = 0.5,
  preset = 'bursts',
  intensity = 0.85,
  foilColor = '#e2e6ec',
  edgeSparkle = 0.75,
  hoverScale = 1.04,
  idle = false,
  shadow = true,
  active = true,
  radius = 14,
  className = '',
  style,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [pointer, setPointer] = useState({ px: 50, py: 50, rx: 0, ry: 0 });
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!active || reducedMotion || !cardRef.current) return;
      const rect = cardRef.current.getBoundingClientRect();
      const x = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
      const y = Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1);

      const ry = (x - 0.5) * 2 * tiltMax;
      const rx = (0.5 - y) * 2 * tiltMax;

      setPointer({
        px: Math.round(x * 100),
        py: Math.round(y * 100),
        rx,
        ry,
      });
    },
    [active, reducedMotion, tiltMax]
  );

  const handlePointerEnter = useCallback(() => {
    if (!active) return;
    setIsHovered(true);
  }, [active]);

  const handlePointerLeave = useCallback(() => {
    setIsHovered(false);
    setPointer({ px: 50, py: 50, rx: 0, ry: 0 });
  }, []);

  const showFoil = active && (isHovered || idle);
  const currentScale = active && isHovered && !reducedMotion ? hoverScale : 1;
  const rx = active && isHovered && !reducedMotion ? pointer.rx : 0;
  const ry = active && isHovered && !reducedMotion ? pointer.ry : 0;

  const shadowStyle =
    shadow && active && isHovered && !reducedMotion
      ? `${-ry * 1.1}px ${rx * 1.1 + 14}px 32px -6px rgba(0, 0, 0, 0.72), 0 0 24px -4px ${foilColor}40`
      : shadow
        ? '0 10px 24px -8px rgba(0, 0, 0, 0.55)'
        : undefined;

  return (
    <div
      ref={cardRef}
      className={`holo-card-shell ${className}`}
      style={{ borderRadius: `${radius}px`, ...style }}
      onPointerMove={handlePointerMove}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <div
        className="holo-card-inner h-full w-full"
        data-dragging={isHovered ? 'true' : 'false'}
        style={{
          borderRadius: `${radius}px`,
          transform:
            active && !reducedMotion
              ? `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${currentScale})`
              : undefined,
          boxShadow: shadowStyle,
        }}
      >
        {children}

        {/* Holographic Foil Layer */}
        {active && (
          <div
            aria-hidden="true"
            className="holo-foil-layer"
            style={
              {
                backgroundImage: getFoilBackground(preset, pointer.px, pointer.py, foilColor),
                '--holo-opacity': showFoil ? (isHovered ? intensity * 0.65 : intensity * 0.22) : 0,
              } as React.CSSProperties
            }
          />
        )}

        {/* Specular Pointer Glare Layer */}
        {active && glare > 0 && (
          <div
            aria-hidden="true"
            className="holo-glare-layer"
            style={
              {
                background: `radial-gradient(circle at ${pointer.px}% ${pointer.py}%, rgba(255,255,255,${glare}), transparent 58%)`,
                '--holo-glare-opacity': isHovered ? 0.9 : idle ? 0.25 : 0,
              } as React.CSSProperties
            }
          />
        )}

        {/* Subtle Edge Sparkle Border */}
        {active && edgeSparkle > 0 && showFoil && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit]"
            style={{
              boxShadow: `inset 0 0 0 1.5px rgba(255, 255, 255, ${
                (isHovered ? 0.42 : 0.16) * edgeSparkle
              })`,
            }}
          />
        )}
      </div>
    </div>
  );
};
