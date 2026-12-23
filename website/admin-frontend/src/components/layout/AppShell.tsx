import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Topbar } from './Topbar';
import { AdminNavigation } from './AdminNavigation';
import { navItems } from './navigation';

export const AppShell = () => {
  const { pathname } = useLocation();
  const wide = pathname === '/' || pathname.startsWith('/experience-studio');
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const item = navItems.find(item => pathname === item.to || (!item.end && pathname.startsWith(`${item.to}/`)));
    document.title = `${item?.label || 'Admin'} · InquiryExperts Admin`;
  }, [pathname]);

  return (
    <div className="admin-shell flex min-h-screen w-full flex-col bg-background text-foreground">
      <Topbar />
      <div className="flex min-w-0 flex-1 items-start lg:bg-[color:var(--admin-nav-background)]">
        <aside aria-label="Sidebar" className="sticky top-[72px] hidden h-[calc(100dvh-72px)] w-60 shrink-0 flex-col bg-[color:var(--admin-nav-background)] lg:flex">
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-5"><AdminNavigation darkSurface /></div>
        </aside>
      <main id="main-content" className="min-w-0 flex-1 self-stretch bg-background lg:rounded-tl-[24px]">
        <div className={cn('mx-auto w-full px-4 sm:px-6 lg:px-8 py-6', wide ? 'max-w-[1720px]' : 'max-w-7xl')}>
          <Outlet />
        </div>
      </main>
      </div>
    </div>
  );
};
