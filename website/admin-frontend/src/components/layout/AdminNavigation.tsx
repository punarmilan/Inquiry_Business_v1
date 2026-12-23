import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { navGroups } from './navigation';

/** One set of destinations and labels for the sidebar and mobile drawer. */
export function AdminNavigation({ onNavigate, darkSurface = false }: { onNavigate?: () => void; darkSurface?: boolean }) {
  const { pathname } = useLocation();
  return <nav aria-label="Admin navigation">
    {navGroups.map(group => <div key={group.label} className={group.items.length > 1 ? 'mt-5 first:mt-0' : 'mt-0.5'}>
      {group.items.length > 1 && <p className={cn('mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.14em]', darkSurface ? 'text-slate-400' : 'text-muted-foreground')}>{group.label}</p>}
      <div className="space-y-0.5">
        {group.items.map(item => {
          const active = item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);
          return <Link key={item.to} to={item.to} onClick={onNavigate} aria-current={active ? 'page' : undefined}
            className={cn('relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[13px] leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2',
              darkSurface ? 'focus-visible:ring-teal-300 active:bg-slate-700' : 'focus-visible:ring-ring active:bg-accent',
              darkSurface && active && 'bg-teal-400/15 font-semibold text-teal-200 before:absolute before:left-0 before:h-5 before:w-[3px] before:rounded-full before:bg-teal-300',
              darkSurface && !active && 'text-slate-300 hover:bg-slate-800 hover:text-white',
              !darkSurface && (active ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground/75 hover:bg-muted hover:text-foreground'))}>
            <item.icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" weight={active ? 'duotone' : 'regular'} />
            <span>{group.items.length === 1 ? group.label : item.label}</span>
          </Link>;
        })}
      </div>
    </div>)}
  </nav>;
}
