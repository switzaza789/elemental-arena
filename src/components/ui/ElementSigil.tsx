import React from 'react';
import { Droplets, Flame, Moon, Mountain, Wind } from 'lucide-react';
import type { ElementType } from '../../types/game';

interface ElementSigilProps {
  element: ElementType;
  className?: string;
}

export const ElementSigil: React.FC<ElementSigilProps> = ({ element, className = 'h-4 w-4' }) => {
  switch (element) {
    case 'fire':
      return <Flame className={className} />;
    case 'water':
      return <Droplets className={className} />;
    case 'earth':
      return <Mountain className={className} />;
    case 'wind':
      return <Wind className={className} />;
    case 'dark':
      return <Moon className={className} />;
  }
};
