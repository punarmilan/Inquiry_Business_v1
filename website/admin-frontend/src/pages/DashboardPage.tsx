import { useState } from 'react';
import {
  Alarm,
  Buildings,
  Crown,
  CurrencyInr,
  MapPin,
  Ticket,
  UserGear,
  Users,
  type IconProps,
} from '@phosphor-icons/react';
import type { ForwardRefExoticComponent, RefAttributes } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useDashboardInsights, useDashboardTrends, usePerformance } from '@/hooks/useDashboardStats';
import type { CompareWindow, DashboardStats } from '@/types';
import { DatePill, HeroBanner } from '@/components/dashboard/HeroBanner';
import { StatTile, type StatTone } from '@/components/dashboard/StatTile';
import { QuickActionsCard, RecentActivityCard, SupportBanner } from '@/components/dashboard/SideCards';
import { CategoryDistributionCard, PerformanceChart, RevenueOverviewCard } from '@/components/dashboard/Charts';
import { RecentOffersCard, TopCitiesCard } from '@/components/dashboard/Lists';
import { formatCount, formatINR, percentChange } from '@/components/dashboard/format';

type PhosphorIcon = ForwardRefExoticComponent<IconProps & RefAttributes<SVGSVGElement>>;

const TILES: { key: keyof DashboardStats; label: string; icon: PhosphorIcon; tone: StatTone; to: string; money?: boolean }[] = [
  { key: 'activeCities', label: 'Active Cities', icon: MapPin, tone: 'green', to: '/cities' },
  { key: 'totalUsers', label: 'Users', icon: Users, tone: 'blue', to: '/users' },
  { key: 'businesses', label: 'Businesses', icon: Buildings, tone: 'purple', to: '/businesses' },
  { key: 'activeOffers', label: 'Active Offers', icon: Ticket, tone: 'orange', to: '/offers' },
  { key: 'pendingOffers', label: 'Pending Offers', icon: Alarm, tone: 'red', to: '/offers' },
  { key: 'activeSubscriptions', label: 'Active Subscriptions', icon: Crown, tone: 'violet', to: '/plans' },
  { key: 'activeWorkers', label: 'Active Providers', icon: UserGear, tone: 'teal', to: '/workers' },
  { key: 'totalRevenue', label: 'Revenue', icon: CurrencyInr, tone: 'green', to: '/analytics', money: true },
];

export const DashboardPage = () => {
  const { admin } = useAuth();
  const [compareDays, setCompareDays] = useState<CompareWindow>(7);
  const [range, setRange] = useState<CompareWindow>(7);
  const trends = useDashboardTrends(compareDays);
  const performance = usePerformance(range);
  const insights = useDashboardInsights();

  const stats = trends.data?.stats;
  const previous = trends.data?.previous;
  const compareLabel = `vs. last ${compareDays} days`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <HeroBanner name={admin?.name} status={trends.status} />
        <DatePill compareDays={compareDays} onChange={setCompareDays} className="sm:w-auto" />
      </div>
      <div className="grid gap-5 min-[1400px]:grid-cols-[minmax(0,1fr)_310px]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {TILES.map((tile) => {
              const current = stats?.[tile.key] ?? 0;
              return (
                <StatTile
                  key={tile.key}
                  label={tile.label}
                  value={tile.money ? formatINR(current) : formatCount(current)}
                  change={previous ? percentChange(current, previous[tile.key]) : null}
                  compareLabel={compareLabel}
                  icon={tile.icon}
                  tone={tile.tone}
                  to={tile.to}
                  loading={trends.isLoading}
                />
              );
            })}
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <PerformanceChart series={performance.data} range={range} onRangeChange={setRange} loading={performance.isLoading} />
            <CategoryDistributionCard data={insights.data?.categoryDistribution} loading={insights.isLoading} />
          </div>

          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            <TopCitiesCard cities={insights.data?.topCities} loading={insights.isLoading} />
            <RevenueOverviewCard data={insights.data?.revenueLast7Days} loading={insights.isLoading} />
            <RecentOffersCard offers={insights.data?.recentOffers} loading={insights.isLoading} />
          </div>
        </div>

        <aside className="grid content-start gap-5 md:grid-cols-2 min-[1400px]:grid-cols-1">
          <RecentActivityCard items={insights.data?.recentActivity} loading={insights.isLoading} />
          <QuickActionsCard />
          <SupportBanner />
        </aside>
      </div>
    </div>
  );
};
