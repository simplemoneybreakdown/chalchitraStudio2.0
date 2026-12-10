import type { CostTier } from '../types.ts';
import { formatUsd } from '../api.ts';

interface CostLabelProps {
  tier: CostTier;
  estimatedUsd?: number;
  inverted?: boolean;
}

export function CostLabel({ tier, estimatedUsd, inverted = false }: CostLabelProps) {
  const tierColor = inverted
    ? 'text-slate-200'
    : tier === '$0'
      ? 'text-emerald-700'
      : tier === '$'
        ? 'text-slate-600'
        : tier === '$$'
          ? 'text-amber-700'
          : 'text-rose-700';

  return (
    <span className={`font-mono text-xs tabular-nums whitespace-nowrap shrink-0 ${tierColor}`}>
      {tier}
      {typeof estimatedUsd === 'number' ? ` · ${formatUsd(estimatedUsd)}` : ''}
    </span>
  );
}
