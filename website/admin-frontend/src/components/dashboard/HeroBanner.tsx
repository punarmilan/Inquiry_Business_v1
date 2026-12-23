import { CalendarDots, CaretDown } from '@phosphor-icons/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { CompareWindow } from '@/types';
import { cn } from '@/lib/utils';
import { greeting } from './format';

interface HeroBannerProps {
  name?: string;
  status: 'pending' | 'success' | 'error';
}

export const HeroBanner = ({ name, status }: HeroBannerProps) => (
  <div className="min-w-0">
    <div className="mb-1 flex items-center gap-3 text-xs font-medium text-muted-foreground">
      <time>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</time>
      {status === 'error' && <span className="text-destructive">Stats unavailable</span>}
      {status === 'success' && (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Live
        </span>
      )}
    </div>
    <h1 className="truncate text-2xl font-bold tracking-tight sm:text-[28px]">{greeting()}, {name || 'Admin'}</h1>
  </div>
);

const COMPARE_OPTIONS: { value: CompareWindow; label: string }[] = [
  { value: 7, label: 'Last 7 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
];

export const DatePill = ({ compareDays, onChange, className }: { compareDays: CompareWindow; onChange: (value: CompareWindow) => void; className?: string }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button
        type="button"
        className={cn('flex h-10 w-full items-center gap-3 rounded-xl border bg-card px-4 text-sm font-semibold text-foreground shadow-card transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
        aria-label={`Today, comparing with the last ${compareDays} days`}
      >
        <CalendarDots className="h-[18px] w-[18px] text-muted-foreground" />
        <span className="flex-1 text-left">Last {compareDays} days</span>
        <CaretDown className="h-4 w-4 text-muted-foreground" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56 rounded-xl p-2">
      <DropdownMenuLabel className="px-2 text-xs font-medium text-muted-foreground">Compare stats with</DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuRadioGroup value={String(compareDays)} onValueChange={(value) => onChange(Number(value) as CompareWindow)}>
        {COMPARE_OPTIONS.map((option) => (
          <DropdownMenuRadioItem key={option.value} value={String(option.value)} className="cursor-pointer rounded-lg">
            {option.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
);
