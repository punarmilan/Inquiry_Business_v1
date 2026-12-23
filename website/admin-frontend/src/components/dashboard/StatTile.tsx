import { Link } from 'react-router-dom';
import type { IconProps } from '@phosphor-icons/react';
import type { ForwardRefExoticComponent, RefAttributes } from 'react';
import { cn } from '@/lib/utils';
import { TrendChip } from './DashboardCard';

type PhosphorIcon = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>;

export type StatTone = 'green' | 'blue' | 'purple' | 'orange' | 'red' | 'violet' | 'teal';

const TONES: Record<StatTone, string> = {
  green: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400',
  blue: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
  purple: 'bg-purple-50 text-purple-600 dark:bg-purple-500/15 dark:text-purple-400',
  orange: 'bg-orange-50 text-orange-500 dark:bg-orange-500/15 dark:text-orange-400',
  red: 'bg-red-50 text-red-500 dark:bg-red-500/15 dark:text-red-400',
  violet: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400',
  teal: 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400',
};

interface StatTileProps {
  label: string;
  value: string;
  change: number | null;
  compareLabel: string;
  icon: PhosphorIcon;
  tone: StatTone;
  to: string;
  loading?: boolean;
}

export const StatTile = ({ label, value, change, compareLabel, icon: Icon, tone, to, loading }: StatTileProps) => {
  const colors = TONES[tone];
  return (
    <Link
      to={to}
      className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-card transition-colors hover:border-teal-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground/75">{label}</p>
          {loading ? (
            <div className="mt-1 h-8 w-20 animate-pulse rounded-md bg-muted" />
          ) : (
            <p className="mt-1 truncate text-[26px] font-bold leading-8 tracking-tight tabular-nums" title={value}>{value}</p>
          )}
        </div>
        <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', colors)}>
          <Icon className="h-[22px] w-[22px]" weight="duotone" />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        {loading ? <div className="h-4 w-12 animate-pulse rounded bg-muted" /> : <TrendChip change={change} />}
        {compareLabel}
      </div>
    </Link>
  );
};
