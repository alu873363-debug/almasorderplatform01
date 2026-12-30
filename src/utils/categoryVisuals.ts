import {
  Box,
  Coffee,
  Layers,
  Package,
  Shield,
  ShoppingBag,
  Sparkles,
  Utensils,
} from 'lucide-react';

export interface CategoryVisual {
  accentBar: string;
  textColor: string;
  iconBg: string;
  iconColor: string;
  borderTint: string;
  Icon: typeof Package;
}

const DEFAULT_VISUAL: CategoryVisual = {
  accentBar: 'bg-indigo-500',
  textColor: 'text-indigo-700',
  iconBg: 'bg-indigo-50',
  iconColor: 'text-indigo-600',
  borderTint: 'border-indigo-100',
  Icon: Package,
};

export function getCategoryVisual(category: string): CategoryVisual {
  const key = category.trim().toUpperCase();

  if (key.includes('CUP') || key.includes('LID')) {
    return {
      accentBar: 'bg-blue-600',
      textColor: 'text-blue-700',
      iconBg: 'bg-blue-50',
      iconColor: 'text-blue-600',
      borderTint: 'border-blue-100',
      Icon: Coffee,
    };
  }

  if (key.includes('FOIL') || key.includes('CLING')) {
    return {
      accentBar: 'bg-teal-600',
      textColor: 'text-teal-700',
      iconBg: 'bg-teal-50',
      iconColor: 'text-teal-600',
      borderTint: 'border-teal-100',
      Icon: Layers,
    };
  }

  if (key.includes('BAG')) {
    return {
      accentBar: 'bg-amber-500',
      textColor: 'text-amber-700',
      iconBg: 'bg-amber-50',
      iconColor: 'text-amber-600',
      borderTint: 'border-amber-100',
      Icon: ShoppingBag,
    };
  }

  if (
    key.includes('PLATE') ||
    key.includes('CONTAINER') ||
    key.includes('SPOON') ||
    key.includes('DONA') ||
    key.includes('LEAF')
  ) {
    return {
      accentBar: 'bg-emerald-600',
      textColor: 'text-emerald-700',
      iconBg: 'bg-emerald-50',
      iconColor: 'text-emerald-600',
      borderTint: 'border-emerald-100',
      Icon: Utensils,
    };
  }

  if (key.includes('GLOVE') || key.includes('CAP')) {
    return {
      accentBar: 'bg-indigo-500',
      textColor: 'text-indigo-700',
      iconBg: 'bg-indigo-50',
      iconColor: 'text-indigo-600',
      borderTint: 'border-indigo-100',
      Icon: Shield,
    };
  }

  if (key.includes('TISSUE') || key.includes('ROLL')) {
    return {
      accentBar: 'bg-cyan-600',
      textColor: 'text-cyan-700',
      iconBg: 'bg-cyan-50',
      iconColor: 'text-cyan-600',
      borderTint: 'border-cyan-100',
      Icon: Sparkles,
    };
  }

  if (key === 'OTHER') {
    return {
      accentBar: 'bg-sky-600',
      textColor: 'text-sky-700',
      iconBg: 'bg-sky-50',
      iconColor: 'text-sky-600',
      borderTint: 'border-sky-100',
      Icon: Box,
    };
  }

  return DEFAULT_VISUAL;
}
